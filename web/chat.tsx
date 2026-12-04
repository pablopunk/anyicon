import type { EntryRecord } from "@earendil-works/pi-durable";
import { type FormEvent, type KeyboardEvent, useEffect, useRef, useState } from "react";
import { api, type LiveState } from "./live";

type Part = { type: string; text?: string; thinking?: string; name?: string; arguments?: Record<string, unknown>; data?: string; mimeType?: string };
type Message = { role: string; content: string | Part[]; toolName?: string; isError?: boolean; stopReason?: string; errorMessage?: string };

const TOOL_LABELS: Record<string, string> = {
  get_icon: "Read the icon",
  set_style: "Style",
  set_grid: "Grid",
  set_shape: "Outline",
  remove_shape: "Removed a shape",
  fill: "Filled",
  add_dots: "Added dots",
  remove_dots: "Removed dots",
  edit_dots: "Edited dots",
  add_line: "Line",
  mirror: "Mirrored",
  center: "Centered",
  trace_artwork: "Traced artwork",
  make_small: "Small mark",
  set_colors: "Colors",
  set_finish: "Finish",
  set_tile: "Tile",
  rename: "Named",
  undo: "Undo",
  preview: "Looked at previews",
  export: "Exported",
  read_skill: "Read a skill",
};

const partsOf = (message: Message | undefined): Part[] =>
  !message ? [] : typeof message.content === "string" ? [{ type: "text", text: message.content }] : message.content;

function ToolChip({ part }: { part: Part }) {
  const args = part.arguments ?? {};
  const detail =
    part.name === "rename" ? String(args.name ?? "") : part.name === "read_skill" ? String(args.name ?? "") : part.name === "set_finish" ? String(args.finish ?? "") : "";
  return (
    <span className="chip" title={JSON.stringify(args, null, 1)}>
      {TOOL_LABELS[part.name ?? ""] ?? part.name}
      {detail && <em> {detail}</em>}
    </span>
  );
}

const failed = (message: Message | undefined) => message?.stopReason === "error" && !!message.errorMessage;
const toolsOnly = (entry: EntryRecord) =>
  entry.kind === "pi.assistant" &&
  !failed(entry.model?.[0] as Message) &&
  !partsOf(entry.model?.[0] as Message).some((p) => p.type === "text" && p.text?.trim());
const silent = (entry: EntryRecord) =>
  entry.kind === "pi.tool-result" && !(entry.model?.[0] as Message | undefined)?.isError && !partsOf(entry.model?.[0] as Message).some((p) => p.type === "image");

/** Runs of tool calls (and their quiet results) collapse into one line of chips. */
function groups(entries: readonly EntryRecord[]): (EntryRecord | EntryRecord[])[] {
  const out: (EntryRecord | EntryRecord[])[] = [];
  for (const entry of entries) {
    const last = out[out.length - 1];
    if (silent(entry)) continue;
    if (toolsOnly(entry)) {
      if (Array.isArray(last)) last.push(entry);
      else out.push([entry]);
    } else out.push(entry);
  }
  return out;
}

/** Provider errors arrive as "<provider> API error (400): {json}"; show the JSON's message when there is one. */
function readableError(text: string): string {
  const json = text.slice(text.indexOf("{"));
  try {
    return (JSON.parse(json) as { message?: string }).message ?? text;
  } catch {
    return text;
  }
}

function Entry({ entry, onBranch, last }: { entry: EntryRecord; onBranch: (entryId: number) => void; last: boolean }) {
  const message = entry.model?.[0] as Message | undefined;
  if (entry.kind === "pi.user") {
    const text = partsOf(message).map((p) => p.text ?? "").join("\n");
    return <div className="msg user">{text}</div>;
  }
  if (entry.kind === "pi.assistant") {
    const parts = partsOf(message);
    const text = parts.filter((p) => p.type === "text").map((p) => p.text).join("\n").trim();
    const tools = parts.filter((p) => p.type === "toolCall");
    return (
      <>
        {tools.length > 0 && (
          <div className="tools">
            {tools.map((p, i) => (
              <ToolChip key={i} part={p} />
            ))}
          </div>
        )}
        {text && (
          <div className="msg assistant">
            {text}
            {!last && (
              <button type="button" className="btn ghost small branch" onClick={() => onBranch(Number(entry.id))} title="Start a variant of the icon from this point">
                Variant from here
              </button>
            )}
          </div>
        )}
        {failed(message) && <div className="tool-error">The model couldn't answer: {readableError(message!.errorMessage!)}</div>}
      </>
    );
  }
  if (entry.kind === "pi.tool-result") {
    const parts = partsOf(message);
    const images = parts.filter((p) => p.type === "image");
    if (message?.isError) return <div className="tool-error">{message.toolName}: {parts.map((p) => p.text).join(" ")}</div>;
    if (images.length === 0) return null;
    return (
      <div className="shots">
        {images.map((p, i) => (
          <a key={i} href={`data:${p.mimeType};base64,${p.data}`} target="_blank" rel="noreferrer">
            <img alt="What the AI looked at" src={`data:${p.mimeType};base64,${p.data}`} />
          </a>
        ))}
      </div>
    );
  }
  return null;
}

type ChatProps = {
  id: number;
  title: string;
  live: LiveState;
  onBranch: (entryId: number) => void;
  onVariant: () => void;
  onDelete: () => void;
};

export function Chat({ id, title, live, onBranch, onVariant, onDelete }: ChatProps) {
  const [draft, setDraft] = useState("");
  const [pending, setPending] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const view = live.view;
  const liveDoc = view?.docs["pi.live"] as
    | { run?: unknown; generation?: { message?: Message; retry?: { error: string } }; tools?: { name: string; status: string }[] }
    | undefined;
  const busy = Boolean(liveDoc?.run);
  const entries = (view?.entries ?? []).filter((e) => ["pi.user", "pi.assistant", "pi.tool-result"].includes(e.kind));
  const users = entries.filter((e) => e.kind === "pi.user").length;
  const lastAssistant = [...entries].reverse().find((e) => e.kind === "pi.assistant");

  useEffect(() => setPending([]), [users, id]);
  useEffect(() => {
    scroller.current?.scrollTo({ top: scroller.current.scrollHeight });
  }, [entries.length, liveDoc?.generation?.message, pending.length]);

  async function submit(event?: FormEvent) {
    event?.preventDefault();
    const text = draft.trim();
    if (!text) return;
    setDraft("");
    setError(null);
    setPending((list) => [...list, text]);
    try {
      await api(`/api/icons/${id}/messages`, "POST", { text, requestId: crypto.randomUUID() });
    } catch (e) {
      setError((e as Error).message);
      setPending((list) => list.filter((item) => item !== text));
      setDraft(text);
    }
  }

  const onKey = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      void submit();
    }
  };

  const streaming = partsOf(liveDoc?.generation?.message);
  const streamingText = streaming.filter((p) => p.type === "text").map((p) => p.text).join("");
  const running = liveDoc?.tools?.filter((t) => t.status !== "done") ?? [];

  return (
    <main className="pane chat">
      <header className="pane-header">
        <h2>{title}</h2>
        <div className="header-actions">
          <button type="button" className="btn ghost" onClick={onVariant} title="Fork this chat into a variant of the icon">
            Variant
          </button>
          <button type="button" className="btn ghost" onClick={onDelete} title="Delete this icon">
            Delete
          </button>
        </div>
      </header>
      <div className="log" ref={scroller}>
        <div className="thread">
        {entries.length === 0 && pending.length === 0 && (
          <div className="hint">
            <p>What should the icon be?</p>
            <p className="muted">e.g. “a dotted lightning bolt for a menu bar app, warm amber on espresso”</p>
          </div>
        )}
        {groups(entries).map((group) =>
          Array.isArray(group) ? (
            <div className="tools" key={group[0]!.id}>
              {group.flatMap((entry) => partsOf(entry.model?.[0] as Message).filter((p) => p.type === "toolCall")).map((p, i) => (
                <ToolChip key={i} part={p} />
              ))}
            </div>
          ) : (
            <Entry key={group.id} entry={group} onBranch={onBranch} last={group === lastAssistant && !busy} />
          ),
        )}
        {pending.map((text, i) => (
          <div key={i} className="msg user pending">
            {text}
          </div>
        ))}
        {busy && (
          <div className="msg assistant streaming">
            {streamingText || (running.length ? `${TOOL_LABELS[running[0]!.name] ?? running[0]!.name}…` : "Thinking…")}
            {liveDoc?.generation?.retry && <div className="muted">Retrying: {liveDoc.generation.retry.error}</div>}
          </div>
        )}
        {(error ?? live.error) && <div className="tool-error">{error ?? live.error}</div>}
        </div>
      </div>
      <form className="composer" onSubmit={submit}>
        <div className="input-box">
        <textarea
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={onKey}
          placeholder={busy ? "Steer or add to the request…" : "Describe the icon or what to change…"}
          rows={2}
          autoFocus
        />
        {busy ? (
          <button type="button" className="btn" onClick={() => void api(`/api/icons/${id}/stop`, "POST")}>
            Stop
          </button>
        ) : (
          <button type="submit" className="btn primary" disabled={!draft.trim()}>
            Send
          </button>
        )}
        </div>
      </form>
    </main>
  );
}
