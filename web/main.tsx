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
    if (settings.loaded && !settings.value.model) setShowSettings(true);
  }, [settings.loaded, settings.value.model]);

  const run = (work: () => Promise<unknown>) => () => {
    setError(null);
    work().catch((e: Error) => setError(e.message));
  };
  const create = run(async () => go((await api<{ id: number }>("/api/icons", "POST")).id));
  const variant = (entryId?: number) =>
    run(async () => go((await api<{ id: number }>(`/api/icons/${id}/fork`, "POST", { entryId })).id))();
  const remove = run(async () => {
    if (id === null || !confirm("Delete this icon?")) return;
    await api(`/api/icons/${id}`, "DELETE");
    go(null);
  });

  const open = live.library?.find((item) => item.id === id);
  return (
    <div className="app">
      <nav className="library" aria-label="Icons">
        <button type="button" className="new" onClick={create} title="New icon">
          +
        </button>
        <ul>
          {live.library?.map((item) => (
            <li key={item.id}>
              <a href={`#/icon/${item.id}`} aria-current={item.id === id} title={item.title}>
                {item.icon && item.icon.dots.length > 0 ? <IconImage icon={item.icon} size={44} /> : <span className="empty" />}
                <span className="name">{item.title}</span>
              </a>
            </li>
          ))}
        </ul>
        <button type="button" className="gear" onClick={() => setShowSettings(true)} title="Settings">
          ⚙
        </button>
      </nav>
      {id === null || !open ? (
        <main className="welcome">
          <h1>anyicon</h1>
          <p>Describe an icon and design it together with the AI. Each chat is one icon.</p>
          <button type="button" className="primary" onClick={create}>
            New icon
          </button>
          {live.library === null && <p className="muted">Connecting…</p>}
        </main>
      ) : (
        <>
          <Chat id={id} live={live} onBranch={(entryId) => variant(entryId)} />
          <Preview icon={live.icon} id={id} onVariant={() => variant()} onDelete={remove} />
        </>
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
