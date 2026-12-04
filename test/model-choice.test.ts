import { describe, expect, it } from "vitest";
import { latestSol } from "../server/model-choice";

const m = (id: string, name: string, input = ["text", "image"]) => ({ id, name, input });

describe("model choice", () => {
  it("takes the newest Sol that reads images", () => {
    const models = [m("a", "GPT-5.6 Sol"), m("b", "GPT-6.1 Sol"), m("c", "GPT-6 Sol"), m("d", "GPT-7 Mini"), m("e", "GPT-6.10 Sol", ["text"])];
    expect(latestSol(models)?.id).toBe("b");
  });

  it("compares versions numerically", () => {
    expect(latestSol([m("a", "GPT-6.9 Sol"), m("b", "GPT-6.10 Sol")])?.id).toBe("b");
  });

  it("finds nothing without a Sol", () => {
    expect(latestSol([m("a", "GPT-6 Mini")])).toBeUndefined();
  });
});
