import { readdir } from "node:fs/promises";
import { relative, resolve } from "node:path";

const [site, dist = "dist", mode] = process.argv.slice(2);
if (!site) throw new Error("usage: node scripts/smoke-deployment.mjs <site URL> [dist] [preview]");

const base = new URL(site.endsWith("/") ? site : `${site}/`);

// A fresh deployment can answer 404 or 5xx for a few seconds while it propagates.
const ATTEMPTS = 4;
const RETRY_DELAY_MS = 5_000;
// The ONNX runtime's .wasm is about 14 MB.
const FETCH_TIMEOUT_MS = 30_000;

async function fetchWithRetry(url) {
  for (let attempt = 1; ; attempt++) {
    try {
      const response = await fetch(url, {
        redirect: "follow",
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      });
      if (response.ok || attempt === ATTEMPTS) return response;
      await response.body?.cancel();
    } catch (error) {
      if (attempt === ATTEMPTS) throw new Error(`${url}: ${error.message}`, { cause: error });
    }
    await new Promise((resolve) => setTimeout(resolve, RETRY_DELAY_MS));
  }
}

async function check(url, expectedHeader) {
  const response = await fetchWithRetry(url);
  if (!response.ok) throw new Error(`${url}: ${response.status}`);
  // WebAssembly.instantiateStreaming rejects any other type.
  const type = response.headers.get("content-type") ?? "";
  if (url.pathname.endsWith(".wasm") && !type.startsWith("application/wasm")) {
    throw new Error(`${url}: served as ${type || "no content type"}, not application/wasm`);
  }
  if (expectedHeader && !response.headers.get("x-robots-tag")?.includes(expectedHeader)) {
    throw new Error(`${url}: missing X-Robots-Tag: ${expectedHeader}`);
  }
  return response;
}

async function files(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  return (
    await Promise.all(
      entries.map((entry) => {
        const path = resolve(directory, entry.name);
        return entry.isDirectory() ? files(path) : [path];
      }),
    )
  ).flat();
}

const page = await check(base, mode === "preview" ? "noindex" : undefined);
await check(new URL("?cell=component-structure", base));
await check(new URL("privacy.html", base));
await check(new URL("og.png", base));

const html = await page.text();
const references = [...html.matchAll(/(?:src|href)="([^"#]+)"/g)]
  .map((match) => match[1])
  .filter((path) => !path.startsWith("http"));
await Promise.all(references.map((path) => check(new URL(path, base))));

const deploymentRoot = resolve(dist, base.pathname.slice(1));
const deploymentFiles = await files(deploymentRoot);
for (const required of [/\.woff2$/, /ort-wasm-simd-threaded.*\.wasm$/, /eng\.traineddata\.gz$/]) {
  const matches = deploymentFiles.filter((file) => required.test(file));
  if (matches.length === 0) throw new Error(`${dist}: no file matches ${required}`);
  for (const path of matches) {
    await check(new URL(`/${relative(resolve(dist), path)}`, base));
  }
}
