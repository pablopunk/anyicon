import { memo, useMemo } from "react";
import type { Icon } from "../src/icon/model";
import { iconSvg, type RenderOptions } from "../src/icon/render";

/** The shared renderer, inline: the same SVG the exports are rasterized from. */
export const IconImage = memo(function IconImage({ icon, size, ...options }: { icon: Icon; size: number } & RenderOptions) {
  const svg = useMemo(() => iconSvg(icon, { ...options, size }), [icon, size, options.shape, options.color, options.markScale, options.variant]);
  return <span className="icon-image" style={{ width: size, height: size }} dangerouslySetInnerHTML={{ __html: svg }} />;
});

function MenuBar({ icon, tone }: { icon: Icon; tone: "light" | "dark" }) {
  return (
    <div className={`bar ${tone}`}>
      <IconImage icon={icon} size={16} shape="none" color={tone === "light" ? "#000000" : "#ffffff"} />
      <IconImage icon={icon} size={16} shape="none" color={icon.colors.menubar} />
      <span>9:41</span>
    </div>
  );
}

export function Preview({ icon, id }: { icon: Icon | null; id: number }) {
  const empty = !icon || icon.dots.length === 0;
  return (
    <aside className="pane preview" aria-label="Preview">
      <header className="pane-header">
        <h2>Preview</h2>
        <a className={`btn primary${empty ? " disabled" : ""}`} href={empty ? undefined : `/api/icons/${id}/export.zip`} download>
          Export
        </a>
      </header>
      <div className="pane-body">
        <div className="stage">{empty ? <p className="muted">The icon appears here.</p> : <IconImage icon={icon} size={200} />}</div>
        {!empty && (
          <>
            <section>
              <h3>App icon</h3>
              <div className="sizes">
                {[64, 32, 16].map((size) => (
                  <figure key={size}>
                    <IconImage icon={icon} size={size} />
                    <figcaption>{size}</figcaption>
                  </figure>
                ))}
              </div>
            </section>
            <section>
              <h3>Menu bar</h3>
              <div className="bars">
                <MenuBar icon={icon} tone="light" />
                <MenuBar icon={icon} tone="dark" />
              </div>
            </section>
          </>
        )}
      </div>
    </aside>
  );
}
