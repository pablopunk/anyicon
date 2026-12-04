/**
 * The live socket: the library, and the open icon's conversation view (Pi Durable watch ops) and icon document.
 *
 * Switching is instant through stale-while-revalidate: a conversation seen before (or prefetched on hover) shows from
 * memory at once, and the server's snapshot replaces it moments later. The cache is only ever displayed, never built
 * on: ops apply only on top of the snapshot ("r") of the current subscription, so a stale or stray message can't
 * corrupt what's shown.
 */
import { applyImmutable, type Op } from "@earendil-works/chord/delta";
import type { ConversationView } from "@earendil-works/pi-durable";
import { useSyncExternalStore } from "react";
import type { Icon } from "../src/icon/model";

export type LibraryEntry = { id: number; title: string; updatedAt: number; forkOf?: number; icon: Icon | null };

export type LiveState = {
  connected: boolean;
  library: LibraryEntry[] | null;
  openId: number | null;
  view: ConversationView | null;
  icon: Icon | null;
  /** The view is the server's, kept current by ops; false while a cached one is showing. */
  synced: boolean;
  error: string | null;
};

let state: LiveState = { connected: false, library: null, openId: null, view: null, icon: null, synced: false, error: null };
const listeners = new Set<() => void>();
const set = (change: Partial<LiveState>) => {
  state = { ...state, ...change };
  for (const listener of listeners) listener();
};

// ---- Cache: the last known view and icon per conversation, least recently used first out. ----

type Snapshot = { view: ConversationView | null; icon: Icon | null; at: number };
const CACHE_LIMIT = 24;
/** A prefetch skips entries younger than this; older ones are refreshed on hover. */
const FRESH_MS = 15_000;
const cache = new Map<number, Snapshot>();

function remember(id: number, entry: Snapshot) {
  cache.delete(id);
  cache.set(id, entry);
  while (cache.size > CACHE_LIMIT) cache.delete(cache.keys().next().value!);
}

/** A cached view as it may be shown: without the live run, which may have ended since, so no stale "Thinking…". */
function settled(view: ConversationView | null): ConversationView | null {
  if (!view || !("pi.live" in view.docs)) return view;
  const { "pi.live": _, ...docs } = view.docs;
  return { ...view, docs };
}

const libraryIcon = (id: number) => state.library?.find((item) => item.id === id)?.icon ?? null;

// ---- Socket ----

let socket: WebSocket | null = null;
let retry = 0;
/** This tab's number for each open; the server echoes it, and anything with another number is dropped. */
let sub = 0;

function subscribe() {
  sub++;
  if (socket?.readyState !== WebSocket.OPEN) return;
  socket.send(JSON.stringify(state.openId === null ? { type: "close", sub } : { type: "open", id: state.openId, sub }));
}

function connect() {
  const url = `${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/api/live`;
  socket = new WebSocket(url);
  socket.onopen = () => {
    retry = 0;
    set({ connected: true, synced: false }); // what's showing stays, as a cache, until the new snapshot
    subscribe();
  };
  socket.onclose = () => {
    set({ connected: false });
    setTimeout(connect, Math.min(5000, 250 * 2 ** retry++));
  };
  socket.onmessage = (event) => {
    const message = JSON.parse(event.data as string);
    if (message.type === "library") {
      set({ library: message.items });
      const ids = new Set((message.items as LibraryEntry[]).map((item) => item.id));
      for (const id of cache.keys()) if (!ids.has(id)) cache.delete(id);
      return;
    }
    if (message.sub !== sub) return; // from an earlier open, or a watch that was already stopping
    if (message.type === "error") return set({ error: message.error });
    const id = state.openId;
    if (message.id !== id || id === null) return;
    if (message.type === "view") {
      const ops = message.ops as Op[];
      const reset = ops[0]?.[0] === "r";
      if (!reset && !state.synced) return; // never apply ops to a cached view
      set({ view: applyImmutable<ConversationView | null>(reset ? null : state.view, ops), synced: true });
    } else if (message.type === "icon") set({ icon: message.icon });
    else return;
    const before = cache.get(id);
    remember(id, { view: state.synced ? state.view : (before?.view ?? null), icon: state.icon, at: Date.now() });
  };
}

export function openIcon(id: number | null) {
  if (id === state.openId) return;
  const cached = id === null ? undefined : cache.get(id);
  if (id !== null && cached) remember(id, cached); // most recently used
  set({
    openId: id,
    view: settled(cached?.view ?? null),
    icon: cached?.icon ?? (id === null ? null : libraryIcon(id)),
    synced: false,
    error: null,
  });
  subscribe();
}

const inflight = new Set<number>();

/** Warms the cache for a conversation about to be opened (hover, focus, press), the way links prefetch. */
export function prefetch(id: number) {
  const cached = cache.get(id);
  if (inflight.has(id) || (cached && Date.now() - cached.at < FRESH_MS)) return;
  if (id === state.openId && state.synced) return;
  inflight.add(id);
  const started = Date.now();
  api<{ view: ConversationView; icon: Icon | null }>(`/api/icons/${id}/snapshot`)
    .then(({ view, icon }) => {
      // Live data that arrived meanwhile is newer than this snapshot: keep it.
      if ((cache.get(id)?.at ?? 0) < started) remember(id, { view, icon, at: started });
      // Opened before it arrived and the socket hasn't answered yet: show it now.
      if (state.openId === id && !state.synced && state.view === null) set({ view: settled(view), icon: state.icon ?? icon });
    })
    .catch(() => undefined) // only a head start; the socket is the source of truth
    .finally(() => inflight.delete(id));
}

export function useLive(): LiveState {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => state,
  );
}

export async function api<T = unknown>(path: string, method = "GET", body?: unknown): Promise<T> {
  const response = await fetch(path, {
    method,
    headers: body === undefined ? {} : { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const value = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error((value as { error?: string }).error ?? response.statusText);
  return value as T;
}

let referrer = document.referrer; // where the visitor came from: only on the first page view
/**
 * A page view, through anyicon's own API: the server passes it on to the analytics server, so there is no tracker for
 * an ad blocker to block. Fire-and-forget.
 */
export function reportPage(url: string) {
  const page = { url, referrer, title: document.title, screen: `${screen.width}x${screen.height}`, language: navigator.language };
  referrer = "";
  void fetch("/api/seen", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(page), keepalive: true }).catch(() => undefined);
}

connect();
