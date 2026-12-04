/**
 * People without accounts: each browser gets a random token in an HttpOnly cookie, and everything personal is keyed
 * by a hash of it: the ChatGPT sign-in, the model choice. A sign-in becomes its own provider (`chatgpt-<user>`), a copy
 * of pi-ai's OpenAI provider with only the OAuth method, so the credential store keys it apart and a chat always runs
 * on the subscription of whoever sent its last message.
 */
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import type { IncomingMessage, ServerResponse } from "node:http";
import { join } from "node:path";
import type { AuthPrompt, Provider } from "@earendil-works/pi-ai";
import type { MutableModels } from "@earendil-works/pi-ai/models";
import { openaiProvider } from "@earendil-works/pi-ai/providers/openai";
import { type Settings, settingsStore } from "./harness";
import { HttpError } from "./icons";

const COOKIE = "anyicon_user";
const PREFIX = "chatgpt-";
const CALLBACK = "http://127.0.0.1:1455/auth/callback";
const LOGIN_TIMEOUT_MS = 5 * 60 * 1000;

export type User = { id: string; provider: string; settings: ReturnType<typeof settingsStore> };

function chatgptProvider(id: string): Provider {
  const base = openaiProvider() as Provider;
  const own = <M extends { provider: string }>(model: M): M => ({ ...model, provider: id });
  return {
    ...base,
    id,
    name: "ChatGPT",
    auth: { oauth: base.auth.oauth! },
    getModels: () => base.getModels().map(own),
    getAllModels: () => (base.getAllModels?.() ?? base.getModels()).map(own),
  };
}

type Login = { authUrl: string; error?: string; paste(url: string): void; cancel(): void; done: Promise<void> };

export function createUsers(home: string, models: MutableModels) {
  const logins = new Map<string, Login>();
  const deviceIdFile = join(home, "device-id");
  let deviceId: string | undefined;

  async function installationId() {
    deviceId ??= (await readFile(deviceIdFile, "utf8").catch(() => "")).trim();
    if (!deviceId) await writeFile(deviceIdFile, (deviceId = randomUUID()));
    return deviceId;
  }

  function userFor(id: string): User {
    const provider = PREFIX + id;
    if (!models.getProvider(provider)) models.setProvider(chatgptProvider(provider));
    return { id, provider, settings: settingsStore(join(home, "users", id)) };
  }

  /** The request's person, setting the cookie on a first visit. */
  function identify(request: IncomingMessage, response?: ServerResponse): User {
    const token = /(?:^|;\s*)anyicon_user=([A-Za-z0-9_-]{43})/.exec(request.headers.cookie ?? "")?.[1];
    if (token) return userFor(hash(token));
    if (!response) throw new HttpError(401, "Reload the page.");
    const fresh = randomBytes(32).toString("base64url");
    response.setHeader("set-cookie", `${COOKIE}=${fresh}; Path=/; HttpOnly; SameSite=Lax; Max-Age=315360000`);
    return userFor(hash(fresh));
  }

  return {
    identify,

    /** Providers for every saved sign-in, so runs that resume after a restart find their credential. */
    async restore(stored: readonly { providerId: string }[]) {
      for (const { providerId } of stored) if (providerId.startsWith(PREFIX)) userFor(providerId.slice(PREFIX.length));
    },

    async status(user: User) {
      const signedIn = (await models.getAuth(user.provider).catch(() => undefined)) !== undefined;
      const login = logins.get(user.id);
      return { signedIn, login: login ? { authUrl: login.authUrl, error: login.error } : null };
    },

    /** Starts Sign in with ChatGPT. OpenAI returns to 127.0.0.1:1455, which the browser can't reach here, so the person pastes that address back. */
    async startLogin(user: User): Promise<string> {
      const previous = logins.get(user.id);
      if (previous) {
        previous.cancel();
        await previous.done.catch(() => undefined); // frees the callback port
      }
      if (logins.size > 0) throw new HttpError(409, "Someone else is signing in right now. Try again in a minute.");
      await installationId();
      const controller = new AbortController();
      let paste!: (url: string) => void;
      const pasted = new Promise<string>((resolve) => (paste = resolve));
      let announce!: (url: string) => void;
      let fail!: (error: Error) => void;
      const announced = new Promise<string>((resolve, reject) => ((announce = resolve), (fail = reject)));
      const timer = setTimeout(() => controller.abort(), LOGIN_TIMEOUT_MS);
      const login: Login = {
        authUrl: "",
        paste,
        cancel: () => controller.abort(),
        done: models
          .login(
            user.provider,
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
          )
          .then(() => undefined)
          .finally(() => {
            clearTimeout(timer);
            if (logins.get(user.id) === login) logins.delete(user.id);
          }),
      };
      login.done.catch(fail);
      logins.set(user.id, login);
      return announced;
    },

    async finishLogin(user: User, url: string) {
      const login = logins.get(user.id);
      if (!login) throw new HttpError(409, "Start the sign-in again.");
      const trimmed = url.trim();
      if (!trimmed.startsWith(`${CALLBACK}?`)) throw new HttpError(400, `Paste the whole address, starting with ${CALLBACK}`);
      login.paste(trimmed);
      await login.done.catch((error: Error) => {
        throw new HttpError(400, error.message);
      });
    },

    async logout(user: User) {
      logins.get(user.id)?.cancel();
      await models.logout(user.provider);
      const settings = await user.settings.read();
      if (settings.model?.provider === user.provider) await user.settings.write({ ...settings, model: undefined });
    },
  };
}

const hash = (token: string) => createHash("sha256").update(token).digest("hex").slice(0, 16);

export type Users = ReturnType<typeof createUsers>;
export type { Settings };
