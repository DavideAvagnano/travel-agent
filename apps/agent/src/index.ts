// Entry point. Bun serves the default export (fetch + port).

import { createServer } from "./http/server.ts";
import { config } from "./config.ts";
import { log } from "./logger.ts";

const app = createServer();

log("info", "server.start", { port: config.port, model: config.model });

export default {
  port: config.port,
  fetch: app.fetch,
};
