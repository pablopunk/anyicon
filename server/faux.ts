/**
 * Dev mode without a model provider (`ANYICON_FAUX=1`): a scripted model that builds a dotted bolt with the real
 * tools, so the whole app can be tried and tested for free. Never used unless the variable is set.
 */
import type { MutableModels } from "@earendil-works/pi-ai/models";
import { fauxAssistantMessage, fauxProvider, fauxText, fauxToolCall } from "@earendil-works/pi-ai/providers/faux";

const script = [
  fauxToolCall("read_skill", { name: "dotted-icons" }),
  fauxToolCall("rename", { name: "Dotted bolt" }),
  fauxToolCall("set_grid", { box: 32, pitch: 3, dot: 2.5, y: 2.5, slant_angle: 57.1 }),
  fauxToolCall("set_shape", {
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
  }),
  fauxToolCall("make_small", { box: 26 }),
  fauxToolCall("preview", { kinds: ["menubar", "tile"] }),
];

export function installFaux(models: MutableModels) {
  const faux = fauxProvider({ provider: "faux", models: [{ id: "scripted", name: "Scripted (dev)", input: ["text", "image"] }], tokensPerSecond: 400 });
  models.setProvider(faux.provider);
  const respond = () => {
    faux.setResponses([
      ...script.map((call) => fauxAssistantMessage([call], { stopReason: "toolUse" })),
      () => {
        respond();
        return fauxAssistantMessage(fauxText("Built a dotted bolt: 38 dots on a 57° slanted grid, plus a 25-dot small mark for 16 px. It reads on both menu bars."));
      },
    ]);
  };
  respond();
  return { provider: "faux", modelId: "scripted" };
}
