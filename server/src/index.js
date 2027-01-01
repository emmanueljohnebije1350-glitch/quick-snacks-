// Starts the Quick Snacks server: the API under /api and the built website (web/dist) for everything else.
import { openDb } from "./db.js";
import { seed } from "./seed.js";
import { createApp } from "./app.js";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
if (process.argv.includes("--demo")) process.env.SEED_DEMO = "1";
const db = openDb();
seed(db);
const app = createApp({ db, webDir: process.env.WEB_DIR || resolve(here, "../../web/dist") });
const port = Number(process.env.PORT || 5180);
const host = process.env.HOST || "127.0.0.1";
app.listen(port, host, () => console.log(`Quick Snacks on http://${host}:${port}`));

// clear expired sign-ins once a day
setInterval(() => db.prepare("DELETE FROM sessions WHERE expires_at < ?").run(new Date().toISOString()), 864e5).unref();
