import type { Credential, CredentialStore } from "@earendil-works/pi-ai";
import { createModels } from "@earendil-works/pi-ai/models";
import { afterEach, describe, expect, it, vi } from "vitest";
import { latestSol } from "../server/model-choice";
import { chatgptProvider } from "../server/users";

/** One stored sign-in, as Sign in with ChatGPT leaves it: an access token that isn't an `sk-` key. */
function store(providerId: string): CredentialStore {
  const credential: Credential = { type: "oauth", access: "chatgpt-access-token", refresh: "r", expires: Date.now() + 3_600_000 };
  return {
    read: async (id) => (id === providerId ? credential : undefined),
    list: async () => [{ providerId, type: "oauth" }],
    modify: async (id, fn) => fn(id === providerId ? credential : undefined),
    delete: async () => {},
  };
}

afterEach(() => vi.unstubAllGlobals());

describe("a ChatGPT account's requests", () => {
  it("go out as a ChatGPT sign-in: no configuration_update items, no cache retention", async () => {
    const bodies: Record<string, unknown>[] = [];
    vi.stubGlobal("fetch", async (_url: unknown, init?: RequestInit) => {
      bodies.push(JSON.parse(String(init?.body)));
      return new Response(JSON.stringify({ error: { message: "stop here" } }), { status: 400, headers: { "content-type": "application/json" } });
    });
    const id = "chatgpt-test";
    const models = createModels({ credentials: store(id), authContext: { env: async () => undefined, fileExists: async () => false } });
    models.setProvider(chatgptProvider(id));
    const model = latestSol(await models.getAvailable(id));
    expect(model?.provider).toBe(id);

    const stream = models.streamSimple(model!, { systemPrompt: "Design icons.", messages: [{ role: "user", content: "a bolt", timestamp: 0 }] }, { reasoning: "medium" });
    for await (const _ of stream) {
    }
    expect(bodies).toHaveLength(1);
    const input = bodies[0]!.input as { type?: string }[];
    expect(input.some((item) => item.type === "configuration_update")).toBe(false);
    expect(bodies[0]!.prompt_cache_retention).toBeUndefined();
  });
});
