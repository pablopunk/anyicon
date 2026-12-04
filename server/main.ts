/** anyicon: one local process holding the agent, serving the web app on localhost. */
import { createServer } from "node:http";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { WebSocketServer } from "ws";
import { createAnalytics } from "./analytics";
import { createApi } from "./api";
import { BACKGROUND, createAppModels, FileCredentialStore, homeDir, openAnyiconHarness } from "./harness";
import { installFaux } from "./faux";
import { createIcons } from "./icons";
import { exportTarget } from "./tools";
import { createUsers } from "./users";

const home = homeDir();
const port = Number(process.env.PORT ?? 5323);
const host = process.env.HOST ?? "127.0.0.1";
const credentials = new FileCredentialStore(join(home, "credentials.json"));
const models = createAppModels(credentials);
exportTarget.dir = join(home, "exports");
const shared = process.env.ANYICON_FAUX ? installFaux(models) : undefined;
const users = createUsers(home, models, credentials);
await users.restore();

const harness = await openAnyiconHarness({ home, models });
const icons = createIcons(harness);
await icons.ensureLibrary();

const analytics = createAnalytics({ url: process.env.UMAMI_URL, website: process.env.UMAMI_WEBSITE_ID });
const api = createApi({ icons, models, users, shared, analytics, webRoot: fileURLToPath(new URL("../dist", import.meta.url)) });
const server = createServer((request, response) => void api.handle(request, response));
const sockets = new WebSocketServer({ server, path: "/api/live" });
sockets.on("connection", (socket, request) => void api.live(socket, request));

server.listen(port, host, () =>
  console.log(`anyicon on http://${host}:${port} (data in ${home})${analytics.enabled ? `, analytics to ${process.env.UMAMI_URL}` : ""}`),
);

harness.closed.then((end) => {
  if (end.reason === "failed") {
    console.error("anyicon: the harness failed", end.error);
    process.exit(1);
  }
});
for (const signal of ["SIGINT", "SIGTERM"] as const)
  process.on(signal, () => {
    server.close();
    void harness.close(BACKGROUND).finally(() => process.exit(0));
  });
