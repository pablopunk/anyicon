/** Worker thread for exports and thumbnails. The pool hands out one job at a time. */
import { parentPort } from "node:worker_threads";
import type { Icon } from "../src/icon/model";
import { iconSvg } from "../src/icon/render";
import { exportZip } from "./export";
import { svgPng } from "./raster";

const THUMBNAIL_SIZE = 44;
parentPort?.on("message", ({ job, kind, icon }: { job: number; kind: "export" | "thumbnail"; icon: Icon }) => {
  try {
    if (kind === "thumbnail") {
      const svg = iconSvg(icon, { size: THUMBNAIL_SIZE, variant: "full" });
      const png = svgPng(svg, THUMBNAIL_SIZE * 2);
      parentPort?.postMessage({ job, name: "thumbnail.png", bytes: png }, [png.buffer as ArrayBuffer]);
      return;
    }
    const { name, zip } = exportZip(icon);
    parentPort?.postMessage({ job, name, bytes: zip }, [zip.buffer as ArrayBuffer]);
  } catch (error) {
    parentPort?.postMessage({ job, error: error instanceof Error ? error.message : String(error) });
  }
});
