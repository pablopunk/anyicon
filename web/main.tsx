import { CopyPlusIcon, PlusIcon, SettingsIcon, SparklesIcon, Trash2Icon } from "lucide-react";
import { StrictMode, useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { Button } from "@/components/ui/button";
import { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuSeparator, ContextMenuTrigger } from "@/components/ui/context-menu";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { boltThumbnail } from "../src/icon/samples";
import { STYLES } from "../src/icon/styles/index";
import { Chat, Composer, STARTERS } from "./chat";
import type { Attachment } from "./images";
import { api, type LiveState, openIcon, prefetch, reportPage, useLive } from "./live";
import { IconImage, Preview } from "./preview";
import { Settings, useSettings } from "./settings";
import "./style.css";

/** The URL is the state: `#/icon/<id>` opens that icon, so reload and links keep the view. */
function useRoute(): [number | null, (id: number | null) => void] {
  const read = () => {
    const match = /^#\/icon\/(\d+)$/.exec(location.hash);
    return match ? Number(match[1]) : null;
  };
  const [id, setId] = useState(read);
  useEffect(() => {
    const onHash = () => setId(read());
    addEventListener("hashchange", onHash);
    return () => removeEventListener("hashchange", onHash);
  }, []);
  return [id, (next) => (location.hash = next === null ? "" : `#/icon/${next}`)];
}

/** Phones get the rail as a top bar, so its tooltips open downward. */
function useNarrow() {
  const query = "(max-width: 767.98px)";
  const [narrow, setNarrow] = useState(() => matchMedia(query).matches);
  useEffect(() => {
    const media = matchMedia(query);
    const onChange = () => setNarrow(media.matches);
    media.addEventListener("change", onChange);
    return () => media.removeEventListener("change", onChange);
  }, []);
  return narrow;
}

/** The current-item mark: a bar on the rail's left edge, or under the item in the top bar. */
const Indicator = () => (
  <span
    aria-hidden="true"
    className="absolute top-1/2 left-0 h-6 w-1 -translate-y-1/2 rounded-r-full bg-primary max-md:top-auto max-md:bottom-0 max-md:left-1/2 max-md:h-1 max-md:w-6 max-md:-translate-x-1/2 max-md:translate-y-0 max-md:rounded-t-full max-md:rounded-r-none"
  />
);

function RailButton({ label, side, onClick, children }: { label: string; side: "right" | "bottom"; onClick: () => void; children: React.ReactNode }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button variant="ghost" size="icon" className="size-10 rounded-xl text-muted-foreground hover:text-foreground" onClick={onClick} aria-label={label}>
          {children}
        </Button>
      </TooltipTrigger>
      <TooltipContent side={side}>{label}</TooltipContent>
    </Tooltip>
  );
}

function RailThumbnail({ src }: { src: string }) {
  const [loaded, setLoaded] = useState(false);
  return (
    <>
      {!loaded && <span className="absolute inset-0 rounded-[inherit] border border-dashed bg-muted/50" />}
      <img
        src={src}
        alt=""
        width={44}
        height={44}
        loading="lazy"
        decoding="async"
        onLoad={() => setLoaded(true)}
        onError={() => setLoaded(false)}
        className={cn("size-full", !loaded && "opacity-0")}
      />
    </>
  );
}

function Rail({ live, id, onVariant, onDelete, onSettings }: {
  live: LiveState;
  id: number | null;
  onVariant: (id: number) => void;
  onDelete: (id: number) => void;
  onSettings: () => void;
}) {
  const side = useNarrow() ? "bottom" : "right";
  return (
    <nav
      aria-label="Icons"
      className="flex w-[4.25rem] shrink-0 flex-col items-center gap-2 border-r bg-background py-3 max-md:h-14 max-md:w-full max-md:flex-row max-md:border-r-0 max-md:border-b max-md:px-2 max-md:py-0"
    >
      <div className="relative flex w-full justify-center max-md:h-full max-md:w-auto max-md:items-center max-md:px-1">
        {id === null && <Indicator />}
        <Tooltip>
          <TooltipTrigger asChild>
            <a
              href="#"
              aria-label="New icon"
              aria-current={id === null}
              className={cn(
                "grid size-11 place-items-center rounded-[0.9rem] border border-dashed text-muted-foreground max-md:size-9 max-md:rounded-[0.75rem] transition-all hover:scale-105 hover:border-primary/50 hover:text-primary",
                id === null && "border-solid border-primary/40 bg-primary/10 text-primary",
              )}
            >
              <PlusIcon className="size-5" />
            </a>
          </TooltipTrigger>
          <TooltipContent side={side}>New icon</TooltipContent>
        </Tooltip>
      </div>
      <div className="my-1 h-px w-6 shrink-0 bg-border max-md:mx-1 max-md:my-0 max-md:h-6 max-md:w-px" />
      <ul className="scrollbar-none flex min-h-0 w-full flex-1 flex-col items-center gap-2 overflow-y-auto py-1 max-md:h-full max-md:min-w-0 max-md:flex-row max-md:gap-1.5 max-md:overflow-x-auto max-md:overflow-y-hidden max-md:px-1 max-md:py-0">
        {live.library?.map((item) => (
          <li key={item.id} className="relative flex w-full justify-center max-md:h-full max-md:w-auto max-md:shrink-0 max-md:items-center max-md:px-0.5">
            {item.id === id && <Indicator />}
            <ContextMenu>
              <Tooltip>
                <ContextMenuTrigger asChild>
                  <TooltipTrigger asChild>
                    <a
                      href={`#/icon/${item.id}`}
                      aria-current={item.id === id}
                      aria-label={item.title}
                      onPointerEnter={() => prefetch(item.id)}
                      onFocus={() => prefetch(item.id)}
                      onPointerDown={() => prefetch(item.id)}
                      className={cn(
                        "relative grid size-11 place-items-center rounded-[0.9rem] transition-all hover:scale-105 max-md:size-9 max-md:rounded-[0.75rem]",
                        item.id === id ? "drop-shadow-[0_6px_14px_var(--glow)]" : "opacity-55 saturate-50 hover:opacity-100 hover:saturate-100",
                      )}
                    >
                      <RailThumbnail key={item.updatedAt} src={`/api/icons/${item.id}/thumbnail.png?v=${item.updatedAt}`} />
                    </a>
                  </TooltipTrigger>
                </ContextMenuTrigger>
                <TooltipContent side={side}>{item.title}</TooltipContent>
              </Tooltip>
              <ContextMenuContent className="w-44 rounded-xl">
                <ContextMenuItem onSelect={() => onVariant(item.id)}>
                  <CopyPlusIcon /> Variant
                </ContextMenuItem>
                <ContextMenuSeparator />
                <ContextMenuItem variant="destructive" onSelect={() => onDelete(item.id)}>
                  <Trash2Icon /> Delete
                </ContextMenuItem>
              </ContextMenuContent>
            </ContextMenu>
          </li>
        ))}
      </ul>
      <RailButton label="Settings" side={side} onClick={onSettings}>
        <SettingsIcon className="size-5" />
      </RailButton>
    </nav>
  );
}

const STYLE_KEY = "anyicon.style";

/** The style picked for new icons ("" lets the AI choose), remembered in this browser when it can be. */
function usePickedStyle(): [string, (style: string) => void] {
  const [style, setStyle] = useState(() => {
    try {
      const saved = localStorage.getItem(STYLE_KEY) ?? "";
      return saved in STYLES ? saved : "";
    } catch {
      return "";
    }
  });
  const pick = (next: string) => {
    setStyle(next);
    try {
      localStorage.setItem(STYLE_KEY, next);
    } catch {}
  };
  return [style, pick];
}

/** Let the AI choose, or one of the styles, each shown by the same bolt drawn in it. */
function StylePicker({ style, onPick }: { style: string; onPick: (style: string) => void }) {
  const options = [{ id: "", name: "Let AI choose", summary: "The AI picks the style that fits what you describe." }, ...Object.values(STYLES)];
  return (
    <div role="radiogroup" aria-label="Style" className="flex flex-wrap items-center gap-1">
      {options.map((option) => {
        const active = option.id === style;
        return (
          <Tooltip key={option.id || "ai"}>
            <TooltipTrigger asChild>
              <button
                type="button"
                role="radio"
                aria-checked={active}
                aria-label={option.name}
                onClick={() => onPick(option.id)}
                className={cn(
                  "flex items-center gap-1.5 rounded-full border py-1 pr-2.5 pl-1.5 text-xs transition-colors",
                  active ? "border-ring/60 bg-primary/15 text-foreground" : "border-transparent text-muted-foreground hover:text-foreground",
                )}
              >
                {option.id ? (
                  <IconImage icon={boltThumbnail(option.id)} size={22} detail={96} markScale={0.82} className="shrink-0" />
                ) : (
                  <SparklesIcon className="size-5 shrink-0 p-0.5 text-primary" aria-hidden />
                )}
                {option.name}
              </button>
            </TooltipTrigger>
            <TooltipContent className="flex max-w-72 items-center gap-3 p-2.5">
              {option.id && <IconImage icon={boltThumbnail(option.id)} size={72} detail={256} className="shrink-0" />}
              <span>{option.summary}</span>
            </TooltipContent>
          </Tooltip>
        );
      })}
    </div>
  );
}

/** No icon open: the brand, one input with the style picker, and starters. Sending makes the icon and its first message at once. */
function Welcome({ connecting, onStart }: { connecting: boolean; onStart: (text: string, style: string, images?: Attachment[]) => Promise<boolean> }) {
  const [draft, setDraft] = useState("");
  const [images, setImages] = useState<Attachment[]>([]);
  const [style, pick] = usePickedStyle();
  const [starting, setStarting] = useState(false);
  const startingRef = useRef(false);

  async function start(text: string, attached?: Attachment[]) {
    if (startingRef.current) return;
    startingRef.current = true;
    setStarting(true);
    // On success the route replaces this form. Keep it locked until that happens.
    if (await onStart(text, style, attached)) return;
    startingRef.current = false;
    setStarting(false);
  }

  return (
    <main className="welcome stage-surface flex min-h-0 flex-1 overflow-y-auto p-8 max-md:px-4 max-md:py-6">
      <div className="m-auto flex w-full max-w-xl flex-col items-center gap-8 max-md:gap-6">
        <div className="flex flex-col items-center gap-5 text-center">
          <img src="/favicon.svg" alt="" className="size-20 animate-reveal max-md:size-16 drop-shadow-[0_20px_40px_var(--glow)]" />
          <div className="space-y-2">
            <h1 className="text-balance font-semibold text-4xl tracking-tight max-md:text-3xl">Design an icon by describing it.</h1>
            <p className="text-balance text-muted-foreground">
              The AI will shape it using SVGs, not image generation.
              <br />
              Export for every platform.
            </p>
          </div>
        </div>
        <div className="w-full">
          <Composer
            draft={draft}
            setDraft={setDraft}
            images={images}
            setImages={setImages}
            onSend={start}
            sending={starting}
            placeholder="A lightning bolt for a menu bar app…"
            accessory={<StylePicker style={style} onPick={pick} />}
          />
        </div>
        <div className="flex flex-wrap justify-center gap-2">
          {STARTERS.map((starter) => (
            <button
              key={starter}
              type="button"
              onClick={() => void start(starter)}
              disabled={starting}
              className="rounded-full border bg-card/70 px-3 py-1.5 text-muted-foreground text-sm backdrop-blur transition-colors enabled:hover:border-ring/50 enabled:hover:text-foreground disabled:opacity-50"
            >
              {starter}
            </button>
          ))}
        </div>
        {(starting || connecting) && <p role="status" className="shimmer text-sm">{starting ? "Creating icon…" : "Connecting…"}</p>}
      </div>
    </main>
  );
}

function App() {
  const live = useLive();
  const [id, go] = useRoute();
  const settings = useSettings();
  const [showSettings, setShowSettings] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => openIcon(id), [id]);
  useEffect(() => reportPage(id === null ? "/" : `/icon/${id}`), [id]);
  useEffect(() => {
    if (settings.loaded && !settings.ready) setShowSettings(true);
  }, [settings.loaded, settings.ready]);
  useEffect(() => {
    if (!error) return;
    const timer = setTimeout(() => setError(null), 6000);
    return () => clearTimeout(timer);
  }, [error]);

  const run = (work: () => Promise<unknown>) => () => {
    setError(null);
    work().catch((e: Error) => setError(e.message));
  };
  const start = async (text: string, style: string, images: Attachment[] = []) => {
    setError(null);
    try {
      const created = (await api<{ id: number }>("/api/icons", "POST", style ? { style } : undefined)).id;
      await api(`/api/icons/${created}/messages`, "POST", { text, images, requestId: crypto.randomUUID() });
      go(created);
      return true;
    } catch (e) {
      setError((e as Error).message);
      return false;
    }
  };
  const variant = (of: number, entryId?: number) =>
    run(async () => go((await api<{ id: number }>(`/api/icons/${of}/fork`, "POST", { entryId })).id))();
  const restore = async (of: number, entryId: number) => {
    const { id: restored } = await api<{ id: number }>(`/api/icons/${of}/restore`, "POST", { entryId });
    if (location.hash === `#/icon/${of}`) go(restored);
  };
  const remove = (which: number) =>
    run(async () => {
      if (!confirm("Delete this icon?")) return;
      await api(`/api/icons/${which}`, "DELETE");
      if (which === id) go(null);
    })();

  const open = live.library?.find((item) => item.id === id);
  const busy = Boolean((live.view?.docs["pi.live"] as { run?: unknown } | undefined)?.run);
  return (
    <TooltipProvider delayDuration={300}>
      <div className="flex h-dvh overflow-hidden max-md:flex-col">
        <Rail live={live} id={id} onVariant={(of) => variant(of)} onDelete={remove} onSettings={() => setShowSettings(true)} />
        {id === null || !open ? (
          <Welcome key={id} connecting={live.library === null} onStart={start} />
        ) : (
          // Side by side on wide screens; on phones the preview sits above the chat and folds down while typing.
          <div key={id} className="group/split flex min-h-0 min-w-0 flex-1 max-md:flex-col">
            <Chat id={id} live={live} onBranch={(entryId) => variant(id, entryId)} />
            <Preview live={live} id={id} title={open.title} busy={busy} onRestore={(entryId) => restore(id, entryId)} />
          </div>
        )}
        {error && (
          <div
            role="alert"
            onClick={() => setError(null)}
            className="fade-in slide-in-from-bottom-2 fixed bottom-5 left-1/2 z-50 -translate-x-1/2 animate-in rounded-full border border-destructive/30 bg-popover px-4 py-2 text-destructive text-sm shadow-lg"
          >
            {error}
          </div>
        )}
        <Settings settings={settings} open={showSettings} onOpenChange={setShowSettings} />
      </div>
    </TooltipProvider>
  );
}

createRoot(document.getElementById("root") as HTMLElement).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
