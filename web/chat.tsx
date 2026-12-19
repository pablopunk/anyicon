import type { EntryRecord } from "@earendil-works/pi-durable";
import { ArrowUpIcon, ChevronRightIcon, GitBranchIcon, ImagePlusIcon, SparklesIcon, SquareIcon, TriangleAlertIcon, XIcon } from "lucide-react";
import {
  type ClipboardEvent,
  type Dispatch,
  type DragEvent,
  type FormEvent,
  type KeyboardEvent,
  type ReactNode,
  type SetStateAction,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { Bubble, BubbleContent } from "@/components/ui/bubble";
import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Kbd } from "@/components/ui/kbd";
import { Message, MessageContent } from "@/components/ui/message";
import {
  MessageScroller,
  MessageScrollerButton,
  MessageScrollerContent,
  MessageScrollerItem,
  MessageScrollerProvider,
  MessageScrollerViewport,
  useMessageScroller,
} from "@/components/ui/message-scroller";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { type Attachment, dataUrl, imageFiles, MAX_IMAGES, readImage } from "./images";
import { api, type LiveState } from "./live";
import { Markdown } from "./markdown";

type Part = { type: string; text?: string; thinking?: string; name?: string; arguments?: Record<string, unknown>; data?: string; mimeType?: string };
type Message = { role: string; content: string | Part[]; toolName?: string; isError?: boolean; stopReason?: string; errorMessage?: string };

const TOOL_LABELS: Record<string, string> = {
  get_icon: "Read the icon",
  set_style: "Style",
  set_mosaic: "Mosaic grid",
  set_grid: "Grid",
  set_shape: "Outline",
  remove_shape: "Removed a shape",
  fill: "Filled",
  fit_dots: "Fitted dots",
  start_example: "Started from example",
  add_dots: "Added dots",
  remove_dots: "Removed dots",
  edit_dots: "Edited dots",
  paint_dots: "Painted dots",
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

export const STARTERS = [
  "A dotted lightning bolt, warm amber on espresso",
  "A Mosaic disco ball with a coral-to-teal gradient",
  "A calm leaf for a notes app, sage on cream",
];

const partsOf = (message: Message | undefined): Part[] =>
  !message ? [] : typeof message.content === "string" ? [{ type: "text", text: message.content }] : message.content;

const label = (name = "") => TOOL_LABELS[name] ?? name;
function detailOf(part: Part): string {
  const args = part.arguments ?? {};
  if (part.name === "rename") return String(args.name ?? "");
  if (part.name === "paint_dots") return String(args.color ?? "none");
  if (part.name === "read_skill") return String(args.name ?? "");
  if (part.name === "set_finish") return String(args.finish ?? "");
  return "";
}
const isColor = (text: string) => /^#[0-9a-f]{3,8}$/i.test(text);

/** One step of the agent's work: a label and, for some tools, the value it chose. */
function Step({ part }: { part: Part }) {
  const detail = detailOf(part);
  return (
    <li className="flex items-center gap-2" title={JSON.stringify(part.arguments ?? {}, null, 1)}>
      <span className="size-1 rounded-full bg-muted-foreground/50" />
      <span>{label(part.name)}</span>
      {detail && (
        <span className="flex items-center gap-1 font-mono text-[0.75rem] text-muted-foreground">
          {isColor(detail) && <span className="size-2.5 rounded-full ring-1 ring-foreground/10" style={{ background: detail }} />}
          {detail}
        </span>
      )}
    </li>
  );
}

/** A run of tool calls, folded into one line the way an agent's trace reads: what it did, open for the steps. */
function Trace({ parts, active = false }: { parts: Part[]; active?: boolean }) {
  const names = [...new Set(parts.map((p) => label(p.name)))];
  return (
    <Collapsible className="group/trace">
      <CollapsibleTrigger className="flex w-full items-center gap-2 rounded-lg py-1 text-left text-muted-foreground text-xs transition-colors hover:text-foreground">
        <SparklesIcon className={cn("size-3.5 shrink-0 text-primary", active && "animate-pulse")} />
        <span className="min-w-0 truncate">
          <span className="font-medium text-foreground/80">
            {parts.length} {parts.length === 1 ? "step" : "steps"}
          </span>
          <span className="mx-1.5 opacity-50">·</span>
          {names.join(", ")}
        </span>
        <ChevronRightIcon className="ml-auto size-3.5 shrink-0 transition-transform group-data-[state=open]/trace:rotate-90" />
      </CollapsibleTrigger>
      <CollapsibleContent className="overflow-hidden data-[state=closed]:animate-collapsible-up data-[state=open]:animate-collapsible-down">
        <ul className="mt-1 ml-1.5 space-y-1 border-l pl-4 text-muted-foreground text-xs">
          {parts.map((p, i) => (
            <Step key={i} part={p} />
          ))}
        </ul>
      </CollapsibleContent>
    </Collapsible>
  );
}

function Notice({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex items-start gap-2 rounded-xl border border-destructive/20 bg-destructive/5 px-3 py-2 text-destructive text-sm">
      <TriangleAlertIcon className="mt-0.5 size-4 shrink-0" />
      <div className="min-w-0 wrap-break-word">{children}</div>
    </div>
  );
}

const failed = (message: Message | undefined) => message?.stopReason === "error" && !!message.errorMessage;
const toolCalls = (entry: EntryRecord) => partsOf(entry.model?.[0] as Message).filter((p) => p.type === "toolCall");
const toolsOnly = (entry: EntryRecord) =>
  entry.kind === "pi.assistant" &&
  !failed(entry.model?.[0] as Message) &&
  !partsOf(entry.model?.[0] as Message).some((p) => p.type === "text" && p.text?.trim());
const silent = (entry: EntryRecord) =>
  entry.kind === "pi.tool-result" && !(entry.model?.[0] as Message | undefined)?.isError && !partsOf(entry.model?.[0] as Message).some((p) => p.type === "image");

/** Runs of tool calls (and their quiet results) collapse into one trace. */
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

function UserMessage({ text, images = [], pending = false }: { text: string; images?: Attachment[]; pending?: boolean }) {
  return (
    <Message align="end">
      <MessageContent className={cn("gap-1.5", pending && "opacity-60")}>
        {images.length > 0 && (
          <div className="flex flex-wrap justify-end gap-1.5">
            {images.map((image, i) => (
              <a key={i} href={dataUrl(image)} target="_blank" rel="noreferrer" className="overflow-hidden rounded-xl border bg-card transition-transform hover:scale-[1.02]">
                <img alt={`Attached image ${i + 1}`} className="h-28 w-auto max-w-56 object-cover" src={dataUrl(image)} />
              </a>
            ))}
          </div>
        )}
        {text && (
          <Bubble variant="tinted" align="end">
            <BubbleContent className="rounded-2xl rounded-br-md px-3.5 py-2 text-[0.9375rem] whitespace-pre-wrap">{text}</BubbleContent>
          </Bubble>
        )}
      </MessageContent>
    </Message>
  );
}

function Entry({ entry, onBranch, last }: {
  entry: EntryRecord;
  onBranch: (entryId: number) => void;
  last: boolean;
}) {
  const message = entry.model?.[0] as Message | undefined;
  if (entry.kind === "pi.user") {
    const parts = partsOf(message);
    const text = parts.filter((p) => p.type === "text").map((p) => p.text ?? "").join("\n");
    const images = parts.filter((p) => p.type === "image" && p.data && p.mimeType).map((p) => ({ data: p.data!, mimeType: p.mimeType! }));
    return <UserMessage text={text} images={images} />;
  }
  if (entry.kind === "pi.assistant") {
    const parts = partsOf(message);
    const text = parts.filter((p) => p.type === "text").map((p) => p.text).join("\n").trim();
    const tools = parts.filter((p) => p.type === "toolCall");
    return (
      <Message className="group/answer">
        <MessageContent className="gap-3">
          {tools.length > 0 && <Trace parts={tools} />}
          {text && <Markdown text={text} />}
          {text && !last && (
            <Button
              variant="ghost"
              size="xs"
              className="-ml-2 self-start text-muted-foreground opacity-0 transition-opacity group-hover/answer:opacity-100 focus-visible:opacity-100"
              onClick={() => onBranch(Number(entry.id))}
              title="Start a variant of the icon from this point"
            >
              <GitBranchIcon /> Variant from here
            </Button>
          )}
          {failed(message) && <Notice>The model couldn't answer: {readableError(message!.errorMessage!)}</Notice>}
        </MessageContent>
      </Message>
    );
  }
  if (entry.kind === "pi.tool-result") {
    const parts = partsOf(message);
    const images = parts.filter((p) => p.type === "image");
    if (message?.isError)
      return (
        <Notice>
          <span className="font-mono text-xs">{message.toolName}</span> {parts.map((p) => p.text).join(" ")}
        </Notice>
      );
    if (images.length === 0) return null;
    return (
      <div className="flex flex-wrap gap-2">
        {images.map((p, i) => (
          <a key={i} href={`data:${p.mimeType};base64,${p.data}`} target="_blank" rel="noreferrer" className="overflow-hidden rounded-xl border bg-card transition-transform hover:scale-[1.02]">
            <img alt="What the AI looked at" className="h-24 w-auto" src={`data:${p.mimeType};base64,${p.data}`} />
          </a>
        ))}
      </div>
    );
  }
  return null;
}

/** The one input surface: grows with the text, Enter sends, Shift+Enter breaks the line. Images attach by button, paste or drop. */
export function Composer({
  onSend,
  onStop,
  busy = false,
  sending = false,
  placeholder,
  // Phones: focusing would raise the keyboard and fold the preview before anything is asked.
  autoFocus = !matchMedia("(pointer: coarse)").matches,
  draft,
  setDraft,
  images = [],
  setImages,
  accessory,
}: {
  /** Controls at the start of the composer's footer, in place of the key hints. */
  accessory?: ReactNode;
  onSend: (text: string, images: Attachment[]) => void;
  onStop?: () => void;
  busy?: boolean;
  sending?: boolean;
  placeholder: string;
  autoFocus?: boolean;
  draft: string;
  setDraft: (text: string) => void;
  /** Attached images; without setImages the composer takes text only. */
  images?: Attachment[];
  setImages?: Dispatch<SetStateAction<Attachment[]>>;
}) {
  const fileInput = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const [attachError, setAttachError] = useState<string | null>(null);
  const canSend = !sending && (draft.trim() !== "" || images.length > 0);
  const send = (event?: FormEvent) => {
    event?.preventDefault();
    if (canSend) onSend(draft.trim(), images);
  };
  const attach = async (files: File[]) => {
    if (!setImages || files.length === 0) return;
    setAttachError(null);
    const room = MAX_IMAGES - images.length;
    if (files.length > room) setAttachError(`Up to ${MAX_IMAGES} images per message.`);
    try {
      const read = await Promise.all(files.slice(0, Math.max(0, room)).map(readImage));
      setImages((current) => [...current, ...read].slice(0, MAX_IMAGES));
    } catch (e) {
      setAttachError((e as Error).message);
    }
  };
  const onPaste = (event: ClipboardEvent<HTMLTextAreaElement>) => {
    const files = imageFiles(event.clipboardData.files);
    if (!setImages || files.length === 0) return;
    event.preventDefault();
    void attach(files);
  };
  const dragsFiles = (event: DragEvent) => !!setImages && event.dataTransfer.types.includes("Files");
  const onDragOver = (event: DragEvent<HTMLFormElement>) => {
    if (!dragsFiles(event)) return;
    event.preventDefault();
    setDragging(true);
  };
  const onDragLeave = (event: DragEvent<HTMLFormElement>) => {
    if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragging(false);
  };
  const onDrop = (event: DragEvent<HTMLFormElement>) => {
    if (!dragsFiles(event)) return;
    event.preventDefault();
    setDragging(false);
    void attach(imageFiles(event.dataTransfer.files));
  };
  const onKey = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      send();
    }
  };
  return (
    <form
      onSubmit={send}
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
      className={cn(
        "rounded-2xl border bg-card shadow-[0_1px_0_0_var(--border),0_12px_32px_-16px_oklch(0.3_0.1_300/0.25)] transition-[border-color,box-shadow] focus-within:border-ring/60 focus-within:ring-4 focus-within:ring-ring/10",
        dragging && "border-ring ring-4 ring-ring/20",
      )}
    >
      {images.length > 0 && (
        <div className="flex flex-wrap gap-2 px-3 pt-3">
          {images.map((image, i) => (
            <div key={i} className="relative">
              <img src={dataUrl(image)} alt={`Attached image ${i + 1}`} className="size-16 rounded-lg border object-cover" />
              <button
                type="button"
                onClick={() => setImages?.((current) => current.filter((_, j) => j !== i))}
                className="absolute -top-1.5 -right-1.5 grid size-5 place-items-center rounded-full border bg-background text-muted-foreground shadow-sm transition-colors hover:text-foreground"
                title="Remove image"
                aria-label={`Remove image ${i + 1}`}
              >
                <XIcon className="size-3" />
              </button>
            </div>
          ))}
        </div>
      )}
      {attachError && <p className="px-4 pt-2 text-destructive text-xs">{attachError}</p>}
      <Textarea
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={onKey}
        onPaste={onPaste}
        placeholder={placeholder}
        autoFocus={autoFocus}
        rows={1}
        className="max-h-48 min-h-12 resize-none border-0 bg-transparent px-4 pt-3.5 pb-1 text-[0.9375rem] max-md:max-h-32 max-md:text-base shadow-none focus-visible:ring-0 dark:bg-transparent"
      />
      <div className="flex items-center justify-between gap-2 px-3 pb-3">
        {accessory ?? (
          <span className="hidden items-center gap-1 text-[0.6875rem] text-muted-foreground sm:flex">
            <Kbd>↵</Kbd> send <span className="mx-1 opacity-40">·</span> <Kbd>⇧↵</Kbd> new line
          </span>
        )}
        <div className="ml-auto flex items-center gap-1.5">
          {setImages && (
            <>
              <input
                ref={fileInput}
                type="file"
                accept="image/*"
                multiple
                hidden
                onChange={(e) => {
                  void attach(imageFiles(e.target.files));
                  e.target.value = "";
                }}
              />
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                className="rounded-full text-muted-foreground"
                onClick={() => fileInput.current?.click()}
                disabled={images.length >= MAX_IMAGES}
                title="Attach images (or paste, or drop them here)"
                aria-label="Attach images"
              >
                <ImagePlusIcon />
              </Button>
            </>
          )}
          {busy && onStop && (
            <Button type="button" variant="secondary" size="icon-sm" className="rounded-full" onClick={onStop} title="Stop" aria-label="Stop">
              <SquareIcon className="size-3 fill-current" />
            </Button>
          )}
          <Button type="submit" size="icon-sm" className="rounded-full" disabled={!canSend} title="Send" aria-label="Send">
            <ArrowUpIcon />
          </Button>
        </div>
      </div>
    </form>
  );
}

// Sending always jumps back to the live end, even if the user had scrolled up.
function FollowOnSend({ sent }: { sent: number }) {
  const { scrollToEnd } = useMessageScroller();
  const prev = useRef(sent);
  useLayoutEffect(() => {
    if (sent > prev.current) scrollToEnd({ behavior: "auto" });
    prev.current = sent;
  }, [sent, scrollToEnd]);
  return null;
}

type ChatProps = {
  id: number;
  live: LiveState;
  onBranch: (entryId: number) => void;
};

export function Chat({ id, live, onBranch }: ChatProps) {
  const [draft, setDraft] = useState("");
  const [images, setImages] = useState<Attachment[]>([]);
  const [pending, setPending] = useState<{ text: string; images: Attachment[] }[]>([]);
  const [error, setError] = useState<string | null>(null);
  const view = live.view;
  const liveDoc = view?.docs["pi.live"] as
    | { run?: unknown; generation?: { message?: Message; retry?: { error: string } }; tools?: { name: string; status: string }[] }
    | undefined;
  const busy = Boolean(liveDoc?.run);
  const entries = (view?.entries ?? []).filter((e) => ["pi.user", "pi.assistant", "pi.tool-result"].includes(e.kind));
  const users = entries.filter((e) => e.kind === "pi.user").length;
  const lastAssistant = [...entries].reverse().find((e) => e.kind === "pi.assistant");

  useEffect(() => setPending([]), [users, id]);

  async function send(text: string, attached: Attachment[] = []) {
    const message = { text, images: attached };
    setDraft("");
    setImages([]);
    setError(null);
    setPending((list) => [...list, message]);
    try {
      await api(`/api/icons/${id}/messages`, "POST", { text, images: attached, requestId: crypto.randomUUID() });
    } catch (e) {
      setError((e as Error).message);
      setPending((list) => list.filter((item) => item !== message));
      setDraft(text);
      setImages(attached);
    }
  }

  const streaming = partsOf(liveDoc?.generation?.message);
  const streamingText = streaming.filter((p) => p.type === "text").map((p) => p.text).join("");
  const streamingTools = streaming.filter((p) => p.type === "toolCall");
  const running = liveDoc?.tools?.filter((t) => t.status !== "done") ?? [];
  const status = running.length ? `${label(running[0]!.name)}…` : "Thinking…";
  const empty = entries.length === 0 && pending.length === 0;

  return (
    <section
      aria-label="Chat"
      className="flex w-[26rem] min-w-[22rem] shrink-0 flex-col border-r bg-background xl:w-[30rem] max-md:min-h-0 max-md:w-full max-md:min-w-0 max-md:flex-1 max-md:border-t max-md:border-r-0"
    >
      <MessageScrollerProvider key={id} autoScroll defaultScrollPosition="end">
        <MessageScroller className="flex-1">
          <MessageScrollerViewport className="scroll-fade-b">
            <MessageScrollerContent className="mx-auto w-full max-w-2xl gap-6 px-5 pt-6 pb-10 max-md:px-4 max-md:pt-4 max-md:pb-6">
              {empty && (
                <div className="flex flex-1 flex-col justify-end gap-4 pb-2">
                  <div>
                    <p className="font-medium text-lg tracking-tight">What should it be?</p>
                    <p className="text-muted-foreground text-sm">Describe the icon. The AI places every dot and checks its work.</p>
                  </div>
                  <div className="flex flex-col items-start gap-2">
                    {STARTERS.map((starter) => (
                      <button
                        key={starter}
                        type="button"
                        onClick={() => void send(starter)}
                        className="rounded-full border bg-card px-3 py-1.5 text-left text-sm transition-colors hover:border-ring/50 hover:bg-accent"
                      >
                        {starter}
                      </button>
                    ))}
                  </div>
                </div>
              )}
              {groups(entries).map((group) => (
                <MessageScrollerItem key={Array.isArray(group) ? group[0]!.id : group.id} messageId={String(Array.isArray(group) ? group[0]!.id : group.id)}>
                  {Array.isArray(group) ? <Trace parts={group.flatMap(toolCalls)} /> : <Entry
                    entry={group}
                    onBranch={onBranch}
                    last={group === lastAssistant && !busy}
                  />}
                </MessageScrollerItem>
              ))}
              {pending.map((message, i) => (
                <MessageScrollerItem key={`pending-${i}`}>
                  <UserMessage text={message.text} images={message.images} pending />
                </MessageScrollerItem>
              ))}
              {busy && (
                <MessageScrollerItem>
                  <Message>
                    <MessageContent className="gap-3">
                      {streamingTools.length > 0 && <Trace parts={streamingTools} active />}
                      {streamingText ? <Markdown text={streamingText} streaming /> : <span className="shimmer self-start font-medium text-sm">{status}</span>}
                      {liveDoc?.generation?.retry && <p className="text-muted-foreground text-xs">Retrying: {liveDoc.generation.retry.error}</p>}
                    </MessageContent>
                  </Message>
                </MessageScrollerItem>
              )}
              {(error ?? live.error) && (
                <MessageScrollerItem>
                  <Notice>{error ?? live.error}</Notice>
                </MessageScrollerItem>
              )}
            </MessageScrollerContent>
          </MessageScrollerViewport>
          <MessageScrollerButton className="bottom-3" />
          <FollowOnSend sent={users + pending.length} />
        </MessageScroller>
      </MessageScrollerProvider>
      <div className="px-4 pb-4 max-md:px-3 max-md:pb-[max(0.75rem,env(safe-area-inset-bottom))]">
        <Composer
          draft={draft}
          setDraft={setDraft}
          images={images}
          setImages={setImages}
          onSend={(text, attached) => void send(text, attached)}
          onStop={() => void api(`/api/icons/${id}/stop`, "POST")}
          busy={busy}
          placeholder={busy ? "Steer or add to the request…" : "Describe the icon or what to change…"}
        />
      </div>
    </section>
  );
}
