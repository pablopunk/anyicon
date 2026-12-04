import type { IncomingMessage } from "node:http";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanUrl, createAnalytics, visitorIp } from "../server/analytics";

const request = (headers: Record<string, string>, remote = "10.0.0.9") =>
  ({ headers, socket: { remoteAddress: remote } }) as unknown as IncomingMessage;
const browser = { "user-agent": "Mozilla/5.0 (Macintosh) Safari/605", host: "anyicon.notflix.us", "cf-connecting-ip": "203.0.113.7" };

describe("analytics", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("folds every icon into one page and keeps paths short", () => {
    expect(cleanUrl("/icon/42")).toBe("/icon");
    expect(cleanUrl("#/icon/42")).toBe("/icon");
    expect(cleanUrl("/")).toBe("/");
    expect(cleanUrl("/?utm_source=x")).toBe("/");
    expect(cleanUrl("javascript:alert(1)")).toBe("/");
  });

  it("takes the visitor's address from Cloudflare, then the first proxy hop, then the socket", () => {
    expect(visitorIp(request({ "cf-connecting-ip": "203.0.113.7", "x-forwarded-for": "1.1.1.1" }))).toBe("203.0.113.7");
    expect(visitorIp(request({ "x-forwarded-for": "198.51.100.2, 10.0.0.1" }))).toBe("198.51.100.2");
    expect(visitorIp(request({}))).toBe("10.0.0.9");
  });

  it("sends page views and events to Umami as the visitor, with the hashed account and no email", async () => {
    const fetch = vi.fn(async () => new Response("{}"));
    vi.stubGlobal("fetch", fetch);
    const analytics = createAnalytics({ url: "http://umami.lan:3000", website: "site-1" });
    analytics.page(request(browser), { url: "/icon/7", referrer: "https://news.example/", screen: "1512x982", language: "en-US" }, "acc123");
    analytics.event(request(browser), "message sent", { page: "/icon", data: { chars: 12 }, account: "acc123" });

    expect(fetch).toHaveBeenCalledTimes(2);
    const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("http://umami.lan:3000/api/send");
    expect(init.headers).toMatchObject({ "user-agent": browser["user-agent"], "x-forwarded-for": "203.0.113.7" });
    expect(JSON.parse(String(init.body))).toEqual({
      type: "event",
      payload: { website: "site-1", hostname: "anyicon.notflix.us", url: "/icon", referrer: "https://news.example/", screen: "1512x982", language: "en-US", id: "acc123" },
    });
    const event = JSON.parse(String((fetch.mock.calls[1] as unknown as [string, RequestInit])[1].body));
    expect(event.payload).toMatchObject({ name: "message sent", url: "/icon", data: { chars: 12 }, id: "acc123" });
    expect(JSON.stringify(event)).not.toContain("@");
  });

  it("takes whatever the browser sends without throwing, and leaves out what doesn't check", () => {
    const fetch = vi.fn(async () => new Response("{}"));
    vi.stubGlobal("fetch", fetch);
    const analytics = createAnalytics({ url: "http://umami.lan:3000", website: "site-1" });
    for (const junk of [null, {}, { url: 5 }, { url: "/", screen: "huge", referrer: "javascript:x", title: { a: 1 } }])
      expect(() => analytics.page(request(browser), junk as never)).not.toThrow();
    const last = JSON.parse(String((fetch.mock.calls.at(-1) as unknown as [string, RequestInit])[1].body)).payload;
    expect(last).toEqual({ website: "site-1", hostname: "anyicon.notflix.us", url: "/" });
  });

  it("does nothing when unconfigured, for bots without a user agent, and never throws when Umami is down", async () => {
    const fetch = vi.fn(async () => {
      throw new Error("ECONNREFUSED");
    });
    vi.stubGlobal("fetch", fetch);
    createAnalytics({}).event(request(browser), "icon created");
    createAnalytics({ url: "http://umami.lan:3000", website: "site-1" }).event(request({ host: "anyicon.notflix.us" }), "icon created");
    expect(fetch).not.toHaveBeenCalled();

    expect(() => createAnalytics({ url: "http://umami.lan:3000", website: "site-1" }).event(request(browser), "icon created")).not.toThrow();
    await new Promise((resolve) => setTimeout(resolve, 0)); // the rejected send is swallowed, not unhandled
    expect(fetch).toHaveBeenCalledTimes(1);
  });
});
