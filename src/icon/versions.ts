import type { EntryRecord } from "@earendil-works/pi-durable";
import type { Icon } from "./model";

/** A settled response is a safe fork point. Tool calls may still be waiting for results. */
export function isIconVersion(entry: EntryRecord): boolean {
  if (entry.kind !== "pi.assistant") return false;
  const message = entry.model?.[0] as { stopReason?: string } | undefined;
  return message?.stopReason === "stop" || message?.stopReason === "length";
}

/** Compare icon data independently of document key order. */
export function iconVersionKey(icon: Icon): string {
  return JSON.stringify(icon, (_key, value: unknown) =>
    value && typeof value === "object" && !Array.isArray(value)
      ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b)))
      : value,
  );
}

export type IconHistory = { ids: number[]; latestIcon: Icon | null };
