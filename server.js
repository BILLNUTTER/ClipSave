import "dotenv/config"; // must stay first: the downloader reads CLIPSAVE_* at import time
import { loadConfig } from "./src/config.js";
import { connectDb, disconnectDb } from "./src/db.js";
import { createApp } from "./src/app.js";
import { warmUp } from "./src/downloader/ytdlp.js";

let cfg;
try {
  cfg = loadConfig();
} catch (err) {
  console.error(err.message);
  process.exit(1);
}

try {
  await connectDb(cfg.mongoUri);
  console.log("MongoDB connected.");
} catch (err) {
  console.error("Could not connect to MongoDB:", err.message);
  process.exit(1);
}

const app = createApp(cfg);
await app.locals.jobs.start();

// Get yt-dlp from GitHub and run its one-off checks now, so the first visitor doesn't wait for them.
warmUp((msg) => console.log(`[yt-dlp] ${msg}`))
  .then((r) =>
    console.log(`[yt-dlp] ready. Browser mode: ${r.browserMode ? "yes" : "no"}. ffmpeg: ${r.ffmpeg ? "yes" : "NOT FOUND (no MP3 or stream merging)"}.`)
  )
  .catch((err) => console.error("[yt-dlp] setup failed (will retry on first download):", err.message));

const server = app.listen(cfg.port, () => {
  console.log(`ClipSave v0.3.1 listening on http://localhost:${cfg.port}`);
  console.log(`Admin sign-in: /?${cfg.adminParams[0]}=${cfg.adminTrigger}`);
  console.log(cfg.requireAccounts ? "Accounts: required (sign-up / log-in on)" : "Accounts: off (open access)");
});

async function shutdown(signal) {
  console.log(`${signal} received, shutting down...`);
  server.close();
  await app.locals.jobs.stop();
  await disconnectDb();
  process.exit(0);
}
process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));
