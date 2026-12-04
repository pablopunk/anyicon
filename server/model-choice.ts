/** One model, no choices: the newest Sol the account can use, thinking at medium. Picked at runtime, never by ID. */
import type { ThinkingLevel } from "@earendil-works/pi-ai";

export const THINKING: ThinkingLevel = "medium";

type Candidate = { id: string; name: string; input: readonly string[] };

const version = (model: Candidate) => (/(\d+(?:\.\d+)*)/.exec(model.name) ?? /(\d+(?:\.\d+)*)/.exec(model.id))?.[1]?.split(".").map(Number) ?? [];

function newer(a: number[], b: number[]) {
  for (let i = 0; i < Math.max(a.length, b.length); i++) if ((a[i] ?? 0) !== (b[i] ?? 0)) return (a[i] ?? 0) - (b[i] ?? 0);
  return 0;
}

/** The Sol with the highest version that reads images (the AI judges icons from rendered previews). */
export function latestSol<M extends Candidate>(models: readonly M[]): M | undefined {
  return models
    .filter((m) => /\bsol\b/i.test(m.name) && m.input.includes("image"))
    .sort((a, b) => newer(version(b), version(a)))[0];
}
