/**
 * Exports and thumbnails share a small pool of worker threads so rasterizing artwork doesn't block live requests.
 * Concurrent requests for the same artwork share one build. Each output has its own bounded cache.
 */
import { createHash } from "node:crypto";
import { availableParallelism } from "node:os";
import { Worker } from "node:worker_threads";
import type { Icon } from "../src/icon/model";

export type Exported = { name: string; zip: Uint8Array };

type Output = { name: string; bytes: Uint8Array };
type Kind = "export" | "thumbnail";
type Job = { job: number; kind: Kind; icon: Icon; resolve: (value: Output) => void; reject: (error: Error) => void };
type Slot = { worker: Worker; current?: Job };

const SIZE = Math.max(1, Math.min(2, availableParallelism() - 1));
const slots: Slot[] = [];
const queue: Job[] = [];
const exports = new Map<string, Promise<Output>>();
const thumbnails = new Map<string, Promise<Output>>();
let jobs = 0;

function spawn(): Slot {
  // Inherits the parent's execArgv (`--import tsx`), so the TypeScript worker loads as the server does.
  const slot: Slot = { worker: new Worker(new URL("./export-worker.ts", import.meta.url)) };
  slot.worker.unref();
  slot.worker.on("message", (message: { job: number } & (Output | { error: string })) => {
    const job = slot.current;
    if (!job || job.job !== message.job) return;
    slot.current = undefined;
    if ("error" in message) job.reject(new Error(message.error));
    else job.resolve(message);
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
    slot.worker.postMessage({ job: job.job, kind: job.kind, icon: job.icon });
  }
  for (const slot of slots) if (!slot.current) slot.worker.unref();
}

function render(kind: Kind, icon: Icon, builds: Map<string, Promise<Output>>, limit: number): Promise<Output> {
  const key = createHash("sha256").update(JSON.stringify(icon)).digest("hex");
  const known = builds.get(key);
  if (known) {
    builds.delete(key);
    builds.set(key, known); // most recently used last
    return known;
  }
  const build = new Promise<Output>((resolve, reject) => {
    queue.push({ job: ++jobs, kind, icon, resolve, reject });
    next();
  });
  builds.set(key, build);
  build.catch(() => {
    if (builds.get(key) === build) builds.delete(key);
  });
  while (builds.size > limit) builds.delete(builds.keys().next().value as string);
  return build;
}

export async function exportZipAsync(icon: Icon): Promise<Exported> {
  const { name, bytes } = await render("export", icon, exports, 16);
  return { name, zip: bytes };
}

export async function thumbnailPngAsync(icon: Icon): Promise<Uint8Array> {
  return (await render("thumbnail", icon, thumbnails, 128)).bytes;
}
