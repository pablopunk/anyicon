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
import type { Settings } from "./harness";
import { type Agent, HttpError, type Icons } from "./icons";
import type { User, Users } from "./users";

type Deps = {
  icons: Icons;
  models: Models;
  users: Users;
  /** A model everyone may use without signing in (the scripted dev model). */
  shared?: { provider: string; modelId: string };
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
  const { icons, models, users, shared } = deps;

  /** Whose icons these are: the signed-in account, or with the shared dev model, the browser. */
  const ownerOf = (user: User) => (user.account ? `account:${user.account.id}` : shared ? `session:${user.session}` : null);
  const visible = (user: User, item: { owner?: string }) => item.owner === undefined || item.owner === ownerOf(user);

  async function assertOwns(user: User, id: number) {
    const item = (await icons.library()).find((entry) => entry.id === id && entry.deletedAt === undefined);
    if (!item || !visible(user, item)) throw new HttpError(404, "No such icon.");
  }

  async function libraryWithIcons(user: User) {
    const items = (await icons.library()).filter((item) => item.deletedAt === undefined && visible(user, item));
    const withIcons = await Promise.all(
      items.map(async (item) => ({ ...item, icon: await icons.icon(item.id).catch(() => null) })),
    );
    return withIcons.sort((a, b) => b.updatedAt - a.updatedAt);
  }

  async function modelList(user: User) {
    const available = [
      ...(user.account ? await models.getAvailable(user.account.provider) : []),
      ...(shared ? await models.getAvailable(shared.provider) : []),
    ];
    return available.map((m) => ({
      provider: m.provider,
      modelId: m.id,
      name: m.name,
      images: m.input.includes("image"),
      reasoning: m.reasoning,
    }));
  }

  const settingsOf = async (user: User) => (user.account ? await user.account.settings.read() : {});
  const mine = (user: User, provider: string) => provider === shared?.provider || provider === user.account?.provider;

  async function agentOf(user: User): Promise<{ agent: Agent; owner: string }> {
    const owner = ownerOf(user);
    const { model = shared, thinkingLevel } = await settingsOf(user);
    if (!owner || !model) throw new HttpError(409, "Sign in with ChatGPT and choose a model in settings first.");
    if (!mine(user, model.provider)) throw new HttpError(409, "Choose a model in settings.");
    return { agent: { model, ...(thinkingLevel && { thinkingLevel }) }, owner };
  }

  async function route(user: User, request: IncomingMessage, response: ServerResponse, path: string, method: string) {
    if (path === "/api/library" && method === "GET") return send(response, 200, await libraryWithIcons(user));
    if (path === "/api/icons" && method === "POST") {
      const { agent, owner } = await agentOf(user);
      return send(response, 200, { id: await icons.create(agent, owner) });
    }
    if (path === "/api/settings" && method === "GET") {
      const settings = await settingsOf(user);
      return send(response, 200, {
        settings: { ...settings, model: settings.model ?? shared },
        models: await modelList(user),
        account: await users.status(user),
      });
    }
    if (path === "/api/settings" && method === "PUT") {
      const next = (await body(request)) as Settings;
      if (!user.account) throw new HttpError(409, "Sign in first.");
      if (next.model && !mine(user, next.model.provider)) throw new HttpError(400, "That model isn't yours to use.");
      await user.account.settings.write({ ...(await user.account.settings.read()), ...next });
      return send(response, 200, { ok: true });
    }
    if (path === "/api/login" && method === "POST") return send(response, 200, { authUrl: await users.startLogin(user) });
    if (path === "/api/login" && method === "PUT") {
      await users.finishLogin(user, String((await body(request)).url ?? ""));
      return send(response, 200, { ok: true });
    }
    if (path === "/api/login" && method === "DELETE") {
      await users.logout(user);
      return send(response, 200, { ok: true });
    }
    const match = /^\/api\/icons\/(\d+)(?:\/([a-z.]+))?$/.exec(path);
    if (!match) throw new HttpError(404, "Not found.");
    const id = Number(match[1]);
    const action = match[2];
    await assertOwns(user, id);
    if (action === undefined && method === "DELETE") {
      await icons.remove(id);
      return send(response, 200, { ok: true });
    }
    if (action === "icon" && method === "GET") return send(response, 200, await icons.icon(id));
    if (action === "messages" && method === "POST") {
      const { text, requestId } = (await body(request)) as { text?: string; requestId?: string };
      if (!text?.trim()) throw new HttpError(400, "Empty message.");
      await icons.send((await agentOf(user)).agent, id, text, requestId ?? randomUUID());
      return send(response, 200, { ok: true });
    }
    if (action === "stop" && method === "POST") {
      await icons.stop(id);
      return send(response, 200, { ok: true });
    }
    if (action === "fork" && method === "POST") {
      const { entryId } = (await body(request)) as { entryId?: number };
      const { agent, owner } = await agentOf(user);
      return send(response, 200, { id: await icons.fork(agent, owner, id, entryId) });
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
    const user = await users.identify(request).catch(() => null);
    if (!user) return socket.close(4401, "Reload the page.");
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
    out({ type: "library", items: await libraryWithIcons(user) });
    library?.start(async () => out({ type: "library", items: await libraryWithIcons(user) }));

    socket.on("message", async (raw) => {
      try {
        const message = JSON.parse(String(raw)) as { type: string; id?: number };
        const mine = ++generation;
        await stopAll();
        if (message.type !== "open" || message.id === undefined) return;
        const id = message.id;
        await assertOwns(user, id);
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
