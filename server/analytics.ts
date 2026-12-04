/**
 * Usage analytics, first-party. The browser never talks to the analytics server and loads no tracker script: page
 * views come in through anyicon's own `/api/seen`, actions are recorded where the server performs them, and both go
 * to Umami over the LAN. Ad blockers see nothing to block, and Umami sees the visitor's address and browser, so page
 * views and actions land in the same session.
 *
 * Off unless UMAMI_URL and UMAMI_WEBSITE_ID are set. It never delays or fails a request: sends are fire-and-forget,
 * bounded by a timeout, and errors are dropped.
 */
import type { IncomingMessage } from "node:http";

const TIMEOUT_MS = 2000;

export type Page = { url: string; referrer?: string; title?: string; screen?: string; language?: string };
export type Analytics = ReturnType<typeof createAnalytics>;

/** The visitor's address: Cloudflare's header first (the tunnel), then the first proxy hop, then the socket. */
export function visitorIp(request: IncomingMessage): string | undefined {
  const cf = request.headers["cf-connecting-ip"];
  if (typeof cf === "string" && cf) return cf;
  const forwarded = request.headers["x-forwarded-for"];
  const first = (Array.isArray(forwarded) ? forwarded[0] : forwarded)?.split(",")[0]?.trim();
  return first || request.socket.remoteAddress || undefined;
}

/** Each icon is its own `#/icon/<id>`; reported as one page, `/icon`, so the numbers mean something. */
export function cleanUrl(url: string): string {
  const path = url.replace(/^\/?#/, "").split("?")[0] ?? "/";
  if (/^\/icon\/\d+/.test(path)) return "/icon";
  return path.startsWith("/") ? path.slice(0, 200) : "/";
}

export function createAnalytics(options: { url?: string; website?: string; hostname?: string } = {}) {
  const endpoint = options.url ? new URL("/api/send", options.url).toString() : undefined;
  const website = options.website;
  const enabled = Boolean(endpoint && website);

  function post(request: IncomingMessage, payload: Record<string, unknown>) {
    if (!enabled) return;
    try {
      send(request, payload);
    } catch {} // analytics never breaks a request
  }

  function send(request: IncomingMessage, payload: Record<string, unknown>) {
    const userAgent = request.headers["user-agent"];
    if (!userAgent) return; // Umami drops these anyway
    const ip = visitorIp(request);
    const host = options.hostname ?? String(request.headers.host ?? "").split(":")[0];
    void fetch(endpoint!, {
      method: "POST",
      headers: { "content-type": "application/json", "user-agent": userAgent, ...(ip && { "x-forwarded-for": ip }) },
      body: JSON.stringify({ type: "event", payload: { website, hostname: host, ...payload } }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })
      .then((response) => response.body?.cancel())
      .catch(() => undefined);
  }

  return {
    enabled,
    /** A page view the browser reported. Its fields come from the browser, so each is checked; bad ones are left out. */
    page(request: IncomingMessage, page: Partial<Record<keyof Page, unknown>> | null, account?: string) {
      const text = (value: unknown, max: number) => (typeof value === "string" && value ? value.slice(0, max) : undefined);
      const referrer = text(page?.referrer, 500);
      const title = text(page?.title, 200);
      const screen = text(page?.screen, 11);
      const language = text(page?.language, 35);
      post(request, {
        url: cleanUrl(text(page?.url, 500) ?? "/"),
        ...(referrer && /^https?:\/\//.test(referrer) && { referrer }),
        ...(title && { title }),
        ...(screen && /^\d{2,5}x\d{2,5}$/.test(screen) && { screen }),
        ...(language && { language }),
        ...(account && { id: account }),
      });
    },
    /** Something a person did, recorded by the server as it happens. `account` is the hashed account id, never an email. */
    event(request: IncomingMessage, name: string, options: { page?: string; data?: Record<string, string | number | boolean>; account?: string } = {}) {
      const { page = "/", data, account } = options;
      post(request, { url: page, name, ...(data && { data }), ...(account && { id: account }) });
    },
  };
}
