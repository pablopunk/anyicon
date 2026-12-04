# anyicon — plan

Make app icons by chatting with an AI. The page is a chat, a live preview and an export button. The AI holds
every control through tools.

## Decisions

- **One conversation = one icon.** The sidebar lists conversations as icon thumbnails: that is the library.
  Opening one continues its chat with the icon loaded. Forking a conversation makes a variant of the icon.
- **Everything is local.** One Node process on `localhost` holds the agent and a SQLite file under
  `~/.anyicon` (override with `ANYICON_HOME`). No accounts, no server-side storage beyond that folder.
- **Pi Durable is the harness** (`@earendil-works/pi-durable` 1.3.0), hosted the way tau's `packages/core`
  does it: one `openAgentHarness()` that is the only place a Harness opens, a registry of extensions, app
  state in `defineDoc` documents committed with the transcript, `conversation.watch()` ops pushed to the
  browser over one WebSocket and applied there with `applyImmutable`. Crash recovery is `harness.resume()`.
- **Instant switching, stale-while-revalidate.** The browser keeps the last view and icon of recent conversations
  (in memory, LRU) and prefetches `/api/icons/:id/snapshot` on hover, so an open shows at once; the server's
  snapshot then replaces it. Each open carries a `sub` number the server echoes; the browser drops other numbers
  and applies ops only on its own subscription's snapshot, never on cached data.
- **No hardcoded models, no API keys; ChatGPT is the account.** People sign in with ChatGPT (pi-ai's OpenAI
  OAuth, pasting the 127.0.0.1 callback address back). The token's `sub` names the account; a session cookie
  binds each browser to one (`sessions.json`). An account's sign-in is its own provider, `chatgpt-<account>`, a
  copy of pi-ai's OpenAI provider, so `credentials.json` (0600) keys accounts apart and a turn runs on its
  sender's subscription. Library items carry an `owner`; the API and the live socket only serve the owner's.
  The settings dialog lists `models.getAvailable()` for that provider; the choice goes to
  `users/<account>/settings.json`.
- **Analytics without a tracker.** Umami (self-hosted) gets page views through anyicon's own `/api/seen` and
  actions from the server where they happen (`server/analytics.ts`), so ad blockers have nothing to block. Visitors
  are Umami sessions by address and browser; signed-in ones carry the hashed account id, never an email. Off unless
  `UMAMI_URL` and `UMAMI_WEBSITE_ID` are set.
- **One geometry, every output.** The icon is a JSON document. A pure TypeScript module (`src/icon`) turns it
  into SVG; the server rasterizes that SVG with resvg. The browser preview, the model's previews and every
  exported file come from the same function, so nothing drifts. Vector first, raster from it.

## Architecture

```
src/icon/        pure, shared by server and browser
  model.ts       Icon document type, defaults, validation
  geometry.ts    outlines (corners, edge angles), crossings, row fill, lines, mirror, fit
  render.ts      iconSvg(icon, target) → SVG string: mark / small mark / tile / template
  styles/        style registry; each style renders the mark and brings its own skill
    dotted.ts    marks made only of dots on a grid
    emblem.ts    the outlines as one solid body: rim, shadow, gradient, dot texture inside
server/
  main.ts        http + ws server, serves the built web app
  harness.ts     openAgentHarness(), models, settings, credentials (tau's open.ts pattern)
  docs.ts        IconDoc (conversation, rewindable, fork asOf) + LibraryDoc (session)
  tools/*.ts     the AI's toolset (one extension)
  skills.ts      read_skill tool + skills prompt section
  raster.ts      SVG → PNG (resvg), PNG compose/upscale, contact sheets for the model
  export.ts      the export matrix → zip (fflate), .icns/.ico encoders
  icons.ts       conversations as icons: create, fork (variant), send, stop, delete
  users.ts       sessions, ChatGPT accounts and sign-in, per-account settings
  api.ts         REST + live socket
  faux.ts        ANYICON_FAUX=1: a scripted model for trying and testing without a provider
web/             React + Vite: sidebar library, chat, preview, export, settings dialog
skills/          markdown skills the model reads on demand
```

### Conversation lifecycle
- `POST /api/icons` creates an ownerless conversation; `init` writes the IconDoc and a LibraryDoc entry in the
  same commit (tau's `conversation-start.ts` pattern).
- Messages go in with `submit({ type: "input", requestId })` so a retry never sends twice.
- Variant: `conversation.fork(entryId)`; IconDoc is `fork: "asOf"`, so a fork made from an older message
  starts with the icon as it was there.
- The browser watches the open conversation (`watch()` ops) and the library (`watchDoc(LibraryDoc)`), and the
  open icon (`watchDoc(IconDoc)`).

## Icon document

```ts
{
  name, style: "dotted", box: 32,                    // design units = physical px of 16 pt @2x
  grid: { pitch, slant, x, y }, dot,                 // dot = full dot diameter
  shapes: [{ id, op: "add" | "cut", corners: [{x,y}] }],
  dots: [{ x, y, r, color? }],                       // the mark, what is drawn; color overrides the mark color
  small?: { box, grid, dot, dots },                  // simplified mark for small sizes
  colors: { mark, accent, template },
  finish: "flat" | "gradient" | "glass" | "glow" | "fade" | "halftone",
  tile: { shape, background, glow, rim, cornerDots, scale },
  angles: [number],                                  // remembered edge angles for snapping lines
  past: [...]                                        // bounded undo stack
}
```

Styles plug in through `src/icon/styles`: a style has an id, defaults, a mark renderer and a skill file.
"dotted" is the first one.

## Tools

| Tool | What it does |
| --- | --- |
| `get_icon` | The icon as text: grid, shapes with edge angles, dots per row, smallest dot and gap in px at 16/32, centering; optionally every dot with its index |
| `set_style` | choose the style (only "dotted" for now) |
| `set_grid` | box, pitch, slant (or `slant_angle`, the left edge angle), origin, dot size; `reflow` moves dots with the grid |
| `set_outline` | define/replace a shape from corners, edge steps (`{angle,length}`, `{angle,x}`, `{angle,y}`), ellipse or regular polygon; `op` add/cut |
| `remove_shape` | drop a shape |
| `fill` | fill the shapes row by row, edge to edge (rule 2), replacing the dots |
| `add_dots` / `remove_dots` / `edit_dots` | hand edits: add, remove (all, indices, rect, near a point, ring, shape), move and resize, with optional snap |
| `paint_dots` | give selected dots their own color (or back to the mark color); refills and the small mark keep painted colors |
| `add_line` | a row of dots from a point at a given angle and length, snapped to known angles and grid rows |
| `mirror` | mirror dots and shapes left/right or top/bottom, flip or symmetric copy |
| `center` | center the mark, optionally fit it to a share of the box |
| `trace_artwork` | turn any SVG artwork into grid dots by alpha coverage (`dotsFromArtwork`) |
| `make_small` | the simplified mark: same outline and angles in a smaller box (fewer, larger dots) |
| `set_colors` | mark, accent and template colors |
| `set_finish` | style finish (flat, gradient, glass, glow, fade, halftone) |
| `set_tile` | background tile: shape, colors/gradient, glow, rim, corner dot field, mark scale |
| `rename` | icon name (also the library title) |
| `undo` | step back |
| `preview` | PNGs the model sees: menu bar glyph at 16/18 pt (or chosen sizes) @1x/@2x in true pixels on light and dark bars, template and colored; app tile at 16–256 on light and dark; construction view with grid and outlines |
| `export` | build the zip; returns its link |
| `read_skill` | load a skill's full text |

## Skills

- `dotted-icons`: the design rules learned on Nevermind's dotted bolt (outlines, row fill, slant, real pixel
  grid, small mark, dots only, menu bar, app icon) with the bolt as a worked example.
- `platform-icons`: per-platform requirements: macOS, Windows, iOS, Android adaptive, PWA/maskable, favicon,
  menu bar/tray templates.
- `app-tile`: how to build the tile behind the mark (glass look, corner dots, small-size behavior).

## Storage

`~/.anyicon/`: `anyicon.sqlite` (Pi Durable: transcripts, IconDoc, LibraryDoc), `credentials.json` (sign-ins),
`sessions.json`, `users/<account>/` (settings, profile), `device-id` (this installation, for OpenAI), `exports/` (built zips, cache only).

## Export matrix (one zip)

| Folder | Files |
| --- | --- |
| `macos/` | `AppIcon.icns` (16, 32, 64, 128, 256, 512, 1024 incl. @2x), `AppIcon.iconset/` PNGs |
| `windows/` | `app.ico` (16, 24, 32, 48, 64, 256), PNGs |
| `ios/AppIcon.appiconset/` | 1024 single-size + legacy sizes, opaque square, `Contents.json` |
| `android/` | `mipmap-*/ic_launcher.png` + `ic_launcher_round.png`, adaptive `ic_launcher_foreground.png` / `_background.png` / `_monochrome.png` at 108 dp densities, `mipmap-anydpi-v26/ic_launcher.xml`, `playstore-512.png` |
| `web/` | `favicon.ico` (16, 32, 48), `favicon.svg`, `favicon-16/32.png`, `apple-touch-icon.png`, `icon-192/512.png`, `maskable-192/512.png`, `manifest.webmanifest` |
| `menubar/` | macOS template `IconTemplate.png` / `@2x` (black), white, colored at 16 pt and 18 pt @1x/@2x; Windows tray `.ico`; Linux tray 22/24 PNG |
| `source/` | `mark.svg`, `mark-small.svg`, `tile.svg`, `icon.json` |

## Not now
Accounts, sync, remote nodes, more styles than "dotted", image uploads into chat.
