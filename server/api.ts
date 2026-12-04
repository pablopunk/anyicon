/** REST + one live WebSocket. Views travel as Pi Durable watch ops, applied in the browser (tau's live pattern). */
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import type { IncomingMessage, ServerResponse } from "node:http";
import { extname, join, normalize } from "node:path";
import type { Models } from "@earendil-works/pi-ai/models";
import type { WatchHandle } from "@earendil-works/pi-durable";
import type { WebSocket } from "ws";
import type { Icon } from "../src/icon/model";
import { exportZip } from "./export";
import type { FileCredentialStore, Settings } from "./harness";
import { HttpError, type Icons } from "./icons";

type Deps = {
  icons: Icons;
  models: Models;
  credentials: FileCredentialStore;
  settings: { read(): Promise<Settings>; write(settings: Settings): Promise<void> };
  webRoot: string;
};

async function body(request: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  for await (const chunk of request) chunks.push(chunk as Buffer);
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
};

export function createApi(deps: Deps) {
  const { icons, models, credentials, settings } = deps;

  async function libraryWithIcons() {
    const items = (await icons.library()).filter((item) => item.deletedAt === undefined);
    const withIcons = await Promise.all(
      items.map(async (item) => ({ ...item, icon: await icons.icon(item.id).catch(() => null) })),
    );
    return withIcons.sort((a, b) => b.updatedAt - a.updatedAt);
  }

  async function modelList() {
    const available = await models.getAvailable();
    return available.map((m) => ({
      provider: m.provider,
      modelId: m.id,
      name: m.name,
      images: m.input.includes("image"),
      reasoning: m.reasoning,
    }));
  }

  async function route(request: IncomingMessage, response: ServerResponse, path: string, method: string) {
    if (path === "/api/library" && method === "GET") return send(response, 200, await libraryWithIcons());
    if (path === "/api/icons" && method === "POST") return send(response, 200, { id: await icons.create() });
    if (path === "/api/settings" && method === "GET") {
      const providers = await Promise.all(
        models.getProviders().map(async (p) => ({ id: p.id, name: p.name, configured: (await models.getAuth(p.id).catch(() => undefined)) !== undefined })),
      );
      return send(response, 200, { settings: await settings.read(), models: await modelList(), providers });
    }
    if (path === "/api/settings" && method === "PUT") {
      const next = (await body(request)) as Settings;
      await settings.write({ ...(await settings.read()), ...next });
      return send(response, 200, { ok: true });
    }
    if (path === "/api/keys" && method === "PUT") {
      const { provider, key } = (await body(request)) as { provider?: string; key?: string };
      if (!provider || !models.getProviders().some((p) => p.id === provider)) throw new HttpError(400, "Unknown provider.");
      if (key) await credentials.modify(provider, async () => ({ type: "api_key", key: key.trim() }));
      else await credentials.delete(provider);
      return send(response, 200, { ok: true });
    }
    const match = /^\/api\/icons\/(\d+)(?:\/([a-z.]+))?$/.exec(path);
    if (!match) throw new HttpError(404, "Not found.");
    const id = Number(match[1]);
    const action = match[2];
    if (action === undefined && method === "DELETE") {
      await icons.remove(id);
      return send(response, 200, { ok: true });
    }
    if (action === "icon" && method === "GET") return send(response, 200, await icons.icon(id));
    if (action === "messages" && method === "POST") {
      const { text, requestId } = (await body(request)) as { text?: string; requestId?: string };
      if (!text?.trim()) throw new HttpError(400, "Empty message.");
      await icons.send(id, text, requestId ?? randomUUID());
      return send(response, 200, { ok: true });
    }
    if (action === "stop" && method === "POST") {
      await icons.stop(id);
      return send(response, 200, { ok: true });
    }
    if (action === "fork" && method === "POST") {
      const { entryId } = (await body(request)) as { entryId?: number };
      return send(response, 200, { id: await icons.fork(id, entryId) });
    }
    if (action === "export.zip" && method === "GET") {
      const { name, zip } = exportZip(await icons.icon(id));
      response.writeHead(200, { "content-type": "application/zip", "content-disposition": `attachment; filename="${name}"` });
      return response.end(zip);
    }
    throw new HttpError(404, "Not found.");
  }

  async function serveStatic(response: ServerResponse, path: string) {
    const file = normalize(join(deps.webRoot, path === "/" ? "index.html" : path));
    const inside = file.startsWith(deps.webRoot);
    const data = inside
      ? await readFile(file).catch(() => readFile(join(deps.webRoot, "index.html")))
      : undefined;
    if (!data) {
      response.writeHead(404).end("Build the web app first: pnpm build");
      return;
    }
    response.writeHead(200, { "content-type": TYPES[extname(file)] ?? "text/html; charset=utf-8" });
    response.end(data);
  }

  async function handle(request: IncomingMessage, response: ServerResponse) {
    const url = new URL(request.url ?? "/", "http://localhost");
    try {
      if (url.pathname.startsWith("/api/")) await route(request, response, url.pathname, request.method ?? "GET");
      else await serveStatic(response, url.pathname);
    } catch (error) {
      const status = error instanceof HttpError ? error.status : 500;
      if (status === 500) console.error("anyicon:", error);
      if (!response.headersSent) send(response, status, { error: error instanceof Error ? error.message : String(error) });
    }
  }

  /** One socket per browser tab: the library always, plus the open icon's conversation view and icon document. */
  async function live(socket: WebSocket) {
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

    const library = await icons.watchLibrary();
    out({ type: "library", items: await libraryWithIcons() });
    library?.start(async () => out({ type: "library", items: await libraryWithIcons() }));

    socket.on("message", async (raw) => {
      try {
        const message = JSON.parse(String(raw)) as { type: string; id?: number };
        const mine = ++generation;
        await stopAll();
        if (message.type !== "open" || message.id === undefined) return;
        const id = message.id;
        const view = await icons.watchConversation(id);
        const icon = await icons.watchIcon(id);
        if (mine !== generation) {
          await view.stop();
          await icon?.stop();
          return;
        }
        watches = [view as WatchHandle<unknown>, ...(icon ? [icon as WatchHandle<unknown>] : [])];
        out({ type: "view", id, ops: [["r", view.value]] });
        view.start(async (_value, ops) => out({ type: "view", id, ops }));
        if (icon) {
          out({ type: "icon", id, icon: (icon.value as { icon: Icon } | null)?.icon ?? null });
          icon.start(async (value) => out({ type: "icon", id, icon: (value as { icon: Icon } | null)?.icon ?? null }));
        }
      } catch (error) {
        out({ type: "error", error: error instanceof Error ? error.message : String(error) });
      }
    });
    socket.on("close", () => {
      generation++;
      void stopAll();
      void library?.stop();
    });
  }

  return { handle, live };
}
