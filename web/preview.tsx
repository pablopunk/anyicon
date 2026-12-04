import { memo, useMemo } from "react";
import type { Icon } from "../src/icon/model";
import { iconSvg, type RenderOptions } from "../src/icon/render";

/** The shared renderer, inline: the same SVG the exports are rasterized from. */
export const IconImage = memo(function IconImage({ icon, size, ...options }: { icon: Icon; size: number } & RenderOptions) {
  const svg = useMemo(() => iconSvg(icon, { ...options, size }), [icon, size, options.shape, options.color, options.markScale]);
  return <span className="icon-image" style={{ width: size, height: size }} dangerouslySetInnerHTML={{ __html: svg }} />;
});

export function Preview({ icon, id, onVariant, onDelete }: { icon: Icon | null; id: number; onVariant: () => void; onDelete: () => void }) {
  const empty = !icon || icon.dots.length === 0;
  return (
    <aside className="preview" aria-label="Preview">
      <div className="stage">{empty ? <div className="placeholder">The icon appears here.</div> : <IconImage icon={icon} size={224} />}</div>
      {!empty && (
        <>
          <div className="row" title="App icon at 96, 64, 32 and 16 px">
            {[96, 64, 32, 16].map((size) => (
              <IconImage key={size} icon={icon} size={size} />
            ))}
          </div>
          <div className="bars" title="Menu bar at 16 pt">
            <div className="bar light">
              <IconImage icon={icon} size={16} shape="none" color="#000000" />
              <IconImage icon={icon} size={16} shape="none" color={icon.colors.menubar} />
              <span>9:41</span>
            </div>
            <div className="bar dark">
              <IconImage icon={icon} size={16} shape="none" color="#ffffff" />
              <IconImage icon={icon} size={16} shape="none" color={icon.colors.menubar} />
              <span>9:41</span>
            </div>
          </div>
        </>
      )}
      <div className="actions">
        <a className={`primary button${empty ? " disabled" : ""}`} href={empty ? undefined : `/api/icons/${id}/export.zip`} download>
          Export
        </a>
        <button type="button" onClick={onVariant} title="Fork this chat into a variant of the icon">
          Variant
        </button>
        <button type="button" onClick={onDelete} className="quiet" title="Delete this icon">
          Delete
        </button>
      </div>
    </aside>
  );
}
