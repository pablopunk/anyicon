/**
 * The only place the Pi Durable Harness opens (tau's `harness/open.ts` pattern). Pi Durable is experimental, so its
 * API stays behind this module and `conversations.ts`.
 */
import { access, chmod, mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { BACKGROUND_CONTEXT } from "@earendil-works/chord/context";
import type { Credential, CredentialInfo, CredentialStore, ThinkingLevel } from "@earendil-works/pi-ai";
import type { Models, MutableModels } from "@earendil-works/pi-ai/models";
import { builtinModels } from "@earendil-works/pi-ai/providers/all";
import { createRegistry, Harness } from "@earendil-works/pi-durable";
import { openNodeSqliteStorage } from "@earendil-works/pi-durable/storage/sqlite/node";
import { iconExtension } from "./tools";

export const BACKGROUND = BACKGROUND_CONTEXT;

export function homeDir(): string {
  return process.env.ANYICON_HOME ?? join(homedir(), ".anyicon");
}

async function readJson<T>(path: string, fallback: T): Promise<T> {
  try {
    return JSON.parse(await readFile(path, "utf8")) as T;
  } catch {
    return fallback;
  }
}

async function writeJsonAtomic(path: string, value: unknown, mode = 0o644): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
  const temp = `${path}.${process.pid}.tmp`;
  await writeFile(temp, `${JSON.stringify(value, null, 2)}\n`, { mode });
  await chmod(temp, mode);
  await rename(temp, path);
}

/** Provider keys pasted into the settings dialog, in one 0600 JSON file. Writes are serialized. */
export class FileCredentialStore implements CredentialStore {
  #queue: Promise<unknown> = Promise.resolve();
  constructor(readonly path: string) {}

  #load = () => readJson<Record<string, Credential>>(this.path, {});
  #serial<T>(work: () => Promise<T>): Promise<T> {
    const next = this.#queue.then(work, work);
    this.#queue = next.catch(() => undefined);
    return next;
  }

  async read(providerId: string) {
    return (await this.#load())[providerId];
  }
  async list(): Promise<readonly CredentialInfo[]> {
    return Object.entries(await this.#load()).map(([providerId, c]) => ({ providerId, type: c.type }));
  }
  modify(providerId: string, fn: (current: Credential | undefined) => Promise<Credential | undefined>) {
    return this.#serial(async () => {
      const file = await this.#load();
      const next = await fn(file[providerId]);
      if (next === undefined) return file[providerId];
      await writeJsonAtomic(this.path, { ...file, [providerId]: next }, 0o600);
      return next;
    });
  }
  delete(providerId: string) {
    return this.#serial(async () => {
      const file = await this.#load();
      delete file[providerId];
      await writeJsonAtomic(this.path, file, 0o600);
    });
  }
}

export type Settings = {
  model?: { provider: string; modelId: string };
  thinkingLevel?: ThinkingLevel;
};

export function settingsStore(home: string) {
  const path = join(home, "settings.json");
  return {
    read: () => readJson<Settings>(path, {}),
    write: (settings: Settings) => writeJsonAtomic(path, settings),
  };
}

export function createAppModels(credentials: CredentialStore): MutableModels {
  const fileExists = (path: string) =>
    access(path.replace(/^~(?=$|\/)/, homedir())).then(
      () => true,
      () => false,
    );
  return builtinModels({ credentials, authContext: { env: async (name) => process.env[name], fileExists } });
}

export type OpenOptions = { home: string; models: Models };

export async function openAnyiconHarness({ home, models }: OpenOptions): Promise<Harness> {
  await mkdir(home, { recursive: true });
  const storage = await openNodeSqliteStorage(join(home, "anyicon.sqlite"));
  const registry = createRegistry();
  registry.install(iconExtension);
  const harness = await Harness.open(
    storage,
    {
      models,
      registry,
      settings: { toolExecution: "sequential", retry: { maxRetries: 3 } },
      onReport: (error) => console.error("anyicon:", error),
    },
    BACKGROUND,
  );
  harness.resume();
  return harness;
}
