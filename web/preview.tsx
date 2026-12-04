import { DownloadIcon } from "lucide-react";
import { memo, useMemo } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { hasMark, type Icon } from "../src/icon/model";
import { iconSvg, type RenderOptions } from "../src/icon/render";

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

const Caption = ({ children }: { children: string }) => <span className="text-[0.6875rem] text-muted-foreground uppercase tracking-wider">{children}</span>;

export function Preview({ icon, id, title, busy }: { icon: Icon | null; id: number; title: string; busy: boolean }) {
  const empty = !icon || !hasMark(icon);
  // A new key per change replays the reveal, so every edit lands visibly.
  const version = useMemo(() => (icon ? JSON.stringify(icon).length + icon.dots.length * 7919 : 0), [icon]);
  return (
    <section aria-label="Preview" className="stage-surface relative flex min-w-0 flex-1 flex-col overflow-hidden">
      <header className="flex items-center justify-between gap-3 px-6 pt-5">
        <div className="min-w-0">
          <Caption>Preview</Caption>
          <h2 className="truncate font-medium text-sm">{title}</h2>
        </div>
        {/* One element in both states: a wrapper around the icon and label would stack them (svg is display:block). */}
        <Button asChild size="sm" className="shrink-0 rounded-full px-4 shadow-[0_8px_24px_-8px_var(--glow)] aria-disabled:pointer-events-none aria-disabled:opacity-50">
          <a href={empty ? undefined : `/api/icons/${id}/export.zip`} download aria-disabled={empty}>
            <DownloadIcon /> Export
          </a>
        </Button>
      </header>

      <div className="flex min-h-0 flex-1 items-center justify-center p-8">
        {empty ? (
          <div className="flex flex-col items-center gap-4 text-center">
            <div className={cn("grid size-40 grid-cols-6 place-items-center gap-0 rounded-[2.4rem] border border-dashed bg-card/40 p-6", busy && "animate-pulse")}>
              {Array.from({ length: 36 }, (_, i) => (
                <span key={i} className="size-2 rounded-full bg-muted-foreground/20" />
              ))}
            </div>
            <p className="text-muted-foreground text-sm">{busy ? "Placing the first dots…" : "Your icon appears here."}</p>
          </div>
        ) : (
          <div key={version} className="animate-reveal drop-shadow-[0_30px_50px_var(--glow)]">
            <IconImage icon={icon} size={256} />
          </div>
        )}
      </div>

      {!empty && (
        <footer className="mx-auto mb-6 flex w-fit max-w-[calc(100%-3rem)] flex-wrap items-end justify-center gap-x-10 gap-y-4 rounded-2xl border bg-card/70 px-6 py-4 backdrop-blur-xl">
          <div className="flex flex-col gap-2">
            <Caption>App icon</Caption>
            <div className="flex items-end gap-4">
              {[64, 32, 16].map((size) => (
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
        </footer>
      )}
    </section>
  );
}
