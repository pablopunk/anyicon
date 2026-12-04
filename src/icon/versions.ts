import type { EntryRecord } from "@earendil-works/pi-durable";

/** A settled response is a safe fork point. Tool calls may still be waiting for results. */
export function isIconVersion(entry: EntryRecord): boolean {
  if (entry.kind !== "pi.assistant") return false;
  const message = entry.model?.[0] as { stopReason?: string } | undefined;
  return message?.stopReason === "stop" || message?.stopReason === "length";
}
