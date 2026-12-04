import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createModels } from "@earendil-works/pi-ai/models";
import { fauxAssistantMessage, fauxProvider, fauxText, fauxToolCall } from "@earendil-works/pi-ai/providers/faux";
import type { ConversationId } from "@earendil-works/pi-durable";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { IconDoc, LibraryDoc } from "../server/docs";
import { BACKGROUND, openAnyiconHarness } from "../server/harness";
import { type Agent, createIcons } from "../server/icons";

const BOLT = {
  id: "bolt",
  start: { x: 15.05, y: 1.25 },
  steps: [
    { angle: 0, toX: 27.8 },
    { angle: 228.1, toY: 12.6 },
    { angle: 0, toX: 28.4 },
    { angle: 228.1, toY: 30.75 },
    { angle: 180, toX: 10.22 },
    { angle: 77.2, toY: 18.95 },
    { angle: 180, meetAngle: 57.1 },
  ],
};

describe("the agent builds an icon with its tools", () => {
  const faux = fauxProvider({ provider: "faux", models: [{ id: "faux-1", input: ["text", "image"] }] });
  const models = createModels();
  models.setProvider(faux.provider);
  let home: string;
  let harness: Awaited<ReturnType<typeof openAnyiconHarness>>;
  let icons: ReturnType<typeof createIcons>;
  let agent: Agent;

  beforeAll(async () => {
    home = await mkdtemp(join(tmpdir(), "anyicon-test-"));
    harness = await openAnyiconHarness({ home, models });
    icons = createIcons(harness);
    agent = { model: { provider: "faux", modelId: faux.getModel().id } };
    await icons.ensureLibrary();
  });
  afterAll(async () => {
    await harness.close(BACKGROUND);
    await rm(home, { recursive: true, force: true });
  });

  it("follows the dotted bolt recipe and sees previews", async () => {
    faux.setResponses([
      fauxAssistantMessage([fauxToolCall("read_skill", { name: "dotted-icons" })], { stopReason: "toolUse" }),
      fauxAssistantMessage([fauxToolCall("rename", { name: "Bolt" })], { stopReason: "toolUse" }),
      fauxAssistantMessage([fauxToolCall("set_grid", { box: 32, pitch: 3, dot: 2.5, y: 2.5, slant_angle: 57.1 })], { stopReason: "toolUse" }),
      fauxAssistantMessage([fauxToolCall("set_shape", BOLT as never)], { stopReason: "toolUse" }),
      fauxAssistantMessage([fauxToolCall("make_small", { box: 26 })], { stopReason: "toolUse" }),
      fauxAssistantMessage([fauxToolCall("preview", { kinds: ["menubar"] })], { stopReason: "toolUse" }),
      (context) => {
        const last = context.messages.at(-1) as { role: string; content: { type: string }[] };
        expect(last.role).toBe("toolResult");
        expect(last.content.some((c) => c.type === "image")).toBe(true);
        return fauxAssistantMessage(fauxText("A dotted bolt."));
      },
    ]);
    const id = await icons.create(agent, "account:test");
    await icons.send(agent, id, "make a dotted lightning bolt", "r1");
    const conversation = (await harness.conversation(id as ConversationId, BACKGROUND))!;
    await conversation.waitForIdle(BACKGROUND);

    const entries = (await conversation.entries({ order: "ascending" }, 100, undefined, BACKGROUND)).items;
    const answer = entries.filter((e) => e.kind === "pi.assistant").at(-1)?.model?.[0] as { content: { type: string; text?: string }[] };
    expect(answer.content.find((c) => c.type === "text")?.text).toBe("A dotted bolt.");
    const icon = await icons.icon(id);
    expect(icon.small?.dots).toHaveLength(27);
    expect(icon.name).toBe("Bolt");
    expect(icon.dots).toHaveLength(39);
    expect(icon.small?.dots.length).toBeGreaterThan(10);
    expect(icon.small!.dots.length).toBeLessThan(39);
    expect(icon.angles).toEqual(expect.arrayContaining([57.1]));
    const library = await harness.snapshot(LibraryDoc, BACKGROUND);
    expect(library?.items.find((item) => item.id === id)?.title).toBe("Bolt");

    // A variant forked from the newest entry starts with the same icon and continues on its own.
    const variant = await icons.fork(agent, "account:test", id);
    expect((await icons.icon(variant)).dots).toHaveLength(39);
    expect((await icons.icon(variant)).name).toBe("Bolt variant");

    // A variant forked from the first message starts with the icon as it was then: empty.
    const first = (await conversation.entries({ order: "ascending" }, 50, undefined, BACKGROUND)).items.find((e) => e.kind === "pi.user")!;
    const early = await icons.fork(agent, "account:test", id, Number(first.id));
    expect((await harness.snapshot(IconDoc, early as ConversationId, BACKGROUND))?.icon.dots).toHaveLength(0);
  });
});
