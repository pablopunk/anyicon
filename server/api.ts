/** REST + one live WebSocket. Views travel as Pi Durable watch ops, applied in the browser (tau's live pattern). */
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import type { IncomingMessage, ServerResponse } from "node:http";
import { extname, join, normalize } from "node:path";
import type { ImageContent } from "@earendil-works/pi-ai";
import type { Models } from "@earendil-works/pi-ai/models";
import type { WatchHandle } from "@earendil-works/pi-durable";
import type { WebSocket } from "ws";
import { hasMark, type Icon } from "../src/icon/model";
import type { Analytics } from "./analytics";
import type { LibraryItem } from "./docs";
import { exportZipAsync, thumbnailPngAsync } from "./export-pool";
import { type Agent, HttpError, type Icons } from "./icons";
import { latestSol, THINKING } from "./model-choice";
import type { User, Users } from "./users";

type Deps = {
  icons: Icons;
  models: Models;
  users: Users;
  /** A model everyone may use without signing in (the scripted dev model). */
  shared?: { provider: string; modelId: string };
  webRoot: string;
  analytics?: Analytics;
};

/** Big enough for a message with a few attached images (the browser shrinks them first). */
const MAX_BODY = 24 * 1024 * 1024;

async function body(request: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request) {
    size += (chunk as Buffer).length;
    if (size > MAX_BODY) throw new HttpError(413, "That message is too large.");
    chunks.push(chunk as Buffer);
  }
  const text = Buffer.concat(chunks).toString("utf8");
  return text ? (JSON.parse(text) as Record<string, unknown>) : {};
}

function send(response: ServerResponse, status: number, value: unknown) {
  response.writeHead(status, { "content-type": "application/json" });
  response.end(JSON.stringify(value));
}

const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript",
  ".css": "text/css",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".webmanifest": "application/manifest+json",
  ".woff2": "font/woff2",
};

export const MAX_IMAGES = 4;
const IMAGE_TYPES = new Set(["image/png", "image/jpeg", "image/webp", "image/gif"]);
/** Base64 characters per image: about 5 MB of image. */
const MAX_IMAGE_CHARS = 7_000_000;

/** Images attached to a message, as the model reads them: a few, of common types, base64 without a data: prefix. */
export function readImages(value: unknown): ImageContent[] {
  if (value === undefined) return [];
  if (!Array.isArray(value)) throw new HttpError(400, "Invalid images.");
  if (value.length > MAX_IMAGES) throw new HttpError(400, `Attach at most ${MAX_IMAGES} images.`);
  return value.map((item) => {
    const { data, mimeType } = (item ?? {}) as { data?: unknown; mimeType?: unknown };
    if (typeof mimeType !== "string" || !IMAGE_TYPES.has(mimeType)) throw new HttpError(400, "Images must be PNG, JPEG, WebP or GIF.");
    if (typeof data !== "string" || !data || data.length > MAX_IMAGE_CHARS || !/^[A-Za-z0-9+/]+={0,2}$/.test(data))
      throw new HttpError(400, "An image is too large or unreadable.");
    return { type: "image" as const, data, mimeType };
  });
}

export function createApi(deps: Deps) {
  const { icons, models, users, shared } = deps;
  const analytics = deps.analytics;

  /** Whose icons these are: the signed-in account, or with the shared dev model, the browser. */
  const ownerOf = (user: User) => (user.account ? `account:${user.account.id}` : shared ? `session:${user.session}` : null);
  const visible = (user: User, item: { owner?: string }) => item.owner === undefined || item.owner === ownerOf(user);

  async function assertOwns(user: User, id: number) {
    const item = (await icons.library()).find((entry) => entry.id === id && entry.deletedAt === undefined);
    if (!item || !visible(user, item)) throw new HttpError(404, "No such icon.");
  }

  function visibleLibrary(user: User, items: LibraryItem[]) {
    return items.filter((item) => item.deletedAt === undefined && visible(user, item)).sort((a, b) => b.updatedAt - a.updatedAt);
  }

  async function libraryWithIcons(user: User) {
    const items = visibleLibrary(user, await icons.library());
    return Promise.all(
      items.map(async (item) => ({ ...item, icon: await icons.icon(item.id).catch(() => null) })),
    );
  }

  /** The account's newest Sol at medium thinking; with the shared dev model, that one. */
  async function agentOf(user: User): Promise<{ agent: Agent; owner: string }> {
    const owner = ownerOf(user);
    if (!owner) throw new HttpError(409, "Sign in with ChatGPT first.");
    if (shared && !user.account) return { agent: { model: shared }, owner };
    const model = latestSol(await models.getAvailable(user.account!.provider));
    if (!model) throw new HttpError(409, "Your ChatGPT account has no Sol model available.");
    return { agent: { model: { provider: model.provider, modelId: model.id }, thinkingLevel: THINKING }, owner };
  }

  async function modelName(user: User) {
    if (shared && !user.account) return models.getModel(shared.provider, shared.modelId)?.name ?? null;
    return user.account ? (latestSol(await models.getAvailable(user.account.provider))?.name ?? null) : null;
  }

  async function route(user: User, request: IncomingMessage, response: ServerResponse, path: string, method: string) {
    const account = user.account?.id;
    const track = (name: string, page: string, data?: Record<string, string | number | boolean>) => analytics?.event(request, name, { page, data, account });
    if (path === "/api/seen" && method === "POST") {
      analytics?.page(request, await body(request).catch(() => null), account);
      return send(response, 200, { ok: true });
    }
    if (path === "/api/library" && method === "GET") return send(response, 200, await libraryWithIcons(user));
    if (path === "/api/icons" && method === "POST") {
      const { agent, owner } = await agentOf(user);
      const { style } = await body(request).catch(() => ({}) as Record<string, unknown>);
      const id = await icons.create(agent, owner, typeof style === "string" && style ? style : undefined);
      track("icon created", "/", { style: typeof style === "string" && style ? style : "ai" });
      return send(response, 200, { id });
    }
    if (path === "/api/settings" && method === "GET")
      return send(response, 200, { account: await users.status(user), model: await modelName(user), thinking: THINKING, shared: !!shared });
    if (path === "/api/login" && method === "POST") {
      const authUrl = await users.startLogin(user);
      track("sign-in started", "/");
      return send(response, 200, { authUrl });
    }
    if (path === "/api/login" && method === "PUT") {
      const merged = await users.finishLogin(user, String((await body(request)).url ?? ""));
      if (merged) await icons.transfer(`account:${merged.from}`, `account:${merged.to}`);
      analytics?.event(request, "signed in", { page: "/", account: (await users.identify(request)).account?.id });
      return send(response, 200, { ok: true });
    }
    if (path === "/api/login" && method === "DELETE") {
      await users.logout(user);
      track("signed out", "/");
      return send(response, 200, { ok: true });
    }
    const match = /^\/api\/icons\/(\d+)(?:\/([a-z.]+))?$/.exec(path);
    if (!match) throw new HttpError(404, "Not found.");
    const id = Number(match[1]);
    const action = match[2];
    await assertOwns(user, id);
    if (action === undefined && method === "DELETE") {
      await icons.remove(id);
      track("icon deleted", "/icon");
      return send(response, 200, { ok: true });
    }
    if (action === "icon" && method === "GET") return send(response, 200, await icons.icon(id));
    if (action === "thumbnail.png" && method === "GET") {
      const icon = await icons.icon(id);
      if (!hasMark(icon)) return response.writeHead(204).end();
      const png = await thumbnailPngAsync(icon);
      response.writeHead(200, { "content-type": "image/png", "content-length": png.length });
      return response.end(png);
    }
    if (action === "snapshot" && method === "GET") return send(response, 200, await icons.snapshot(id));
    if (action === "messages" && method === "POST") {
      const { text = "", requestId, images: raw } = (await body(request)) as { text?: string; requestId?: string; images?: unknown };
      const images = readImages(raw);
      if (typeof text !== "string" || (!text.trim() && images.length === 0)) throw new HttpError(400, "Empty message.");
      await icons.send((await agentOf(user)).agent, id, text.trim(), requestId ?? randomUUID(), images);
      track("message sent", "/icon", { chars: text.trim().length, images: images.length });
      return send(response, 200, { ok: true });
    }
    if (action === "stop" && method === "POST") {
      await icons.stop(id);
      track("stopped", "/icon");
      return send(response, 200, { ok: true });
    }
    if (action === "versions" && method === "GET") return send(response, 200, await icons.versions(id));
    if (action === "version" && method === "GET") {
      const entryId = Number(new URL(request.url ?? "/", "http://localhost").searchParams.get("entryId"));
      if (!Number.isSafeInteger(entryId) || entryId < 1) throw new HttpError(400, "Invalid icon version.");
      return send(response, 200, await icons.versionIcon(id, entryId));
    }
    if (action === "restore" && method === "POST") {
      const { entryId } = (await body(request)) as { entryId: number };
      if (!Number.isSafeInteger(entryId) || entryId < 1) throw new HttpError(400, "Invalid icon version.");
      const { agent, owner } = await agentOf(user);
      return send(response, 200, { id: await icons.restore(agent, owner, id, entryId) });
    }
    if (action === "fork" && method === "POST") {
      const { entryId } = (await body(request)) as { entryId?: number };
      const { agent, owner } = await agentOf(user);
      const variant = await icons.fork(agent, owner, id, entryId);
      track("variant created", "/icon", { from: entryId === undefined ? "latest" : "message" });
      return send(response, 200, { id: variant });
    }
    if (action === "export.zip" && method === "GET") {
      const { name, zip } = await exportZipAsync(await icons.icon(id));
      track("exported", "/icon");
      response.writeHead(200, { "content-type": "application/zip", "content-disposition": `attachment; filename="${name}"`, "content-length": zip.length });
      return response.end(zip);
    }
    throw new HttpError(404, "Not found.");
  }

  /**
   * Built files. Hashed `/assets/*` never change, so caches keep them; everything else (the page, favicons, the
   * manifest) revalidates, so a deploy shows at once, also through the Cloudflare edge. Unknown paths get the page.
   */
  async function serveStatic(response: ServerResponse, path: string) {
    const requested = normalize(join(deps.webRoot, path === "/" ? "index.html" : path));
    const found = requested.startsWith(deps.webRoot) ? await readFile(requested).catch(() => undefined) : undefined;
    const file = found ? requested : join(deps.webRoot, "index.html");
    const data = found ?? (await readFile(file).catch(() => undefined));
    if (!data) {
      response.writeHead(404).end("Build the web app first: pnpm build");
      return;
    }
    const immutable = found !== undefined && path.startsWith("/assets/");
    response.writeHead(200, {
      "content-type": TYPES[extname(file)] ?? "application/octet-stream",
      "cache-control": immutable ? "public, max-age=31536000, immutable" : "no-cache",
    });
    response.end(data);
  }

  async function handle(request: IncomingMessage, response: ServerResponse) {
    const url = new URL(request.url ?? "/", "http://localhost");
    try {
      // Everything under /api is someone's (icons, exports, sign-in): never stored by the browser or the edge.
      if (url.pathname.startsWith("/api/")) response.setHeader("cache-control", "private, no-store");
      const user = await users.identify(request, response);
      if (url.pathname.startsWith("/api/")) await route(user, request, response, url.pathname, request.method ?? "GET");
      else await serveStatic(response, url.pathname);
    } catch (error) {
      const status = error instanceof HttpError ? error.status : 500;
      if (status === 500) console.error("anyicon:", error);
      if (!response.headersSent) send(response, status, { error: error instanceof Error ? error.message : String(error) });
    }
  }

  /** One socket per browser tab: the library always, plus the open icon's conversation view and icon document. */
  async function live(socket: WebSocket, request: IncomingMessage) {
    const identified = users.identify(request).catch(() => null);
    const out = (message: unknown) => {
      if (socket.readyState === socket.OPEN) socket.send(JSON.stringify(message));
    };
    let watches: WatchHandle<unknown>[] = [];
    let generation = 0;
    const stopAll = async () => {
      const old = watches;
      watches = [];
      await Promise.all(old.map((w) => w.stop()));
    };

    socket.on("message", async (raw) => {
      let sub: number | undefined;
      try {
        const message = JSON.parse(String(raw)) as { type: string; id?: number; sub?: number };
        // The browser's number for this open, echoed on everything it causes, so it can drop what a stopped watch
        // still sends (a callback already running when stop() is called finishes anyway).
        sub = message.sub;
        const mine = ++generation;
        await stopAll();
        if (message.type !== "open" || message.id === undefined) return;
        const user = await identified;
        if (!user || mine !== generation) return;
        const id = message.id;
        await assertOwns(user, id);
        const view = await icons.watchConversation(id);
        const icon = await icons.watchIcon(id).catch(async (error) => {
          await view.stop();
          throw error;
        });
        if (mine !== generation) {
          await view.stop();
          await icon?.stop();
          return;
        }
        watches = [view as WatchHandle<unknown>, ...(icon ? [icon as WatchHandle<unknown>] : [])];
        out({ type: "view", id, sub, ops: [["r", view.value]] });
        view.start(async (_value, ops) => out({ type: "view", id, sub, ops }));
        if (icon) {
          out({ type: "icon", id, sub, icon: (icon.value as { icon: Icon } | null)?.icon ?? null });
          icon.start(async (value) => out({ type: "icon", id, sub, icon: (value as { icon: Icon } | null)?.icon ?? null }));
        }
      } catch (error) {
        out({ type: "error", sub, error: error instanceof Error ? error.message : String(error) });
      }
    });
    let library: Awaited<ReturnType<Icons["watchLibrary"]>>;
    socket.on("close", () => {
      generation++;
      void stopAll();
      void library?.stop();
    });

    try {
      const user = await identified;
      if (socket.readyState !== socket.OPEN) return;
      if (!user) return socket.close(4401, "Reload the page.");
      const watch = await icons.watchLibrary();
      if (socket.readyState !== socket.OPEN) {
        await watch?.stop();
        return;
      }
      library = watch;
      const sendLibrary = (value: { items: LibraryItem[] } | null) => {
        const items = visibleLibrary(user, value?.items ?? []).map(({ id, title, updatedAt, forkOf }) => ({ id, title, updatedAt, forkOf }));
        out({ type: "library", items });
      };
      sendLibrary(watch?.value ?? null);
      watch?.start(async (value) => sendLibrary(value));
    } catch (error) {
      console.error("anyicon library:", error);
      socket.close(1011, "Could not load the library.");
    }
  }

  return { handle, live };
}
