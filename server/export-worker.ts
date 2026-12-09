/** Worker thread: builds an export zip off the main event loop. One job at a time; the pool hands them out. */
import { parentPort } from "node:worker_threads";
import type { Icon } from "../src/icon/model";
import { exportZip } from "./export";

parentPort?.on("message", ({ job, icon }: { job: number; icon: Icon }) => {
  try {
    const { name, zip } = exportZip(icon);
    parentPort?.postMessage({ job, name, zip }, [zip.buffer as ArrayBuffer]);
  } catch (error) {
    parentPort?.postMessage({ job, error: error instanceof Error ? error.message : String(error) });
  }
});
