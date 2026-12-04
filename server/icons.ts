/** Conversations as icons: create, fork into variants, send, stop, delete. The only module besides `harness.ts` that talks to Pi Durable. */
import type { Conversation, ConversationId, Harness } from "@earendil-works/pi-durable";
import { blankIcon } from "../src/icon/model";
import { IconDoc, LibraryDoc, type LibraryItem, plain } from "./docs";
import { BACKGROUND, type Settings } from "./harness";

export class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

export function createIcons(harness: Harness, settings: () => Promise<Settings>) {
  async function conversation(id: number): Promise<Conversation> {
    const found = await harness.conversation(id as ConversationId, BACKGROUND);
    if (!found) throw new HttpError(404, "No such icon.");
    return found;
  }

  async function agentChoice() {
    const { model, thinkingLevel } = await settings();
    if (!model) throw new HttpError(409, "Choose a model in settings first.");
    return { model, ...(thinkingLevel && { thinkingLevel }) };
  }

  async function library(): Promise<LibraryItem[]> {
    return harness.commit(async (tx) => plain((await tx.doc(LibraryDoc)).items), BACKGROUND);
  }

  return {
    library,

    async create(): Promise<number> {
      const agent = await agentChoice();
      const created = await harness.createConversation(
        {
          ownership: { kind: "ownerless" },
          agent,
          init: async (tx, id) => {
            const doc = await tx.doc(IconDoc, id);
            doc.icon = blankIcon();
            const now = Date.now();
            (await tx.doc(LibraryDoc)).items.push({ id: Number(id), title: doc.icon.name, createdAt: now, updatedAt: now });
          },
        },
        BACKGROUND,
      );
      return Number(created.id);
    },

    /** A variant: a fork at `entryId` (default: the newest entry), starting with the icon as it was there. */
    async fork(id: number, entryId?: number): Promise<number> {
      const parent = await conversation(id);
      const at =
        entryId ?? (await parent.entries({ order: "descending" }, 1, undefined, BACKGROUND)).items[0]?.id ?? undefined;
      const init = async (tx: Parameters<NonNullable<Parameters<Harness["createConversation"]>[0]["init"]>>[0], forkId: ConversationId) => {
        const doc = await tx.doc(IconDoc, forkId);
        if (at === undefined) doc.icon = plain((await tx.doc(IconDoc, parent.id)).icon);
        doc.icon.name = `${doc.icon.name.replace(/ variant( \d+)?$/, "")} variant`;
        doc.past = [];
        const now = Date.now();
        (await tx.doc(LibraryDoc)).items.push({ id: Number(forkId), title: doc.icon.name, createdAt: now, updatedAt: now, forkOf: id });
      };
      const options = { ownership: { kind: "ownerless" as const }, init };
      const created =
        at === undefined
          ? await harness.createConversation({ ...options, agent: await agentChoice() }, BACKGROUND)
          : await parent.fork(at as never, options, BACKGROUND);
      return Number(created.id);
    },

    async send(id: number, text: string, requestId: string): Promise<void> {
      const target = await conversation(id);
      const wanted = await agentChoice();
      const current = await target.agent(BACKGROUND);
      if (current.model?.provider !== wanted.model.provider || current.model?.modelId !== wanted.model.modelId)
        await target.configure(wanted, BACKGROUND);
      await target.submit({ type: "input", content: text, requestId }, BACKGROUND);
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

    async icon(id: number) {
      const state = await harness.snapshot(IconDoc, id as ConversationId, BACKGROUND);
      if (!state) throw new HttpError(404, "No such icon.");
      return plain(state.icon);
    },

    async ensureLibrary(): Promise<void> {
      await harness.commit(async (tx) => void (await tx.doc(LibraryDoc)), BACKGROUND);
    },

    watchConversation: async (id: number) => (await conversation(id)).watch(BACKGROUND),
    watchIcon: (id: number) => harness.watchDoc(IconDoc, id as ConversationId, BACKGROUND),
    watchLibrary: () => harness.watchDoc(LibraryDoc, BACKGROUND),
  };
}

export type Icons = ReturnType<typeof createIcons>;
