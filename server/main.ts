/** anyicon: one local process holding the agent, serving the web app on localhost. */
import { createServer } from "node:http";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { WebSocketServer } from "ws";
import { createApi } from "./api";
import { BACKGROUND, createAppModels, FileCredentialStore, homeDir, openAnyiconHarness, settingsStore } from "./harness";
import { installFaux } from "./faux";
import { createIcons } from "./icons";
import { exportTarget } from "./tools";

const home = homeDir();
const port = Number(process.env.PORT ?? 5323);
const host = process.env.HOST ?? "127.0.0.1";
const credentials = new FileCredentialStore(join(home, "credentials.json"));
const models = createAppModels(credentials);
const settings = settingsStore(home);
exportTarget.dir = join(home, "exports");
if (process.env.ANYICON_FAUX) {
  const model = installFaux(models);
  if (!(await settings.read()).model) await settings.write({ model });
}

const harness = await openAnyiconHarness({ home, models });
const icons = createIcons(harness, settings.read);
await icons.ensureLibrary();

const api = createApi({ icons, models, credentials, settings, webRoot: fileURLToPath(new URL("../dist", import.meta.url)) });
const server = createServer((request, response) => void api.handle(request, response));
const sockets = new WebSocketServer({ server, path: "/api/live" });
sockets.on("connection", (socket) => void api.live(socket));

server.listen(port, host, () => console.log(`anyicon on http://${host}:${port} (data in ${home})`));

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
