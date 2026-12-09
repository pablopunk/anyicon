/**
 * Exports run in a small pool of worker threads, so rasterizing ~150 files never blocks the server: other requests,
 * live streams and previews keep flowing. The same icon exported twice (a double click, the agent's export then the
 * button) shares one build, and finished zips are kept by content, so a repeat download is instant.
 */
import { createHash } from "node:crypto";
import { availableParallelism } from "node:os";
import { Worker } from "node:worker_threads";
import type { Icon } from "../src/icon/model";

export type Exported = { name: string; zip: Uint8Array };

type Job = { job: number; icon: Icon; resolve: (value: Exported) => void; reject: (error: Error) => void };
type Slot = { worker: Worker; current?: Job };

const SIZE = Math.max(1, Math.min(2, availableParallelism() - 1));
const CACHED = 16;
const slots: Slot[] = [];
const queue: Job[] = [];
const builds = new Map<string, Promise<Exported>>();
let jobs = 0;

function spawn(): Slot {
  // Inherits the parent's execArgv (`--import tsx`), so the TypeScript worker loads as the server does.
  const slot: Slot = { worker: new Worker(new URL("./export-worker.ts", import.meta.url)) };
  slot.worker.unref();
  slot.worker.on("message", (message: { job: number; name?: string; zip?: Uint8Array; error?: string }) => {
    const job = slot.current;
    if (!job || job.job !== message.job) return;
    slot.current = undefined;
    if (message.error !== undefined) job.reject(new Error(message.error));
    else job.resolve({ name: message.name as string, zip: message.zip as Uint8Array });
    next();
  });
  // A crashed worker fails its job and is replaced.
  const fail = (error: Error) => {
    slots.splice(slots.indexOf(slot), 1);
    slot.current?.reject(error);
    slot.current = undefined;
    next();
  };
  slot.worker.on("error", fail);
  slot.worker.on("exit", (code) => {
    if (slots.includes(slot)) fail(new Error(`Export worker exited (${code}).`));
  });
  slots.push(slot);
  return slot;
}

function next() {
  while (queue.length) {
    const slot = slots.find((s) => !s.current) ?? (slots.length < SIZE ? spawn() : undefined);
    if (!slot) return;
    const job = queue.shift() as Job;
    slot.current = job;
    slot.worker.ref();
    slot.worker.postMessage({ job: job.job, icon: job.icon });
  }
  for (const slot of slots) if (!slot.current) slot.worker.unref();
}

function run(icon: Icon): Promise<Exported> {
  return new Promise((resolve, reject) => {
    queue.push({ job: ++jobs, icon, resolve, reject });
    next();
  });
}

/** The export zip for this icon, built off the main thread. */
export function exportZipAsync(icon: Icon): Promise<Exported> {
  const key = createHash("sha256").update(JSON.stringify(icon)).digest("hex");
  const known = builds.get(key);
  if (known) {
    builds.delete(key);
    builds.set(key, known); // most recently used last
    return known;
  }
  const build = run(icon);
  builds.set(key, build);
  build.catch(() => builds.delete(key));
  while (builds.size > CACHED) builds.delete(builds.keys().next().value as string);
  return build;
}
