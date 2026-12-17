/** Conversations as icons: create, fork into variants, send, stop, delete. The only module besides `harness.ts` that talks to Pi Durable. */
import type { ImageContent } from "@earendil-works/pi-ai";
import type { Conversation, ConversationId, Cursor, EntryId, Harness } from "@earendil-works/pi-durable";
import { blankIcon } from "../src/icon/model";
import { STYLES } from "../src/icon/styles/index";
import { iconVersionKey, isIconVersion, type IconHistory } from "../src/icon/versions";
import { IconDoc, LibraryDoc, type LibraryItem, plain } from "./docs";
import { BACKGROUND, type ModelChoice } from "./harness";

export type Agent = { model: NonNullable<ModelChoice["model"]>; thinkingLevel?: ModelChoice["thinkingLevel"] };

export class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

export function createIcons(harness: Harness) {
  async function conversation(id: number): Promise<Conversation> {
    const found = await harness.conversation(id as ConversationId, BACKGROUND);
    if (!found) throw new HttpError(404, "No such icon.");
    return found;
  }

  async function library(): Promise<LibraryItem[]> {
    return harness.commit(async (tx) => plain((await tx.doc(LibraryDoc)).items), BACKGROUND);
  }

  async function requireVersion(target: Conversation, at: EntryId) {
    const { items } = await target.entries({ minEntryId: at, maxEntryId: at }, 1, undefined, BACKGROUND);
    if (!items[0] || !isIconVersion(items[0])) throw new HttpError(404, "No such icon version.");
  }

  async function fork(agent: Agent, owner: string, id: number, entryId?: number, restore = false): Promise<number> {
    const parent = await conversation(id);
    if (restore) await requireVersion(parent, entryId as EntryId);
    const at =
      entryId ?? (await parent.entries({ order: "descending" }, 1, undefined, BACKGROUND)).items[0]?.id ?? undefined;
    const init = async (tx: Parameters<NonNullable<Parameters<Harness["createConversation"]>[0]["init"]>>[0], forkId: ConversationId) => {
      const doc = await tx.doc(IconDoc, forkId);
      if (at === undefined) doc.icon = plain((await tx.doc(IconDoc, parent.id)).icon);
      if (!restore) {
        doc.icon.name = `${doc.icon.name.replace(/ variant( \d+)?$/, "")} variant`;
        doc.past = [];
      }
      const now = Date.now();
      (await tx.doc(LibraryDoc)).items.push({ id: Number(forkId), title: doc.icon.name, createdAt: now, updatedAt: now, forkOf: id, owner });
    };
    const options = { ownership: { kind: "ownerless" as const }, init };
    const created =
      at === undefined
        ? await harness.createConversation({ ...options, agent }, BACKGROUND)
        : await parent.fork(at as EntryId, options, BACKGROUND);
    return Number(created.id);
  }

  return {
    library,

    /** A new icon; `style`, when given, is the person's pick and the AI keeps it. */
    async create(agent: Agent, owner: string, style?: string): Promise<number> {
      if (style !== undefined && !STYLES[style]) throw new HttpError(400, `No style "${style}".`);
      const created = await harness.createConversation(
        {
          ownership: { kind: "ownerless" },
          agent,
          init: async (tx, id) => {
            const doc = await tx.doc(IconDoc, id);
            doc.icon = style ? { ...blankIcon(undefined, style), stylePicked: true } : blankIcon();
            const now = Date.now();
            (await tx.doc(LibraryDoc)).items.push({ id: Number(id), title: doc.icon.name, createdAt: now, updatedAt: now, owner });
          },
        },
        BACKGROUND,
      );
      return Number(created.id);
    },

    /** A variant starts with the icon as it was at the chosen entry. */
    fork,

    /** Keep the first checkpoint for each consecutive icon state, including compacted history. */
    async versions(id: number): Promise<IconHistory> {
      const target = await conversation(id);
      const ids: number[] = [];
      let latestIcon: IconHistory["latestIcon"] = null;
      let previousKey = iconVersionKey(blankIcon());
      let cursor: Cursor | undefined;
      do {
        const page = await target.entries({ order: "ascending" }, 100, cursor, BACKGROUND);
        for (const entry of page.items) {
          if (!isIconVersion(entry)) continue;
          const state = await harness.snapshotAsOf(IconDoc, target.id, entry.id, BACKGROUND);
          if (!state) continue;
          const key = iconVersionKey(state.icon);
          if (key === previousKey) continue;
          ids.push(Number(entry.id));
          latestIcon = plain(state.icon);
          previousKey = key;
        }
        cursor = page.next;
      } while (cursor);
      return { ids: ids.reverse(), latestIcon };
    },

    async versionIcon(id: number, entryId: number) {
      const target = await conversation(id);
      const at = entryId as EntryId;
      await requireVersion(target, at);
      const state = await harness.snapshotAsOf(IconDoc, target.id, at, BACKGROUND);
      if (!state) throw new HttpError(404, "No such icon version.");
      return plain(state.icon);
    },

    /** Resume an earlier version while keeping the source conversation in the library. */
    restore(agent: Agent, owner: string, id: number, entryId: number) {
      return fork(agent, owner, id, entryId, true);
    },

    /** Runs on the sender's model and sign-in: whoever writes next pays for the turn. */
    async send(wanted: Agent, id: number, text: string, requestId: string, images: ImageContent[] = []): Promise<void> {
      const target = await conversation(id);
      const current = await target.agent(BACKGROUND);
      if (
        current.model?.provider !== wanted.model.provider ||
        current.model?.modelId !== wanted.model.modelId ||
        current.thinkingLevel !== wanted.thinkingLevel
      )
        await target.configure(wanted, BACKGROUND);
      const content = images.length ? [...(text ? [{ type: "text" as const, text }] : []), ...images] : text;
      await target.submit({ type: "input", content, requestId }, BACKGROUND);
    },

    async stop(id: number): Promise<void> {
      await (await conversation(id)).abort(BACKGROUND);
    },

    async remove(id: number): Promise<void> {
      await (await conversation(id)).abort(BACKGROUND);
      await harness.commit(async (tx) => {
        const item = (await tx.doc(LibraryDoc)).items.find((entry) => entry.id === id);
        if (item) item.deletedAt = Date.now();
      }, BACKGROUND);
    },

    /** Hands every icon of one owner to another. */
    async transfer(from: string, to: string): Promise<void> {
      await harness.commit(async (tx) => {
        for (const item of (await tx.doc(LibraryDoc)).items) if (item.owner === from) item.owner = to;
      }, BACKGROUND);
    },

    async icon(id: number) {
      const state = await harness.snapshot(IconDoc, id as ConversationId, BACKGROUND);
      if (!state) throw new HttpError(404, "No such icon.");
      return plain(state.icon);
    },

    async ensureLibrary(): Promise<void> {
      await harness.commit(async (tx) => void (await tx.doc(LibraryDoc)), BACKGROUND);
    },

    /** The conversation view and icon as they are now, for the browser to show while the live socket catches up. */
    async snapshot(id: number) {
      const view = await (await conversation(id)).watch(BACKGROUND);
      const value = view.value;
      await view.stop();
      const state = await harness.snapshot(IconDoc, id as ConversationId, BACKGROUND);
      return { view: plain(value), icon: state ? plain(state.icon) : null };
    },

    watchConversation: async (id: number) => (await conversation(id)).watch(BACKGROUND),
    watchIcon: (id: number) => harness.watchDoc(IconDoc, id as ConversationId, BACKGROUND),
    watchLibrary: () => harness.watchDoc(LibraryDoc, BACKGROUND),
  };
}

export type Icons = ReturnType<typeof createIcons>;
