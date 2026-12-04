/** The live socket: the library, and the open icon's conversation view (Pi Durable watch ops) and icon document. */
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
  error: string | null;
};

let state: LiveState = { connected: false, library: null, openId: null, view: null, icon: null, error: null };
const listeners = new Set<() => void>();
const set = (change: Partial<LiveState>) => {
  state = { ...state, ...change };
  for (const listener of listeners) listener();
};

let socket: WebSocket | null = null;
let retry = 0;

function connect() {
  const url = `${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/api/live`;
  socket = new WebSocket(url);
  socket.onopen = () => {
    retry = 0;
    set({ connected: true });
    if (state.openId !== null) socket?.send(JSON.stringify({ type: "open", id: state.openId }));
  };
  socket.onclose = () => {
    set({ connected: false });
    setTimeout(connect, Math.min(5000, 250 * 2 ** retry++));
  };
  socket.onmessage = (event) => {
    const message = JSON.parse(event.data as string);
    if (message.type === "library") set({ library: message.items });
    else if (message.type === "error") set({ error: message.error });
    else if (message.id !== state.openId) return;
    else if (message.type === "view") {
      const ops = message.ops as Op[];
      const base = ops[0]?.[0] === "r" ? null : state.view;
      set({ view: applyImmutable<ConversationView | null>(base, ops) });
    } else if (message.type === "icon") set({ icon: message.icon });
  };
}

export function openIcon(id: number | null) {
  if (id === state.openId) return;
  set({ openId: id, view: null, icon: null, error: null });
  if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify(id === null ? { type: "close" } : { type: "open", id }));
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

connect();
