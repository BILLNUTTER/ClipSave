// Test the downloader on its own, without the website:  npm run try -- <link>
import "dotenv/config";
import { download, friendlyError } from "../src/downloader/download.js";

const url = process.argv[2];
if (!url) {
  console.error("Usage: npm run try -- <link>");
  process.exit(1);
}

try {
  const result = await download(url, { outDir: "try-output", log: (m) => console.log(m) });
  console.log(`\nWorked via ${result.source}:`);
  for (const f of result.files) console.log(`  ${f.path}  (${(f.size / 1048576).toFixed(2)} MB)`);
} catch (err) {
  console.error("\nFailed.");
  console.error("What the user would see:", friendlyError(err));
  console.error("Full reason:", err.message);
  process.exit(2);
}
