<img src="assets/icon.svg" width="64" height="64" alt="">

# anyicon

Make app icons by chatting with an AI. The page is a chat, a live preview and an export button; the AI holds every
control through its tools. Each conversation is one icon, and the sidebar of conversations is your icon library.
Everything stays on your machine.

## Run

```sh
mise install
mise exec -- pnpm install
mise exec -- pnpm build      # the web app
mise exec -- pnpm start      # http://localhost:5323
```

Open the settings (⚙), pick a model and, if your provider key is not in the environment (`OPENAI_API_KEY`,
`ANTHROPIC_API_KEY`, `OPENROUTER_API_KEY`, …), paste it there. Pick a model that reads images: the AI judges the icon
from rendered previews.

- `pnpm dev`: server with reload plus Vite on http://localhost:5173.
- `ANYICON_FAUX=1 pnpm start`: a scripted model that builds a dotted bolt with the real tools; no provider needed.
- `ANYICON_HOME`: where data lives (default `~/.anyicon`). `PORT`: server port (default 5323).
- `pnpm test`, `pnpm typecheck`.

## What you get

**Export** builds one zip: macOS `.icns` + `.iconset`, Windows `.ico`, iOS `AppIcon.appiconset` (with dark and tinted),
Android legacy + adaptive layers (foreground, background, monochrome), favicons, PWA and maskable icons with a
manifest, menu bar / tray templates (black, white, colored, @1x/@2x), and the source SVG and JSON.

**Variant** forks the conversation: the copy keeps the chat and the icon and goes its own way. Hover an AI reply and
choose "variant from here" to branch from an earlier state of the icon.

## How it works

See [PLAN.md](PLAN.md). In short: [Pi Durable](https://earendil.com/posts/pi-durable/) runs the agent (crash recovery,
many conversations, forks = icon variants) on SQLite; one pure TypeScript renderer (`src/icon`) turns the icon document
into SVG for the browser, the model's previews and every exported file; resvg rasterizes it. The AI's rules live in
`skills/`.

## Container

```sh
podman build -t anyicon -f Containerfile .
podman run -d -p 5323:5323 -v anyicon-data:/data anyicon
```

Everything lives in `/data` (chats, icons, settings, saved keys), so keep it on a volume. Provider keys can also come
in as environment variables (`-e ANTHROPIC_API_KEY=…`). The app has no login: keep it on your LAN or behind a proxy
with auth.

On Proxmox VE 9.1+, save the image with `podman save --format oci-archive -o anyicon.tar anyicon`, upload it as a
container template, create the container from it, and add a mount point at `/data`.
