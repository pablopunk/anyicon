import { useEffect, useState } from "react";
import { api } from "./live";

type ModelRef = { provider: string; modelId: string };
type SettingsValue = { model?: ModelRef; thinkingLevel?: string };
type ModelOption = ModelRef & { name: string; images: boolean; reasoning: boolean };
type Account = { signedIn: boolean; email: string | null; login: string | null };
type SettingsData = { settings: SettingsValue; models: ModelOption[]; account: Account };

export function useSettings() {
  const [data, setData] = useState<SettingsData | null>(null);
  const reload = () => api<SettingsData>("/api/settings").then(setData);
  useEffect(() => void reload(), []);
  return { loaded: data !== null, value: data?.settings ?? {}, data, reload };
}

const key = (m: ModelRef) => `${m.provider}/${m.modelId}`;

/** Sign in with ChatGPT. OpenAI sends the browser back to 127.0.0.1, which doesn't load here, so the person pastes that address. */
function ChatGPT({ account }: { account: Account }) {
  const [authUrl, setAuthUrl] = useState(account.login);
  const [pasted, setPasted] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const act = (work: () => Promise<void>) => async () => {
    setBusy(true);
    setError(null);
    try {
      await work();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const start = act(async () => setAuthUrl((await api<{ authUrl: string }>("/api/login", "POST")).authUrl));
  const finish = act(async () => {
    try {
      await api("/api/login", "PUT", { url: pasted });
    } finally {
      setAuthUrl(null); // a failed paste ends that sign-in; the next one starts fresh
      setPasted("");
    }
    location.reload(); // the library is the account's now
  });
  const signOut = act(async () => {
    await api("/api/login", "DELETE");
    location.reload();
  });

  if (account.signedIn)
    return (
      <div className="account">
        <span>Signed in as {account.email ?? "your ChatGPT account"}</span>
        <button type="button" className="btn ghost small" onClick={signOut} disabled={busy}>
          Sign out
        </button>
      </div>
    );
  return (
    <>
      {!authUrl ? (
        <button type="button" className="btn primary" onClick={start} disabled={busy}>
          Sign in with ChatGPT
        </button>
      ) : (
        <>
          <p className="muted">
            1. <a href={authUrl} target="_blank" rel="noreferrer">Open ChatGPT sign-in</a> and approve.
            <br />
            2. You land on a page that doesn't load. Copy its whole address and paste it here.
          </p>
          <div className="key-row">
            <input value={pasted} onChange={(e) => setPasted(e.target.value)} placeholder="http://127.0.0.1:1455/auth/callback?…" aria-label="Address after sign-in" />
            <button type="button" className="btn primary" onClick={finish} disabled={busy || !pasted.trim()}>
              Connect
            </button>
          </div>
        </>
      )}
      {error && <p className="tool-error">{error}</p>}
    </>
  );
}

export function Settings({ settings, onClose }: { settings: ReturnType<typeof useSettings>; onClose: () => void }) {
  const data = settings.data;
  const current = settings.value.model;

  async function choose(value: string) {
    const model = data?.models.find((m) => key(m) === value);
    if (!model) return;
    await api("/api/settings", "PUT", { model: { provider: model.provider, modelId: model.modelId } });
    await settings.reload();
  }

  const models = [...(data?.models ?? [])].sort((a, b) => Number(b.images) - Number(a.images) || a.name.localeCompare(b.name));
  return (
    <div className="overlay" onClick={onClose}>
      <dialog open className="settings" onClick={(e) => e.stopPropagation()} aria-label="Settings">
        <header className="dialog-header">
          <h2>Settings</h2>
        </header>
        <fieldset>
          <legend>Account</legend>
          <p className="muted">Your ChatGPT account is your anyicon account: your icons and settings follow it to any browser.</p>
          {data && <ChatGPT account={data.account} />}
        </fieldset>
        <label>
          Model
          <select value={current ? key(current) : ""} onChange={(e) => void choose(e.target.value)} disabled={!models.length}>
            <option value="" disabled>
              {models.length ? "Choose a model" : "Sign in first"}
            </option>
            {models.map((m) => (
              <option key={key(m)} value={key(m)}>
                {m.name}
                {m.images ? "" : " (can't see previews)"}
              </option>
            ))}
          </select>
        </label>
        <p className="muted">The AI judges the icon from rendered previews, so pick a model that reads images.</p>
        <label>
          Thinking
          <select
            value={settings.value.thinkingLevel ?? ""}
            onChange={(e) => void api("/api/settings", "PUT", { thinkingLevel: e.target.value || undefined }).then(settings.reload)}
          >
            <option value="">Model default</option>
            {["minimal", "low", "medium", "high"].map((level) => (
              <option key={level}>{level}</option>
            ))}
          </select>
        </label>
        <div className="dialog-actions">
          <button type="button" className="btn" onClick={onClose}>
            Done
          </button>
        </div>
      </dialog>
    </div>
  );
}
