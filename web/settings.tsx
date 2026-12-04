import { ExternalLinkIcon, LogOutIcon, SparklesIcon } from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { api } from "./live";

type Account = { signedIn: boolean; email: string | null; login: string | null };
type SettingsData = { account: Account; model: string | null; thinking: string; shared: boolean };

export function useSettings() {
  const [data, setData] = useState<SettingsData | null>(null);
  const reload = () => api<SettingsData>("/api/settings").then(setData);
  useEffect(() => void reload(), []);
  /** Ready to design: signed in, or the shared dev model. */
  const ready = !!data && (data.account.signedIn || data.shared);
  return { loaded: data !== null, ready, data, reload };
}

/** OpenAI's mark, so the button reads as "Sign in with ChatGPT" at a glance. */
const OpenAIMark = () => (
  <svg viewBox="0 0 24 24" className="size-4" fill="currentColor" aria-hidden="true">
    <path d="M22.28 9.82a5.98 5.98 0 0 0-.52-4.91 6.05 6.05 0 0 0-6.51-2.9A6.07 6.07 0 0 0 4.98 4.18a5.98 5.98 0 0 0-4 2.9 6.05 6.05 0 0 0 .75 7.1 5.98 5.98 0 0 0 .51 4.91 6.05 6.05 0 0 0 6.52 2.9A5.98 5.98 0 0 0 13.26 24a6.06 6.06 0 0 0 5.77-4.21 5.99 5.99 0 0 0 4-2.9 6.06 6.06 0 0 0-.75-7.07zm-9.02 12.61a4.48 4.48 0 0 1-2.88-1.04l.14-.08 4.78-2.76a.8.8 0 0 0 .39-.68v-6.74l2.02 1.17a.07.07 0 0 1 .04.05v5.58a4.5 4.5 0 0 1-4.49 4.5zm-9.66-4.13a4.47 4.47 0 0 1-.53-3.01l.14.09 4.78 2.76a.77.77 0 0 0 .78 0l5.84-3.37v2.33a.08.08 0 0 1-.03.06l-4.84 2.79a4.5 4.5 0 0 1-6.14-1.65zM2.34 7.9a4.49 4.49 0 0 1 2.37-1.97v5.68a.77.77 0 0 0 .39.68l5.81 3.35-2.02 1.17a.08.08 0 0 1-.07 0l-4.83-2.79A4.5 4.5 0 0 1 2.34 7.87zm16.6 3.86-5.83-3.39 2.02-1.16a.08.08 0 0 1 .07 0l4.83 2.79a4.49 4.49 0 0 1-.68 8.1v-5.68a.79.79 0 0 0-.41-.66zm2.01-3.02-.14-.09-4.77-2.78a.78.78 0 0 0-.79 0L9.41 9.23V6.9a.07.07 0 0 1 .03-.06l4.83-2.79a4.5 4.5 0 0 1 6.68 4.66zM8.31 12.86l-2.02-1.16a.08.08 0 0 1-.04-.06V6.07a4.5 4.5 0 0 1 7.38-3.45l-.14.08-4.78 2.76a.8.8 0 0 0-.39.68zm1.1-2.37 2.6-1.5 2.6 1.5v3l-2.6 1.5-2.6-1.5z" />
  </svg>
);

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
      <div className="flex items-center gap-3 rounded-xl border bg-muted/40 p-3">
        <span className="grid size-8 place-items-center rounded-full bg-foreground text-background">
          <OpenAIMark />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-muted-foreground text-xs">Signed in as</p>
          <p className="truncate font-medium text-sm">{account.email ?? "your ChatGPT account"}</p>
        </div>
        <Button variant="ghost" size="sm" onClick={signOut} disabled={busy}>
          <LogOutIcon /> Sign out
        </Button>
      </div>
    );
  return (
    <div className="space-y-3">
      {!authUrl ? (
        <Button className="h-11 w-full rounded-xl bg-foreground text-background hover:bg-foreground/90" onClick={start} disabled={busy}>
          <OpenAIMark /> Sign in with ChatGPT
        </Button>
      ) : (
        <ol className="space-y-3 text-sm">
          <li className="flex gap-3">
            <span className="grid size-5 shrink-0 place-items-center rounded-full bg-primary/15 font-medium text-primary text-xs">1</span>
            <a href={authUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-medium text-primary underline-offset-3 hover:underline">
              Open ChatGPT sign-in <ExternalLinkIcon className="size-3.5" />
            </a>
            <span className="text-muted-foreground">and approve.</span>
          </li>
          <li className="flex gap-3">
            <span className="grid size-5 shrink-0 place-items-center rounded-full bg-primary/15 font-medium text-primary text-xs">2</span>
            <span className="text-muted-foreground">You land on a page that doesn't load. Copy its whole address and paste it here.</span>
          </li>
          <li className="flex gap-2">
            <Input value={pasted} onChange={(e) => setPasted(e.target.value)} placeholder="http://127.0.0.1:1455/auth/callback?…" aria-label="Address after sign-in" className="font-mono text-xs" />
            <Button onClick={finish} disabled={busy || !pasted.trim()}>
              Connect
            </Button>
          </li>
        </ol>
      )}
      {error && <p className="text-destructive text-sm">{error}</p>}
    </div>
  );
}

export function Settings({ settings, open, onOpenChange }: { settings: ReturnType<typeof useSettings>; open: boolean; onOpenChange: (open: boolean) => void }) {
  const data = settings.data;
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="gap-5 rounded-2xl sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Account</DialogTitle>
          <DialogDescription>Your ChatGPT account is your anyicon account: your icons follow it to any browser.</DialogDescription>
        </DialogHeader>
        {data && <ChatGPT account={data.account} />}
        {data?.model && (
          <p className="flex items-center gap-2 border-t pt-4 text-muted-foreground text-xs">
            <SparklesIcon className="size-3.5 text-primary" />
            <span>
              Designs with <span className="font-medium text-foreground">{data.model}</span>, {data.thinking} thinking.
            </span>
          </p>
        )}
      </DialogContent>
    </Dialog>
  );
}
