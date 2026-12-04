/**
 * Accounts are ChatGPT accounts. Each browser holds a random session token in an HttpOnly cookie; signing in with
 * ChatGPT binds that session to the account named by OpenAI's token (`sub`), so the same person gets the same account
 * and icons in any browser. An account's sign-in is its own provider (`chatgpt-<account>`), a copy of pi-ai's
 * OpenAI provider with only the OAuth method, so the credential store keys accounts apart and a turn runs on the
 * subscription of whoever sent it.
 */
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import type { IncomingMessage, ServerResponse } from "node:http";
import { join } from "node:path";
import type { AuthPrompt, Credential, CredentialStore, Provider } from "@earendil-works/pi-ai";
import type { MutableModels } from "@earendil-works/pi-ai/models";
import { openaiProvider } from "@earendil-works/pi-ai/providers/openai";
import { readJson, writeJsonAtomic } from "./harness";
import { HttpError } from "./icons";

const COOKIE = "anyicon_session";
const ACCOUNT = "chatgpt-";
const SIGNING_IN = "signin-";
const CALLBACK = "http://127.0.0.1:1455/auth/callback";
const LOGIN_TIMEOUT_MS = 5 * 60 * 1000;

export type Account = { id: string; provider: string; email?: string };
/** A browser: its session, and the account it's signed in to. */
export type User = { session: string; account: Account | null };
type Login = { authUrl: string; paste(url: string): void; cancel(): void; done: Promise<void> };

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

/** Who the token belongs to. It comes straight from OpenAI's token endpoint over TLS, so its claims are read as is. */
export function identityOf(credential: Credential | undefined): { subject: string; email?: string } {
  const access = credential?.type === "oauth" ? credential.access : undefined;
  try {
    const claims = JSON.parse(Buffer.from(access!.split(".")[1]!, "base64url").toString("utf8")) as Record<string, unknown>;
    const profile = claims["https://api.openai.com/profile"] as { email?: string } | undefined;
    const email = profile?.email ?? (typeof claims.email === "string" ? claims.email : undefined);
    if (typeof claims.sub === "string" && claims.sub) return { subject: claims.sub, ...(email && { email }) };
  } catch {}
  throw new HttpError(502, "ChatGPT signed you in but didn't say who you are, so anyicon can't make an account.");
}

export function createUsers(home: string, models: MutableModels, credentials: CredentialStore) {
  const logins = new Map<string, Login>();
  const sessionsFile = join(home, "sessions.json");
  let sessions: Promise<Record<string, string>> = readJson(sessionsFile, {});
  let deviceId: string | undefined;

  async function installationId() {
    const file = join(home, "device-id");
    deviceId ??= (await readFile(file, "utf8").catch(() => "")).trim();
    if (!deviceId) await writeFile(file, (deviceId = randomUUID()));
  }

  function provide(id: string) {
    if (!models.getProvider(id)) models.setProvider(chatgptProvider(id));
    return id;
  }

  async function accountFor(id: string): Promise<Account> {
    const dir = join(home, "users", id);
    const { email } = await readJson<{ email?: string }>(join(dir, "profile.json"), {});
    return { id, provider: provide(ACCOUNT + id), ...(email && { email }) };
  }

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
      return { session, account: account ? await accountFor(account) : null };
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
        const { subject, email } = identityOf(credential);
        const account = hash(`openai:${subject}`);
        await credentials.modify(ACCOUNT + account, async () => credential);
        await writeJsonAtomic(join(home, "users", account, "profile.json"), { email }, 0o600);
        provide(ACCOUNT + account);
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

    async finishLogin(user: User, url: string) {
      const login = logins.get(user.session);
      if (!login) throw new HttpError(409, "Start the sign-in again.");
      const trimmed = url.trim();
      if (!trimmed.startsWith(`${CALLBACK}?`)) throw new HttpError(400, `Paste the whole address, starting with ${CALLBACK}`);
      login.paste(trimmed);
      await login.done.catch((error: Error) => {
        throw error instanceof HttpError ? error : new HttpError(400, error.message);
      });
    },

    /** Signs this browser out. The account's sign-in stays for its other browsers. */
    async logout(user: User) {
      logins.get(user.session)?.cancel();
      await bind(user.session, undefined);
    },
  };
}

export type Users = ReturnType<typeof createUsers>;
