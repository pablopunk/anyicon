/** App state kept in Pi Durable documents, committed with the transcript. */
import { defineDoc } from "@earendil-works/pi-durable";
import { blankIcon, type Icon } from "../src/icon/model";

/**
 * The icon of a conversation. Rewindable and `fork: "asOf"`: a variant forked from an older message starts with the
 * icon as it was there. `past` is a short undo stack.
 */
export type IconState = { icon: Icon; past: Icon[] };

export const IconDoc = defineDoc<IconState>({
  kind: "anyicon.icon",
  version: 1,
  scope: "conversation",
  history: "rewindable",
  fork: "asOf",
  initial: () => ({ icon: blankIcon(), past: [] }),
});

export type LibraryItem = {
  id: number;
  title: string;
  createdAt: number;
  updatedAt: number;
  forkOf?: number;
  deletedAt?: number;
  /** The account (or, with the shared dev model, the browser session) the icon belongs to. */
  owner?: string;
};

/** The icon library: every conversation, newest first in the UI. */
export const LibraryDoc = defineDoc<{ items: LibraryItem[] }>({
  kind: "anyicon.library",
  version: 1,
  scope: "session",
  initial: () => ({ items: [] }),
});

/** Plain JSON (no proxies, no undefined), safe to store in a document. */
export const plain = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;
