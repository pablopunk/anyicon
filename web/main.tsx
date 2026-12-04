import { StrictMode, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { Chat } from "./chat";
import { api, openIcon, useLive } from "./live";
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

function App() {
  const live = useLive();
  const [id, go] = useRoute();
  const settings = useSettings();
  const [showSettings, setShowSettings] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => openIcon(id), [id]);
  useEffect(() => {
    if (settings.loaded && !settings.ready) setShowSettings(true);
  }, [settings.loaded, settings.ready]);

  const run = (work: () => Promise<unknown>) => () => {
    setError(null);
    work().catch((e: Error) => setError(e.message));
  };
  const create = run(async () => go((await api<{ id: number }>("/api/icons", "POST")).id));
  const variant = (of: number, entryId?: number) =>
    run(async () => go((await api<{ id: number }>(`/api/icons/${of}/fork`, "POST", { entryId })).id))();
  const remove = (which: number) =>
    run(async () => {
      if (!confirm("Delete this icon?")) return;
      await api(`/api/icons/${which}`, "DELETE");
      if (which === id) go(null);
    })();
  const [menu, setMenu] = useState<{ id: number; x: number; y: number } | null>(null);
  useEffect(() => {
    if (!menu) return;
    const close = () => setMenu(null);
    const onKey = (e: globalThis.KeyboardEvent) => e.key === "Escape" && close();
    addEventListener("pointerdown", close);
    addEventListener("keydown", onKey);
    addEventListener("blur", close);
    return () => {
      removeEventListener("pointerdown", close);
      removeEventListener("keydown", onKey);
      removeEventListener("blur", close);
    };
  }, [menu]);

  const open = live.library?.find((item) => item.id === id);
  return (
    <div className="app">
      <nav className="library" aria-label="Icons">
        <button type="button" className="btn ghost tile-button" onClick={create} title="New icon" aria-label="New icon">
          <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
            <path d="M8 3v10M3 8h10" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
          </svg>
        </button>
        <ul>
          {live.library?.map((item) => (
            <li key={item.id}>
              <a
                href={`#/icon/${item.id}`}
                aria-current={item.id === id}
                title={item.title}
                onContextMenu={(e) => {
                  e.preventDefault();
                  setMenu({ id: item.id, x: e.clientX, y: e.clientY });
                }}
              >
                {item.icon && item.icon.dots.length > 0 ? <IconImage icon={item.icon} size={40} variant="full" /> : <span className="empty" />}
              </a>
            </li>
          ))}
        </ul>
        <button type="button" className="btn ghost tile-button" onClick={() => setShowSettings(true)} title="Settings" aria-label="Settings">
          <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
            <path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z" />
            <circle cx="12" cy="12" r="3" />
          </svg>
        </button>
      </nav>
      {id === null || !open ? (
        <main className="pane welcome">
          <img src="/favicon.svg" width="56" height="56" alt="" />
          <h1>anyicon</h1>
          <p className="muted">Describe an icon and design it together with the AI. Each chat is one icon.</p>
          <button type="button" className="btn primary" onClick={create}>
            New icon
          </button>
          {live.library === null && <p className="muted">Connecting…</p>}
        </main>
      ) : (
        <>
          <Chat id={id} title={open.title} live={live} onBranch={(entryId) => variant(id, entryId)} />
          <Preview icon={live.icon} id={id} />
        </>
      )}
      {menu && (
        <div className="menu" role="menu" style={{ left: menu.x, top: menu.y }} onPointerDown={(e) => e.stopPropagation()}>
          <button type="button" role="menuitem" onClick={() => (setMenu(null), variant(menu.id))} title="Fork this chat into a variant of the icon">
            Variant
          </button>
          <button type="button" role="menuitem" className="danger" onClick={() => (setMenu(null), remove(menu.id))}>
            Delete
          </button>
        </div>
      )}
      {error && (
        <div className="toast" role="alert" onClick={() => setError(null)}>
          {error}
        </div>
      )}
      {showSettings && <Settings settings={settings} onClose={() => setShowSettings(false)} />}
    </div>
  );
}

createRoot(document.getElementById("root") as HTMLElement).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
