import { ChevronLeftIcon, ChevronRightIcon, DownloadIcon, LoaderCircleIcon, RotateCcwIcon } from "lucide-react";
import { memo, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { hasMark, type Icon } from "../src/icon/model";
import { iconSvg, type RenderOptions } from "../src/icon/render";
import { iconVersionKey, isIconVersion, type IconHistory } from "../src/icon/versions";
import { api, type LiveState } from "./live";

/**
 * Exports outlive the preview: switching threads remounts it, but the download keeps going and the button shows its
 * state again on the way back. Kept per icon, outside React.
 */
type ExportState = { exporting: boolean; error: string | null };
const IDLE: ExportState = { exporting: false, error: null };
const exports = new Map<number, ExportState>();
const exportListeners = new Set<() => void>();
function subscribeExports(listener: () => void) {
  exportListeners.add(listener);
  return () => exportListeners.delete(listener);
}
function setExport(id: number, state: ExportState) {
  exports.set(id, state);
  for (const listener of exportListeners) listener();
}

/** Builds the zip on the server (off its main thread), then saves it. */
async function startExport(id: number) {
  if (exports.get(id)?.exporting) return;
  setExport(id, { exporting: true, error: null });
  try {
    const response = await fetch(`/api/icons/${id}/export.zip`);
    if (!response.ok) throw new Error(((await response.json().catch(() => ({}))) as { error?: string }).error ?? response.statusText);
    const name = /filename="([^"]+)"/.exec(response.headers.get("content-disposition") ?? "")?.[1] ?? "icons.zip";
    const url = URL.createObjectURL(await response.blob());
    Object.assign(document.createElement("a"), { href: url, download: name }).click();
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
    setExport(id, IDLE);
  } catch (error) {
    setExport(id, { exporting: false, error: error instanceof Error ? error.message : "Export failed." });
  }
}

/** The shared renderer, inline: the same SVG the exports are rasterized from. */
/** `detail`: draw as if this many pixels wide (keeps fine detail a small picture would drop); shown at `size`. */
export const IconImage = memo(function IconImage({
  icon,
  size,
  detail,
  className,
  ...options
}: { icon: Icon; size: number; detail?: number; className?: string } & RenderOptions) {
  const svg = useMemo(
    () => iconSvg(icon, { ...options, size: detail ?? size }),
    [icon, size, detail, options.shape, options.color, options.markScale, options.variant],
  );
  return <span className={cn("icon-image", className)} style={{ width: size, height: size }} dangerouslySetInnerHTML={{ __html: svg }} />;
});

function MenuBar({ icon, tone }: { icon: Icon; tone: "light" | "dark" }) {
  return (
    <div
      className={cn(
        "flex h-7 items-center justify-end gap-3 rounded-lg px-3 font-medium text-xs tabular-nums",
        tone === "light" ? "bg-white/80 text-black ring-1 ring-black/5" : "bg-black/70 text-white ring-1 ring-white/10",
      )}
    >
      <IconImage icon={icon} size={16} shape="none" color={tone === "light" ? "#000000" : "#ffffff"} />
      <IconImage icon={icon} size={16} shape="none" color={icon.colors.menubar} />
      <span>9:41</span>
    </div>
  );
}

/** The icon at the sizes it ships in, and in both menu bars. */
function Samples({ icon, sizes }: { icon: Icon; sizes: number[] }) {
  return (
    <>
      <div className="flex flex-col gap-2">
        <Caption>App icon</Caption>
        <div className="flex items-end gap-4 max-md:gap-3">
          {sizes.map((size) => (
            <figure key={size} className="flex flex-col items-center gap-1.5">
              <IconImage icon={icon} size={size} />
              <figcaption className="font-mono text-[0.625rem] text-muted-foreground">{size}</figcaption>
            </figure>
          ))}
        </div>
      </div>
      <div className="flex flex-col gap-2">
        <Caption>Menu bar</Caption>
        <div className="flex flex-col gap-1.5">
          <MenuBar icon={icon} tone="light" />
          <MenuBar icon={icon} tone="dark" />
        </div>
      </div>
    </>
  );
}

const Caption = ({ children }: { children: string }) => <span className="text-[0.6875rem] text-muted-foreground uppercase tracking-wider">{children}</span>;

export function Preview({ live, id, title, busy, onRestore }: {
  live: LiveState;
  id: number;
  title: string;
  busy: boolean;
  onRestore: (entryId: number) => Promise<void>;
}) {
  const [selected, setSelected] = useState<number | null>(null);
  const [versions, setVersions] = useState<IconHistory>();
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [saved, setSaved] = useState<{ id: number; icon: Icon } | { id: number; error: string }>();
  const [historyRetry, setHistoryRetry] = useState(0);
  const [previewRetry, setPreviewRetry] = useState(0);
  const [restoring, setRestoring] = useState(false);
  const [restoreError, setRestoreError] = useState<string | null>(null);
  const { exporting, error: exportError } = useSyncExternalStore(subscribeExports, () => exports.get(id) ?? IDLE);

  const currentIcon = live.openId === id ? live.icon : null;
  const checkpoint = live.openId === id ? live.view?.entries.findLast(isIconVersion)?.id : undefined;
  const matchesCurrent = useMemo(
    () => !!currentIcon && !!versions?.latestIcon && iconVersionKey(currentIcon) === iconVersionKey(versions.latestIcon),
    [currentIcon, versions],
  );
  const history = matchesCurrent ? versions?.ids.slice(1) ?? [] : versions?.ids ?? [];
  const entryId = selected !== null && history.includes(selected) ? selected : null;
  const position = entryId === null ? 0 : history.indexOf(entryId) + 1;
  const historical = entryId !== null;
  const preview = saved?.id === entryId ? saved : undefined;
  const previewError = preview && "error" in preview ? preview.error : null;
  const icon = historical ? (preview && "icon" in preview ? preview.icon : null) : currentIcon;
  const empty = !icon || !hasMark(icon);

  const exportZip = () => startExport(id);

  useEffect(() => {
    if (checkpoint === undefined && !live.synced) return;
    let active = true;
    api<IconHistory>(`/api/icons/${id}/versions`).then(
      (history) => {
        if (!active) return;
        setVersions(history);
        setHistoryError(null);
      },
      (error: Error) => { if (active) setHistoryError(error.message); },
    );
    return () => { active = false; };
  }, [checkpoint, id, historyRetry, live.synced]);

  useEffect(() => {
    if (entryId === null) return;
    let active = true;
    api<Icon>(`/api/icons/${id}/version?entryId=${entryId}`).then(
      (icon) => { if (active) setSaved({ id: entryId, icon }); },
      (error: Error) => { if (active) setSaved({ id: entryId, error: error.message }); },
    );
    return () => { active = false; };
  }, [entryId, id, previewRetry]);

  function select(index: number) {
    setRestoreError(null);
    setSelected(history[index - 1] ?? null);
  }

  async function restore() {
    if (entryId === null || restoring) return;
    setRestoreError(null);
    setRestoring(true);
    try {
      await onRestore(entryId);
    } catch (error) {
      setRestoreError((error as Error).message);
    } finally {
      setRestoring(false);
    }
  }

  // A new key per change replays the reveal, so every edit lands visibly.
  const version = icon ? JSON.stringify(icon).length + icon.dots.length * 7919 : 0;
  return (
    <section
      aria-label="Preview"
      className="stage-surface relative flex min-w-0 flex-1 flex-col overflow-hidden max-md:order-first max-md:flex-none"
    >
      <header className="flex items-center justify-between gap-3 px-6 pt-5 max-md:px-4 max-md:pt-3">
        <div className="min-w-0">
          <Caption>Preview</Caption>
          <h2 className="truncate font-medium text-sm">{historical ? icon?.name ?? "Saved version" : title}</h2>
        </div>
        {historical ? (
          <Button size="sm" className="shrink-0 rounded-full px-4" disabled={!preview || !!previewError || restoring} onClick={() => void restore()}>
            <RotateCcwIcon /> {restoring ? "Restoring…" : "Restore this version"}
          </Button>
        ) : (
          <Button
            size="sm"
            className="shrink-0 rounded-full px-4 shadow-[0_8px_24px_-8px_var(--glow)]"
            disabled={empty || exporting}
            aria-busy={exporting}
            title={exportError ?? undefined}
            onClick={() => void exportZip()}
          >
            {exporting ? <LoaderCircleIcon className="animate-spin" /> : <DownloadIcon />} {exporting ? "Exporting…" : exportError ? "Retry export" : "Export"}
          </Button>
        )}
      </header>

      <div className="flex min-h-0 flex-1 items-center justify-center p-8 max-md:p-4 max-md:group-has-[textarea:focus]/split:py-2">
        {previewError ? (
          <div className="space-y-2 text-center">
            <p role="alert" className="text-sm text-destructive">{previewError}</p>
            <Button variant="outline" size="sm" onClick={() => { setSaved(undefined); setPreviewRetry((count) => count + 1); }}>Retry preview</Button>
          </div>
        ) : historical && !preview ? (
          <p role="status" className="text-sm text-muted-foreground">Loading version…</p>
        ) : empty ? (
          <div className="flex flex-col items-center gap-4 text-center max-md:gap-2">
            <div
              className={cn(
                "grid size-40 grid-cols-6 place-items-center gap-0 rounded-[2.4rem] border border-dashed bg-card/40 p-6 max-md:size-28 max-md:rounded-[1.7rem] max-md:p-4 max-md:group-has-[textarea:focus]/split:size-16 max-md:group-has-[textarea:focus]/split:rounded-2xl max-md:group-has-[textarea:focus]/split:p-2",
                !historical && busy && "animate-pulse",
              )}
            >
              {Array.from({ length: 36 }, (_, i) => (
                <span key={i} className="size-2 rounded-full bg-muted-foreground/20" />
              ))}
            </div>
            <p className="text-muted-foreground text-sm max-md:group-has-[textarea:focus]/split:hidden">{historical ? "This version has no icon artwork." : busy ? "Placing the first dots…" : "Your icon appears here."}</p>
          </div>
        ) : (
          // Phones: the samples sit beside the icon instead of in a footer, so the chat keeps most of the screen.
          <div className="flex items-center gap-6 max-[359px]:gap-4">
            <div key={`${entryId ?? "live"}-${version}`} className="animate-reveal drop-shadow-[0_30px_50px_var(--glow)]">
              <IconImage icon={icon} size={256} className="max-md:size-32! max-[359px]:size-24! max-md:group-has-[textarea:focus]/split:size-16!" />
            </div>
            <div className="flex flex-col gap-3 md:hidden max-md:group-has-[textarea:focus]/split:hidden">
              <Samples icon={icon} sizes={[32, 16]} />
            </div>
          </div>
        )}
      </div>

      <nav
        aria-label="Icon version history"
        className={cn("mb-4 flex shrink-0 items-center justify-center gap-3 max-md:mb-2 max-md:group-has-[textarea:focus]/split:hidden", history.length === 0 && "invisible max-md:hidden")}
      >
        <Button type="button" variant="outline" size="icon-sm" className="rounded-full" aria-label="Older version" disabled={position >= history.length || restoring} onClick={() => select(position + 1)}>
          <ChevronLeftIcon />
        </Button>
        <span aria-live="polite" className="min-w-28 text-center text-sm text-muted-foreground">
          {historical ? (position > 0 ? `Version ${history.length - position + 1} of ${history.length + 1}` : "Saved version") : "Current version"}
        </span>
        <Button type="button" variant="outline" size="icon-sm" className="rounded-full" aria-label="Newer version" disabled={!historical || restoring} onClick={() => select(position - 1)}>
          <ChevronRightIcon />
        </Button>
      </nav>
      {historyError && (
        <div className="mb-4 text-center">
          <p role="alert" className="text-sm text-destructive">{historyError}</p>
          <Button variant="ghost" size="sm" onClick={() => { setHistoryError(null); setHistoryRetry((count) => count + 1); }}>Retry older versions</Button>
        </div>
      )}
      {restoreError && <p role="alert" className="mb-4 text-center text-sm text-destructive">{restoreError}</p>}

      {!empty && (
        <footer className="mx-auto mb-6 flex w-fit max-w-[calc(100%-3rem)] flex-wrap items-end justify-center gap-x-10 gap-y-4 rounded-2xl border bg-card/70 px-6 py-4 backdrop-blur-xl max-md:hidden">
          <Samples icon={icon} sizes={[64, 32, 16]} />
        </footer>
      )}
    </section>
  );
}
