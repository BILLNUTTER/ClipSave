import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

/**
 * Writes a stand-in "yt-dlp" (a small Node script) that behaves like TikTok
 * does for a plain client: it answers HTTP 403 unless it is run with
 * --impersonate. `targets` is what --list-impersonate-targets prints.
 * Records every call's arguments in calls.json next to the script.
 */
export async function writeFakeYtDlp({ targets }) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "clipsave-fake-"));
  const file = path.join(dir, "yt-dlp");
  const script = `#!/usr/bin/env node
const fs = require("fs");
const a = process.argv.slice(2);
const log = ${JSON.stringify(path.join(dir, "calls.json"))};
let calls = []; try { calls = JSON.parse(fs.readFileSync(log, "utf8")); } catch {}
calls.push(a); fs.writeFileSync(log, JSON.stringify(calls));

if (a.includes("--help")) { console.log("--js-runtimes\\n--remote-components\\n--impersonate CLIENT"); process.exit(0); }
if (a.includes("--list-impersonate-targets")) { console.log(${JSON.stringify(targets)}); process.exit(0); }
if (!a.includes("--impersonate")) {
  console.error("ERROR: [TikTok] 7673120266775629076: Unable to download webpage: HTTP Error 403: Forbidden");
  process.exit(1);
}
const out = a[a.indexOf("--output") + 1]
  .replace("%(autonumber)s", "00001").replace("%(id).60s", "7673120266775629076").replace("%(ext)s", "mp4");
fs.writeFileSync(out, Buffer.from("00000018667479706d703432", "hex"));
`;
  await fs.writeFile(file, script, { mode: 0o755 });
  return { file, dir, calls: async () => {
      try {
        return JSON.parse(await fs.readFile(path.join(dir, "calls.json"), "utf8"));
      } catch {
        return [];
      }
    },
  };
}
