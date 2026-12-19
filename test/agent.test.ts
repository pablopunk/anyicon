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
import { readSkill } from "../server/skills";
import { EXAMPLE_NAMES } from "../src/icon/examples";
import { mosaicExample } from "../src/icon/mosaic-examples";
import { STYLES } from "../src/icon/styles";
import { svgPixels } from "../server/raster";
import { orbitExample } from "../src/icon/orbit";
import { iconSvg } from "../src/icon/render";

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

  it("starts an icon in the style the person picked, or leaves the choice to the AI", async () => {
    const picked = await icons.icon(await icons.create(agent, "account:test", "emblem"));
    expect(picked.style).toBe("emblem");
    expect(picked.stylePicked).toBe(true);
    const open = await icons.icon(await icons.create(agent, "account:test"));
    expect(open.stylePicked).toBeUndefined();
    await expect(icons.create(agent, "account:test", "nope")).rejects.toThrow(/No style/);
  });

  it("refreshes the library thumbnail revision when an edit is undone", async () => {
    const id = await icons.create(agent, "account:test", "dotted");
    const target = (await harness.conversation(id as ConversationId, BACKGROUND))!;
    const original = await icons.icon(id);
    faux.setResponses([
      fauxAssistantMessage([fauxToolCall("rename", { name: "Temporary title" })], { stopReason: "toolUse" }),
      fauxAssistantMessage(fauxText("Renamed.")),
    ]);
    await icons.send(agent, id, "Rename it", "thumbnail-rename");
    await target.waitForIdle(BACKGROUND);
    const renamed = (await icons.library()).find((item) => item.id === id)!;
    expect(renamed.title).toBe("Temporary title");

    faux.setResponses([
      fauxAssistantMessage([fauxToolCall("undo", {})], { stopReason: "toolUse" }),
      fauxAssistantMessage(fauxText("Undone.")),
    ]);
    await icons.send(agent, id, "Undo the rename", "thumbnail-undo");
    await target.waitForIdle(BACKGROUND);
    const restored = (await icons.library()).find((item) => item.id === id)!;
    expect(restored.title).toBe(original.name);
    expect(restored.updatedAt).toBeGreaterThan(renamed.updatedAt);
  });

  const examples = Object.keys(STYLES).flatMap(style => EXAMPLE_NAMES.map(name => ({ style, name })));
  it.each(examples)("opens $name in $style with editable geometry and one ink", async ({ style, name }) => {
    faux.setResponses([
      fauxAssistantMessage([fauxToolCall("start_example", { name })], { stopReason: "toolUse" }),
      fauxAssistantMessage(fauxText("Ready.")),
    ]);
    const id = await icons.create(agent, "account:test", style);
    await icons.send(agent, id, "Make " + name, name + "-" + style);
    await (await harness.conversation(id as ConversationId, BACKGROUND))!.waitForIdle(BACKGROUND);
    const icon = await icons.icon(id);
    expect(icon.name.toLowerCase()).toBe(name);
    expect(icon.style).toBe(style);
    expect(icon.shapes.length).toBeGreaterThan(0);
    expect(new Set(icon.shapes.map(s => s.id)).size).toBe(icon.shapes.length);
    expect([...icon.shapes, ...icon.dots].every(part => !part.color)).toBe(true);
    const svg = iconSvg(icon, { size: 32, shape: "none" });
    expect(svg).not.toMatch(/NaN|Infinity/);
    const { data } = svgPixels(svg, 32);
    expect(data.filter((v, i) => i % 4 === 3 && v > 32).length).toBeGreaterThan(64);
  });

  it.each(["dotted", "solid-emblem", "emblem"])("can start multicolor Orbit in a fresh %s conversation", async (style) => {
    faux.setResponses([
      fauxAssistantMessage([fauxToolCall("start_example", { name: "orbit", multicolor: true })], { stopReason: "toolUse" }),
      fauxAssistantMessage([fauxToolCall("preview", { kinds: ["detail"] })], { stopReason: "toolUse" }),
      (context) => {
        const last = context.messages.at(-1) as { content: { type: string }[] };
        expect(last.content.some((c) => c.type === "image")).toBe(true);
        return fauxAssistantMessage(fauxText("Orbit."));
      },
    ]);
    const id = await icons.create(agent, "account:test", style);
    await icons.send(agent, id, "Make multicolor Orbit", "orbit-" + style);
    await (await harness.conversation(id as ConversationId, BACKGROUND))!.waitForIdle(BACKGROUND);
    expect(await icons.icon(id)).toEqual({ ...orbitExample(style), stylePicked: true });
  }, 15000);

  it("starts and customizes a Mosaic through the model tools", async () => {
    faux.setResponses([
      fauxAssistantMessage([fauxToolCall("read_skill", { name: "mosaic-icons" })], { stopReason: "toolUse" }),
      fauxAssistantMessage([fauxToolCall("start_example", { name: "boo" })], { stopReason: "toolUse" }),
      fauxAssistantMessage([fauxToolCall("set_mosaic", { cells: 36, glyphs: "glyphs" })], { stopReason: "toolUse" }),
      fauxAssistantMessage([fauxToolCall("color_shape", { id: "shade", tone: 0.35 })], { stopReason: "toolUse" }),
      fauxAssistantMessage(fauxText("Ghost.")),
    ]);
    const id = await icons.create(agent, "account:test", "mosaic");
    await icons.send(agent, id, "Make a ghost", "mosaic");
    await (await harness.conversation(id as ConversationId, BACKGROUND))!.waitForIdle(BACKGROUND);
    const icon = await icons.icon(id);
    expect(icon).toMatchObject({ style: "mosaic", stylePicked: true, name: "Boo", mosaic: { cells: 36, glyphs: "glyphs" } });
    expect(icon.shapes.find(s => s.id === "shade")?.tone).toBe(0.35);
  });

  it("can reproduce Neon Disco through the preset and the skill's tool recipe", async () => {
    const example = mosaicExample("neon-disco");
    const id = await icons.create(agent, "account:test", "mosaic");
    faux.setResponses([
      fauxAssistantMessage([fauxToolCall("start_example", { name: "neon-disco" })], { stopReason: "toolUse" }),
      fauxAssistantMessage([fauxToolCall("get_icon", {})], { stopReason: "toolUse" }),
      (context) => {
        const last = context.messages.at(-1) as { content: { type: string; text?: string }[] };
        expect(last.content.some((part) => part.text?.includes(`Mosaic gradient: ${JSON.stringify(example.mosaic!.gradient)}`))).toBe(true);
        return fauxAssistantMessage(fauxText("Neon Disco."));
      },
    ]);
    await icons.send(agent, id, "Start Neon Disco", "neon-disco-example");
    const target = (await harness.conversation(id as ConversationId, BACKGROUND))!;
    await target.waitForIdle(BACKGROUND);
    expect(await icons.icon(id)).toEqual({ ...example, stylePicked: true });

    const skill = await readSkill("mosaic-icons");
    const recipe = skill.match(/```text\n([\s\S]+?)\n```/)![1]!;
    faux.setResponses([
      ...recipe.split("\n").map((line) => {
        const [name, json] = line.split(/ (?=\{)/, 2);
        return fauxAssistantMessage([fauxToolCall(name!, JSON.parse(json!))], { stopReason: "toolUse" });
      }),
      fauxAssistantMessage(fauxText("Built Neon Disco.")),
    ]);
    const custom = await icons.create(agent, "account:test", "mosaic");
    await icons.send(agent, custom, "Build Neon Disco from scratch", "neon-disco-recipe");
    await (await harness.conversation(custom as ConversationId, BACKGROUND))!.waitForIdle(BACKGROUND);
    expect(await icons.icon(custom)).toEqual({ ...example, stylePicked: true });

    for (const surface of ["tiles", "glass"] as const) {
      faux.setResponses([
        fauxAssistantMessage([fauxToolCall("set_mosaic", { surface })], { stopReason: "toolUse" }),
        fauxAssistantMessage([fauxToolCall("get_icon", {})], { stopReason: "toolUse" }),
        (context) => {
          const last = context.messages.at(-1) as { content: { type: string; text?: string }[] };
          expect(last.content.some((part) => part.text?.includes(`surface ${surface}`))).toBe(true);
          return fauxAssistantMessage(fauxText("Changed the Mosaic surface."));
        },
      ]);
      await icons.send(agent, id, `Switch Mosaic to ${surface}`, `neon-disco-${surface}`);
      await target.waitForIdle(BACKGROUND);
      expect(await icons.icon(id)).toEqual({ ...example, stylePicked: true, mosaic: { ...example.mosaic, surface } });
    }

    faux.setResponses([
      fauxAssistantMessage([fauxToolCall("set_mosaic", { gradient: null })], { stopReason: "toolUse" }),
      fauxAssistantMessage(fauxText("Cleared the gradient.")),
    ]);
    await icons.send(agent, id, "Use a single color", "neon-disco-monochrome");
    await target.waitForIdle(BACKGROUND);
    expect((await icons.icon(id)).mosaic).toEqual({ cells: 56, glyphs: "mixed", surface: "glass" });
  });

  it("builds an original Mosaic from the skill's crescent recipe", async () => {
    faux.setResponses([
      fauxAssistantMessage([fauxToolCall("set_style", { style: "mosaic" })], { stopReason: "toolUse" }),
      fauxAssistantMessage([fauxToolCall("set_shape", { id: "moon", ellipse: {cx:14,cy:16,rx:11,ry:11}, tone: 1 })], { stopReason: "toolUse" }),
      fauxAssistantMessage([fauxToolCall("set_shape", { id: "bite", ellipse: {cx:19,cy:13,rx:9,ry:9}, tone: 0 })], { stopReason: "toolUse" }),
      fauxAssistantMessage(fauxText("Crescent.")),
    ]);
    const id = await icons.create(agent, "account:test");
    await icons.send(agent, id, "Make a crescent", "crescent");
    await (await harness.conversation(id as ConversationId, BACKGROUND))!.waitForIdle(BACKGROUND);
    const icon = await icons.icon(id);
    expect(icon.tile).toMatchObject({rim:false, glow:null, scale:0.95});
    expect(icon.shapes.map(s=>s.tone)).toEqual([1,0]);
    expect(icon.dots).toEqual([]);
  });

  it("fits a curved outline through the agent tools", async () => {
    faux.setResponses([
      fauxAssistantMessage([fauxToolCall("set_shape", { id: "disc", ellipse: { cx: 16, cy: 16, rx: 10, ry: 10 }, fill: false })], { stopReason: "toolUse" }),
      fauxAssistantMessage([fauxToolCall("fit_dots", {})], { stopReason: "toolUse" }),
      fauxAssistantMessage(fauxText("Disc.")),
    ]);
    const id = await icons.create(agent, "account:test", "dotted");
    await icons.send(agent, id, "Make a disc", "disc");
    await (await harness.conversation(id as ConversationId, BACKGROUND))!.waitForIdle(BACKGROUND);
    const { dots } = await icons.icon(id);
    expect(dots.some((d) => d.r < 1)).toBe(true);
    expect(dots.some((d) => d.r === 1)).toBe(true);
  });

  it("follows the dotted bolt recipe and sees previews", async () => {
    faux.setResponses([
      fauxAssistantMessage([fauxToolCall("read_skill", { name: "dotted-icons" })], { stopReason: "toolUse" }),
      fauxAssistantMessage([fauxToolCall("rename", { name: "Bolt" })], { stopReason: "toolUse" }),
      fauxAssistantMessage([fauxToolCall("set_grid", { box: 32, pitch: 3, dot: 2, y: 2.5, slant_angle: 57.1 })], { stopReason: "toolUse" }),
      fauxAssistantMessage([fauxToolCall("set_shape", BOLT as never)], { stopReason: "toolUse" }),
      fauxAssistantMessage([fauxToolCall("make_small", { box: 26, dot: 2.5 })], { stopReason: "toolUse" }),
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
    expect(icon.dots).toHaveLength(40);
    expect(icon.small?.dots.length).toBeGreaterThan(10);
    expect(icon.small!.dots.length).toBeLessThan(40);
    expect(icon.angles).toEqual(expect.arrayContaining([57.1]));
    const library = await harness.snapshot(LibraryDoc, BACKGROUND);
    expect(library?.items.find((item) => item.id === id)?.title).toBe("Bolt");

    // A variant forked from the newest entry starts with the same icon and continues on its own.
    const variant = await icons.fork(agent, "account:test", id);
    expect((await icons.icon(variant)).dots).toHaveLength(40);
    expect((await icons.icon(variant)).name).toBe("Bolt variant");

    // A variant forked from the first message starts with the icon as it was then: empty.
    const first = (await conversation.entries({ order: "ascending" }, 50, undefined, BACKGROUND)).items.find((e) => e.kind === "pi.user")!;
    const early = await icons.fork(agent, "account:test", id, Number(first.id));
    expect((await harness.snapshot(IconDoc, early as ConversationId, BACKGROUND))?.icon.dots).toHaveLength(0);
  });

  it("restores an earlier icon and continues from its saved conversation", async () => {
    faux.setResponses([
      fauxAssistantMessage([fauxToolCall("rename", { name: "First" })], { stopReason: "toolUse" }),
      fauxAssistantMessage(fauxText("First version.")),
      fauxAssistantMessage(fauxText("I can suggest another style.")),
      fauxAssistantMessage([fauxToolCall("rename", { name: "Second" })], { stopReason: "toolUse" }),
      fauxAssistantMessage(fauxText("Second version.")),
      (context) => {
        expect(JSON.stringify(context.messages)).not.toContain("Make a second version");
        return fauxAssistantMessage(fauxText("Continued from the first version."));
      },
    ]);
    const id = await icons.create(agent, "account:test");
    const source = (await harness.conversation(id as ConversationId, BACKGROUND))!;
    await icons.send(agent, id, "Make a first version", "version-1");
    await source.waitForIdle(BACKGROUND);
    const first = await icons.icon(id);
    const entries = (await source.entries({ order: "ascending" }, 20, undefined, BACKGROUND)).items;
    const checkpoint = entries.filter((entry) => entry.kind === "pi.assistant").at(-1)!;

    await icons.send(agent, id, "What other styles are available?", "version-discussion");
    await source.waitForIdle(BACKGROUND);
    expect(await icons.versions(id)).toEqual({ ids: [Number(checkpoint.id)], latestIcon: first });

    await icons.send(agent, id, "Make a second version", "version-2");
    await source.waitForIdle(BACKGROUND);
    const after = (await source.entries({ order: "descending" }, 20, undefined, BACKGROUND)).items;
    const secondPrompt = after.find((entry) => entry.kind === "pi.user")!;
    await source.submit({ type: "write", entry: { kind: "pi.compaction", head: secondPrompt.id } }, BACKGROUND);
    expect((await source.context(BACKGROUND)).entries.some((entry) => entry.id === checkpoint.id)).toBe(false);
    const secondCheckpoint = after.find((entry) => entry.kind === "pi.assistant")!;
    expect(await icons.versions(id)).toEqual({
      ids: [Number(secondCheckpoint.id), Number(checkpoint.id)],
      latestIcon: await icons.icon(id),
    });
    expect(await icons.versionIcon(id, Number(checkpoint.id))).toEqual(first);

    await expect(icons.restore(agent, "account:test", id, Number(entries.find((entry) => entry.kind === "pi.user")!.id)))
      .rejects.toThrow("No such icon version.");

    const restored = await icons.restore(agent, "account:test", id, Number(checkpoint.id));
    expect(await icons.icon(restored)).toEqual(first);
    expect((await icons.icon(id)).name).toBe("Second");
    const target = (await harness.conversation(restored as ConversationId, BACKGROUND))!;
    expect((await target.context(BACKGROUND)).entries.map((entry) => entry.id)).toEqual(entries.map((entry) => entry.id));
    await icons.send(agent, restored, "Continue here", "version-3");
    await target.waitForIdle(BACKGROUND);
    const continued = (await target.context(BACKGROUND)).messages.at(-1);
    expect(continued?.content).toEqual([fauxText("Continued from the first version.")]);

    expect(await icons.versionIcon(restored, Number(checkpoint.id))).toEqual(first);
    const restoredAgain = await icons.restore(agent, "account:test", restored, Number(checkpoint.id));
    expect(await icons.icon(restoredAgain)).toEqual(first);
  });

  it("paints dots their own colors and keeps them through refills", async () => {
    const TEAL = "#14b8a6";
    faux.setResponses([
      fauxAssistantMessage([fauxToolCall("set_grid", { box: 32, pitch: 3, dot: 2, y: 2.5, slant_angle: 57.1 })], { stopReason: "toolUse" }),
      fauxAssistantMessage([fauxToolCall("set_shape", BOLT as never)], { stopReason: "toolUse" }),
      fauxAssistantMessage([fauxToolCall("paint_dots", { ring: { x: 16, y: 16, from: 0, to: 5 }, color: TEAL })], { stopReason: "toolUse" }),
      fauxAssistantMessage([fauxToolCall("fill", {})], { stopReason: "toolUse" }),
      fauxAssistantMessage([fauxToolCall("make_small", { box: 26, dot: 2.5 })], { stopReason: "toolUse" }),
      fauxAssistantMessage(fauxText("Teal heart.")),
    ]);
    const id = await icons.create(agent, "account:test");
    await icons.send(agent, id, "teal middle", "r-paint");
    const conversation = (await harness.conversation(id as ConversationId, BACKGROUND))!;
    await conversation.waitForIdle(BACKGROUND);

    const icon = await icons.icon(id);
    const teal = icon.dots.filter((d) => d.color === TEAL);
    expect(teal.length).toBeGreaterThan(0);
    expect(teal.length).toBeLessThan(icon.dots.length);
    expect(teal.every((d) => Math.hypot(d.x - 16, d.y - 16) <= 6.5)).toBe(true);
    expect(icon.small!.dots.some((d) => d.color === TEAL)).toBe(true);

    const svg = iconSvg(icon, { size: 256 });
    expect(svg).toContain(TEAL);
    expect(svg).toContain(icon.colors.mark);
    expect(iconSvg(icon, { size: 16, shape: "none", color: "#000000" })).not.toContain(TEAL);
  });

  it("keeps a tapered tip through painting and the small mark", async () => {
    faux.setResponses([
      fauxAssistantMessage([fauxToolCall("set_grid", { box: 32, pitch: 3, dot: 2, y: 2.5, slant_angle: 57.1 })], { stopReason: "toolUse" }),
      fauxAssistantMessage([fauxToolCall("set_shape", BOLT as never)], { stopReason: "toolUse" }),
      // the tip: the last two rows step down to 75% and 40%
      fauxAssistantMessage([fauxToolCall("edit_dots", { rect: { left: 0, top: 26, right: 32, bottom: 27 }, r: 0.75 })], { stopReason: "toolUse" }),
      fauxAssistantMessage([fauxToolCall("edit_dots", { rect: { left: 0, top: 29, right: 32, bottom: 30 }, r: 0.4 })], { stopReason: "toolUse" }),
      fauxAssistantMessage([fauxToolCall("paint_dots", { all: true, color: "#FFD65A" })], { stopReason: "toolUse" }),
      fauxAssistantMessage([fauxToolCall("make_small", { box: 26, dot: 2.5 })], { stopReason: "toolUse" }),
      fauxAssistantMessage(fauxText("Tapered.")),
    ]);
    const id = await icons.create(agent, "account:test");
    await icons.send(agent, id, "sharp tip", "r-taper");
    const conversation = (await harness.conversation(id as ConversationId, BACKGROUND))!;
    await conversation.waitForIdle(BACKGROUND);

    const icon = await icons.icon(id);
    const tip = icon.dots.filter((d) => d.y > 29);
    const before = icon.dots.filter((d) => d.y > 26 && d.y < 27);
    expect(tip.length).toBeGreaterThan(0);
    expect(tip.every((d) => d.r === 0.4)).toBe(true);
    expect(before.every((d) => d.r === 0.75)).toBe(true);
    expect(icon.dots.filter((d) => d.y < 20).every((d) => d.r > 0.75)).toBe(true);
  });
});
