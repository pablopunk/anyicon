/**
 * Accounts are ChatGPT accounts. Each browser holds a random session token in an HttpOnly cookie; signing in with
 * ChatGPT binds that session to the ChatGPT user named by the sign-in's ID token, so the same person gets the same
 * account and icons in any browser. (The access token's `sub` can't name them: it is salted anew on every sign-in.) An account's sign-in is its own provider (`chatgpt-<account>`), a copy of pi-ai's
 * OpenAI provider with only the OAuth method, so the credential store keys accounts apart and a turn runs on the
 * subscription of whoever sent it.
 */
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import type { IncomingMessage, ServerResponse } from "node:http";
import { join } from "node:path";
import type { AuthPrompt, CredentialStore, Provider } from "@earendil-works/pi-ai";
import type { MutableModels } from "@earendil-works/pi-ai/models";
import { openaiProvider } from "@earendil-works/pi-ai/providers/openai";
import { readJson, writeJsonAtomic } from "./harness";
import { HttpError } from "./icons";

const COOKIE = "anyicon_session";
const ACCOUNT = "chatgpt-";
const SIGNING_IN = "signin-";
const CALLBACK = "http://127.0.0.1:1455/auth/callback";
const TOKEN_URL = "https://auth.openai.com/api/accounts/oauth/token";
const LOGIN_TIMEOUT_MS = 5 * 60 * 1000;

export type Account = { id: string; provider: string; email?: string };
/** A browser: its session, and the account it's signed in to. */
export type User = { session: string; account: Account | null };
type Login = { authUrl: string; paste(url: string): void; cancel(): void; done: Promise<void>; merged?: Merge };
/** A legacy account whose icons now belong to the account the same browser just signed in to. */
export type Merge = { from: string; to: string };

const hash = (value: string) => createHash("sha256").update(value).digest("hex").slice(0, 16);

/**
 * An account's own copy of pi-ai's OpenAI provider. Models are listed and routed under the account's id, so auth
 * resolves to its sign-in; requests go out as "openai", because that is how pi-ai's Responses API recognizes a
 * Sign in with ChatGPT token and leaves out what subscriptions reject (configuration_update items, cache fields).
 */
export function chatgptProvider(id: string): Provider {
  const base = openaiProvider() as Provider;
  const own = <M extends { provider: string }>(model: M): M => ({ ...model, provider: id });
  const asOpenAI = <M extends { provider: string }>(model: M): M => ({ ...model, provider: "openai" });
  return {
    ...base,
    id,
    name: "ChatGPT",
    auth: { oauth: base.auth.oauth! },
    getModels: () => base.getModels().map(own),
    getAllModels: () => (base.getAllModels?.() ?? base.getModels()).map(own),
    stream: (model, context, options) => base.stream(asOpenAI(model), context, options),
    streamSimple: (model, context, options) => base.streamSimple(asOpenAI(model), context, options),
  };
}

type Claims = Record<string, unknown>;
const claimsOf = (jwt: string | undefined): Claims | undefined => {
  try {
    return JSON.parse(Buffer.from(jwt!.split(".")[1]!, "base64url").toString("utf8")) as Claims;
  } catch {
    return undefined;
  }
};

/**
 * Who signed in, from the sign-in's ID token: the ChatGPT user id, which stays the same across sign-ins and devices.
 * It comes straight from OpenAI's token endpoint over TLS, so its claims are read as is.
 */
export function identityOf(idToken: string | undefined): { subject: string; email?: string } {
  const claims = claimsOf(idToken) ?? {};
  const auth = (claims["https://api.openai.com/auth"] ?? {}) as Claims;
  const profile = (claims["https://api.openai.com/profile"] ?? {}) as Claims;
  const text = (value: unknown) => (typeof value === "string" && value ? value : undefined);
  const email = text(claims.email) ?? text(profile.email);
  const user = text(auth.chatgpt_user_id) ?? text(auth.user_id);
  if (user) return { subject: `user:${user}`, ...(email && { email }) };
  if (email && claims.email_verified !== false) return { subject: `email:${email.toLowerCase()}`, email };
  throw new HttpError(502, "ChatGPT signed you in but didn't say who you are, so anyicon can't make an account.");
}

/**
 * pi-ai drops the ID token after checking it's there, so it's read off the token response on its way past. Sign-ins run
 * one at a time (startLogin refuses a second), so the latest code exchange is the one under way.
 */
let lastIdToken: string | undefined;
function watchSignIns() {
  const fetch = globalThis.fetch;
  globalThis.fetch = async (input, init) => {
    const response = await fetch(input, init);
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    if (url === TOKEN_URL && String(init?.body).includes("grant_type=authorization_code") && response.ok)
      lastIdToken = ((await response.clone().json().catch(() => ({}))) as { id_token?: string }).id_token;
    return response;
  };
}

export function createUsers(home: string, models: MutableModels, credentials: CredentialStore) {
  const logins = new Map<string, Login>();
  const sessionsFile = join(home, "sessions.json");
  let sessions: Promise<Record<string, string>> = readJson(sessionsFile, {});
  let deviceId: string | undefined;
  watchSignIns();

  async function installationId() {
    const file = join(home, "device-id");
    deviceId ??= (await readFile(file, "utf8").catch(() => "")).trim();
    if (!deviceId) await writeFile(file, (deviceId = randomUUID()));
  }

  function provide(id: string) {
    if (!models.getProvider(id)) models.setProvider(chatgptProvider(id));
    return id;
  }

  const profileOf = (id: string) => readJson<{ email?: string; stable?: boolean }>(join(home, "users", id, "profile.json"), {});

  async function accountFor(id: string): Promise<Account> {
    const { email } = await profileOf(id);
    return { id, provider: provide(ACCOUNT + id), ...(email && { email }) };
  }

  /** Accounts made before the ID token was read were keyed by a per-sign-in salt: one person, one account per sign-in. */
  const isLegacy = async (id: string) => !(await profileOf(id)).stable;

  async function bind(session: string, account: string | undefined) {
    const next = { ...(await sessions) };
    if (account) next[session] = account;
    else delete next[session];
    sessions = Promise.resolve(next);
    await writeJsonAtomic(sessionsFile, next, 0o600);
  }

  return {
    /** The request's browser and account, setting the session cookie on a first visit. */
    async identify(request: IncomingMessage, response?: ServerResponse): Promise<User> {
      let token = new RegExp(`(?:^|;\\s*)${COOKIE}=([A-Za-z0-9_-]{43})`).exec(request.headers.cookie ?? "")?.[1];
      if (!token) {
        if (!response) throw new HttpError(401, "Reload the page.");
        token = randomBytes(32).toString("base64url");
        // Behind an HTTPS proxy (the Cloudflare tunnel) the cookie must never travel over plain HTTP.
        const secure = request.headers["x-forwarded-proto"] === "https" ? "; Secure" : "";
        response.setHeader("set-cookie", `${COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=315360000${secure}`);
      }
      const session = hash(token);
      const account = (await sessions)[session];
      // A legacy account reads as signed out, so the person signs in again and it's merged into their real one.
      return { session, account: account && !(await isLegacy(account)) ? await accountFor(account) : null };
    },

    /** Providers for every saved sign-in, so runs that resume after a restart find their credential. */
    async restore() {
      for (const { providerId } of await credentials.list()) {
        if (providerId.startsWith(ACCOUNT)) provide(providerId);
        if (providerId.startsWith(SIGNING_IN)) await credentials.delete(providerId);
      }
    },

    async status(user: User) {
      const signedIn = user.account !== null && (await models.getAuth(user.account.provider).catch(() => undefined)) !== undefined;
      return { signedIn, email: user.account?.email ?? null, login: logins.get(user.session)?.authUrl ?? null };
    },

    /**
     * Starts Sign in with ChatGPT on a provider of its own (`signin-<session>`): the account isn't known until the
     * token arrives. OpenAI returns to 127.0.0.1:1455, which the browser can't reach here, so the person pastes it back.
     */
    async startLogin(user: User): Promise<string> {
      const previous = logins.get(user.session);
      if (previous) {
        previous.cancel();
        await previous.done.catch(() => undefined); // frees the callback port
      }
      if (logins.size > 0) throw new HttpError(409, "Someone else is signing in right now. Try again in a minute.");
      await installationId();
      const provider = provide(SIGNING_IN + user.session);
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), LOGIN_TIMEOUT_MS);
      let paste!: (url: string) => void;
      const pasted = new Promise<string>((resolve) => (paste = resolve));
      let announce!: (url: string) => void;
      let fail!: (error: Error) => void;
      const announced = new Promise<string>((resolve, reject) => ((announce = resolve), (fail = reject)));

      const signIn = async () => {
        await models.login(
          provider,
          "oauth",
          {
            signal: controller.signal,
            notify: (event) => {
              if (event.type === "auth_url") announce((login.authUrl = event.url));
            },
            prompt: (prompt: AuthPrompt) => {
              if (prompt.type !== "manual_code") return Promise.reject(new Error("Unsupported sign-in step"));
              return Promise.race([
                pasted,
                new Promise<string>((_, reject) => prompt.signal?.addEventListener("abort", () => reject(new Error("Sign-in cancelled")))),
              ]);
            },
          },
          { getDeviceId: () => deviceId!, agentName: "anyicon" },
        );
        const credential = await credentials.read(provider);
        const { subject, email } = identityOf(lastIdToken);
        lastIdToken = undefined;
        const account = hash(`openai:${subject}`);
        await credentials.modify(ACCOUNT + account, async () => credential);
        await writeJsonAtomic(join(home, "users", account, "profile.json"), { ...(email && { email }), stable: true }, 0o600);
        provide(ACCOUNT + account);
        const before = (await sessions)[user.session];
        if (before && before !== account && (await isLegacy(before))) login.merged = { from: before, to: account };
        await bind(user.session, account);
      };
      const login: Login = {
        authUrl: "",
        paste,
        cancel: () => controller.abort(),
        done: signIn().finally(async () => {
          clearTimeout(timer);
          if (logins.get(user.session) === login) logins.delete(user.session);
          await credentials.delete(provider).catch(() => undefined);
          models.deleteProvider(provider);
        }),
      };
      login.done.catch(fail);
      logins.set(user.session, login);
      return announced;
    },

    async finishLogin(user: User, url: string): Promise<Merge | undefined> {
      const login = logins.get(user.session);
      if (!login) throw new HttpError(409, "Start the sign-in again.");
      const trimmed = url.trim();
      if (!trimmed.startsWith(`${CALLBACK}?`)) throw new HttpError(400, `Paste the whole address, starting with ${CALLBACK}`);
      login.paste(trimmed);
      await login.done.catch((error: Error) => {
        throw error instanceof HttpError ? error : new HttpError(400, error.message);
      });
      return login.merged;
    },

    /** Signs this browser out. The account's sign-in stays for its other browsers. */
    async logout(user: User) {
      logins.get(user.session)?.cancel();
      await bind(user.session, undefined);
    },
  };
}

export type Users = ReturnType<typeof createUsers>;
