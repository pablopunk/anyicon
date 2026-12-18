import { EventEmitter } from "node:events";
import type { IncomingMessage } from "node:http";
import { expect, it, vi } from "vitest";
import type { WebSocket } from "ws";
import { createApi } from "../server/api";
import type { LibraryItem } from "../server/docs";
import type { User } from "../server/users";
import { blankIcon } from "../src/icon/model";

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((settle) => { resolve = settle; });
  return { promise, resolve };
}

it("opens a deep link while the library is loading and sends only visible library metadata", async () => {
  const items: LibraryItem[] = [
    { id: 1, title: "First", createdAt: 1, updatedAt: 1 },
    { id: 2, title: "Newest", createdAt: 2, updatedAt: 5, owner: "session:mine" },
    { id: 3, title: "Other session", createdAt: 3, updatedAt: 3, owner: "session:other" },
    { id: 4, title: "Deleted", createdAt: 4, updatedAt: 4, deletedAt: 6 },
  ];
  const user = deferred<User>();
  const watch = <T>(value: T) => ({ value, start: vi.fn(), stop: vi.fn(async () => {}) });
  const library = watch({ items });
  const watching = deferred<typeof library>();
  const icon = vi.fn();
  const deps = {
    webRoot: "",
    shared: { provider: "test", modelId: "test" },
    users: { identify: () => user.promise },
    icons: {
      icon,
      library: async () => items,
      watchLibrary: () => watching.promise,
      watchConversation: async () => watch({ docs: {}, entries: [] }),
      watchIcon: async () => watch({ icon: blankIcon("Newest") }),
    },
  } as unknown as Parameters<typeof createApi>[0];
  const socket = Object.assign(new EventEmitter(), { readyState: 1, OPEN: 1, send: vi.fn(), close: vi.fn() });
  const connected = createApi(deps).live(socket as unknown as WebSocket, {} as IncomingMessage);

  socket.emit("message", JSON.stringify({ type: "open", id: 2, sub: 1 }));
  user.resolve({ session: "mine", account: null });
  const sent = () => socket.send.mock.calls.map(([message]) => JSON.parse(message));
  await vi.waitFor(() => {
    expect(sent()).toContainEqual(expect.objectContaining({ type: "icon", id: 2, sub: 1 }));
  });

  watching.resolve(library);
  await connected;
  expect(sent()).toContainEqual({
    type: "library",
    items: [{ id: 2, title: "Newest", updatedAt: 5 }, { id: 1, title: "First", updatedAt: 1 }],
  });
  expect(icon).not.toHaveBeenCalled();
  socket.emit("close");
});
