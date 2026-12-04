import { CopyPlusIcon, PlusIcon, SettingsIcon, Trash2Icon } from "lucide-react";
import { StrictMode, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { Button } from "@/components/ui/button";
import { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuSeparator, ContextMenuTrigger } from "@/components/ui/context-menu";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { hasMark } from "../src/icon/model";
import { Chat, Composer, STARTERS } from "./chat";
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

function RailButton({ label, onClick, children }: { label: string; onClick: () => void; children: React.ReactNode }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button variant="ghost" size="icon" className="size-10 rounded-xl text-muted-foreground hover:text-foreground" onClick={onClick} aria-label={label}>
          {children}
        </Button>
      </TooltipTrigger>
      <TooltipContent side="right">{label}</TooltipContent>
    </Tooltip>
  );
}

function Rail({ live, id, onVariant, onDelete, onSettings }: {
  live: LiveState;
  id: number | null;
  onVariant: (id: number) => void;
  onDelete: (id: number) => void;
  onSettings: () => void;
}) {
  return (
    <nav aria-label="Icons" className="flex w-[4.25rem] shrink-0 flex-col items-center gap-2 border-r bg-background py-3">
      <div className="relative flex w-full justify-center">
        {id === null && <span aria-hidden="true" className="absolute top-1/2 left-0 h-6 w-1 -translate-y-1/2 rounded-r-full bg-primary" />}
        <Tooltip>
          <TooltipTrigger asChild>
            <a
              href="#"
              aria-label="New icon"
              aria-current={id === null}
              className={cn(
                "grid size-11 place-items-center rounded-[0.9rem] border border-dashed text-muted-foreground transition-all hover:scale-105 hover:border-primary/50 hover:text-primary",
                id === null && "border-solid border-primary/40 bg-primary/10 text-primary",
              )}
            >
              <PlusIcon className="size-5" />
            </a>
          </TooltipTrigger>
          <TooltipContent side="right">New icon</TooltipContent>
        </Tooltip>
      </div>
      <div className="my-1 h-px w-6 bg-border" />
      <ul className="scrollbar-none flex min-h-0 w-full flex-1 flex-col items-center gap-2 overflow-y-auto py-1">
        {live.library?.map((item) => (
          <li key={item.id} className="relative flex w-full justify-center">
            {item.id === id && <span aria-hidden="true" className="absolute top-1/2 left-0 h-6 w-1 -translate-y-1/2 rounded-r-full bg-primary" />}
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
                        "grid size-11 place-items-center rounded-[0.9rem] transition-all hover:scale-105",
                        item.id === id ? "drop-shadow-[0_6px_14px_var(--glow)]" : "opacity-55 saturate-50 hover:opacity-100 hover:saturate-100",
                      )}
                    >
                      {item.icon && hasMark(item.icon) ? (
                        <IconImage icon={item.icon} size={44} variant="full" />
                      ) : (
                        <span className="size-11 rounded-[0.9rem] border border-dashed bg-muted/50" />
                      )}
                    </a>
                  </TooltipTrigger>
                </ContextMenuTrigger>
                <TooltipContent side="right">{item.title}</TooltipContent>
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
      <RailButton label="Settings" onClick={onSettings}>
        <SettingsIcon className="size-5" />
      </RailButton>
    </nav>
  );
}

/** No icon open: the brand, one input, and starters. Sending makes the icon and its first message at once. */
function Welcome({ connecting, onStart }: { connecting: boolean; onStart: (text?: string) => void }) {
  const [draft, setDraft] = useState("");
  return (
    <main className="welcome stage-surface flex flex-1 items-center justify-center overflow-y-auto p-8">
      <div className="flex w-full max-w-xl flex-col items-center gap-8">
        <div className="flex flex-col items-center gap-5 text-center">
          <img src="/favicon.svg" alt="" className="size-20 animate-reveal drop-shadow-[0_20px_40px_var(--glow)]" />
          <div className="space-y-2">
            <h1 className="font-semibold text-4xl tracking-tight">Design an icon by describing it.</h1>
            <p className="text-balance text-muted-foreground">
              The AI places every dot, looks at the result, and refines it. Export for every platform when it's right.
            </p>
          </div>
        </div>
        <div className="w-full">
          <Composer draft={draft} setDraft={setDraft} onSend={(text) => onStart(text)} placeholder="A dotted lightning bolt for a menu bar app…" />
        </div>
        <div className="flex flex-wrap justify-center gap-2">
          {STARTERS.map((starter) => (
            <button
              key={starter}
              type="button"
              onClick={() => onStart(starter)}
              className="rounded-full border bg-card/70 px-3 py-1.5 text-muted-foreground text-sm backdrop-blur transition-colors hover:border-ring/50 hover:text-foreground"
            >
              {starter}
            </button>
          ))}
        </div>
        {connecting && <p className="shimmer text-sm">Connecting…</p>}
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
  const start = (text?: string) =>
    run(async () => {
      const created = (await api<{ id: number }>("/api/icons", "POST")).id;
      if (text) await api(`/api/icons/${created}/messages`, "POST", { text, requestId: crypto.randomUUID() });
      go(created);
    })();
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
      <div className="flex h-full overflow-hidden">
        <Rail live={live} id={id} onVariant={(of) => variant(of)} onDelete={remove} onSettings={() => setShowSettings(true)} />
        {id === null || !open ? (
          <Welcome connecting={live.library === null} onStart={start} />
        ) : (
          <>
            <Chat key={id} id={id} live={live} onBranch={(entryId) => variant(id, entryId)} />
            <Preview key={id} live={live} id={id} title={open.title} busy={busy} onRestore={(entryId) => restore(id, entryId)} />
          </>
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
