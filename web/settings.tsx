import { useEffect, useState } from "react";
import { api } from "./live";

type ModelRef = { provider: string; modelId: string };
type SettingsValue = { model?: ModelRef; thinkingLevel?: string };
type ModelOption = ModelRef & { name: string; images: boolean; reasoning: boolean };
type Provider = { id: string; name: string; configured: boolean };
type SettingsData = { settings: SettingsValue; models: ModelOption[]; providers: Provider[] };

export function useSettings() {
  const [data, setData] = useState<SettingsData | null>(null);
  const reload = () => api<SettingsData>("/api/settings").then(setData);
  useEffect(() => void reload(), []);
  return { loaded: data !== null, value: data?.settings ?? {}, data, reload };
}

const key = (m: ModelRef) => `${m.provider}/${m.modelId}`;

export function Settings({ settings, onClose }: { settings: ReturnType<typeof useSettings>; onClose: () => void }) {
  const data = settings.data;
  const [provider, setProvider] = useState("");
  const [apiKey, setApiKey] = useState("");
  const [error, setError] = useState<string | null>(null);
  const current = settings.value.model;

  async function choose(value: string) {
    const model = data?.models.find((m) => key(m) === value);
    if (!model) return;
    await api("/api/settings", "PUT", { model: { provider: model.provider, modelId: model.modelId } });
    await settings.reload();
  }

  async function saveKey() {
    setError(null);
    try {
      await api("/api/keys", "PUT", { provider, key: apiKey });
      setApiKey("");
      await settings.reload();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  const models = [...(data?.models ?? [])].sort((a, b) => Number(b.images) - Number(a.images) || key(a).localeCompare(key(b)));
  return (
    <div className="overlay" onClick={onClose}>
      <dialog open className="settings" onClick={(e) => e.stopPropagation()} aria-label="Settings">
        <header className="dialog-header">
          <h2>Settings</h2>
        </header>
        <label>
          Model
          <select value={current ? key(current) : ""} onChange={(e) => void choose(e.target.value)}>
            <option value="" disabled>
              {models.length ? "Choose a model" : "Add a provider key below"}
            </option>
            {models.map((m) => (
              <option key={key(m)} value={key(m)}>
                {m.name} — {m.provider}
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
        <fieldset>
          <legend>Provider key</legend>
          <p className="muted">Keys from your environment are used automatically. Keys saved here stay in ~/.anyicon/credentials.json.</p>
          <div className="key-row">
            <select value={provider} onChange={(e) => setProvider(e.target.value)} aria-label="Provider">
              <option value="">Provider</option>
              {data?.providers.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                  {p.configured ? " ✓" : ""}
                </option>
              ))}
            </select>
            <input type="password" value={apiKey} onChange={(e) => setApiKey(e.target.value)} placeholder="API key" aria-label="API key" />
            <button type="button" className="btn" onClick={() => void saveKey()} disabled={!provider}>
              {apiKey ? "Save" : "Remove"}
            </button>
          </div>
          {error && <p className="tool-error">{error}</p>}
        </fieldset>
        <div className="dialog-actions">
          <button type="button" className="btn primary" onClick={onClose}>
            Done
          </button>
        </div>
      </dialog>
    </div>
  );
}
