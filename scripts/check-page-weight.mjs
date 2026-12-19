import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { gzipSync } from "node:zlib";

// Gzip bytes, about 10% above the build in December 2026 (first load 119,401; all 1,770,836).
// "first load" is the JS and CSS index.html pulls in; "all" adds the lazy model and OCR chunks.
const budgets = { "first load": 131_000, all: 1_950_000 };

const dist = process.argv[2] ?? "dist";
const files = readdirSync(dist, { recursive: true }).map((path) => join(dist, path));
const index = files.find((path) => path.endsWith("index.html"));
if (!index) throw new Error(`${dist}: no index.html`);
const html = readFileSync(index, "utf8");

const assets = files.filter((path) => /\.(js|css)$/.test(path));
const size = (paths) => paths.reduce((sum, path) => sum + gzipSync(readFileSync(path)).length, 0);
const sizes = {
  "first load": size(assets.filter((path) => html.includes(`/${relative(dirname(index), path)}"`))),
  all: size(assets),
};

let over = false;
for (const [name, bytes] of Object.entries(sizes)) {
  console.log(`${name}: ${bytes} of ${budgets[name]} gzip bytes`);
  if (bytes > budgets[name]) over = true;
}
if (over) {
  console.error(
    "Page weight is over budget: trim the bundle or raise the budget in scripts/check-page-weight.mjs.",
  );
  process.exit(1);
}
