import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import config, { contentSecurityPolicy, headersAtAssetsRoot } from "../vite.config";

interface Plugin {
  name: string;
  transformIndexHtml?: (html: string) => string;
  generateBundle?: (options: unknown, bundle: Record<string, unknown>) => void;
}
type ConfigFn = (env: { command: "build" | "serve"; mode: string; isPreview?: boolean }) => {
  base: string;
  build: { outDir: string };
  plugins: (Plugin | Plugin[])[];
};
const resolve = config as unknown as ConfigFn;

describe("vite base path", () => {
  afterEach(() => {
    delete process.env.VITE_BASE_PATH;
  });

  it("serves the local preview under the production path", () => {
    expect(resolve({ command: "serve", mode: "production", isPreview: true }).base).toBe(
      "/cv-ie-taxonomy/",
    );
  });

  it("keeps the dev server at the root", () => {
    expect(resolve({ command: "serve", mode: "development" }).base).toBe("/");
  });

  it("builds pull request previews at the hostname root", () => {
    process.env.VITE_BASE_PATH = "/";
    const preview = resolve({ command: "build", mode: "production" });

    expect(preview.base).toBe("/");
    expect(preview.build.outDir).toBe("dist");
  });

  it("nests production files under the public route", () => {
    expect(resolve({ command: "build", mode: "production" }).build.outDir).toBe(
      "dist/cv-ie-taxonomy",
    );
  });
});

describe("content security policy", () => {
  const content = String(contentSecurityPolicy.transformIndexHtml()[0]?.attrs.content);
  const directives = Object.fromEntries(
    content.split("; ").map((d) => [d.split(" ")[0], d.split(" ").slice(1)]),
  );
  const remote = (sources: string[]) => sources.filter((s) => /^https?:|^\*/.test(s));

  it("falls back to this site and blocks plugins and base-URL rewrites", () => {
    expect(directives["default-src"]).toEqual(["'self'"]);
    expect(directives["object-src"]).toEqual(["'none'"]);
    expect(directives["base-uri"]).toEqual(["'self'"]);
  });

  it("loads scripts only from this site, with no inline script or eval", () => {
    // blob: is the ONNX runtime's factory; wasm needs 'wasm-unsafe-eval'
    expect(directives["script-src"]).toEqual(["'self'", "blob:", "'wasm-unsafe-eval'"]);
  });

  it("lets the page contact only the hosts that serve the detector's weights", () => {
    expect(remote(directives["connect-src"]).sort()).toEqual([
      "https://*.hf.co",
      "https://*.huggingface.co",
      "https://huggingface.co",
    ]);
  });
});

describe("build plugins", () => {
  const plugin = (name: string) => {
    const found = resolve({ command: "build", mode: "production" })
      .plugins.flat()
      .find((p) => p.name === name);
    if (!found) throw new Error(`no ${name} plugin in vite.config.ts`);
    return found;
  };

  it("versions the og:image URL in the real index.html by the image's hash", () => {
    const hash = createHash("sha256").update(readFileSync("public/og.png")).digest("hex");
    const html = plugin("og-card-version").transformIndexHtml?.(readFileSync("index.html", "utf8"));
    expect(html).toContain(`/og.png?v=${hash.slice(0, 8)}"`);
  });

  it("drops the asyncify ONNX runtime and keeps the plain one realModels.ts loads", () => {
    const dist = "node_modules/onnxruntime-web/dist";
    // Vite names an emitted asset `<name>-<hash>.<ext>`
    const loaded = "assets/ort-wasm-simd-threaded-4byDm7i3.wasm";
    const unused = "assets/ort-wasm-simd-threaded.asyncify-Bx9_k2Qa.wasm";
    expect(existsSync(`${dist}/ort-wasm-simd-threaded.wasm`)).toBe(true);
    expect(existsSync(`${dist}/ort-wasm-simd-threaded.asyncify.wasm`)).toBe(true);

    const bundle: Record<string, unknown> = { [loaded]: {}, [unused]: {} };
    plugin("drop-unused-onnx-runtime").generateBundle?.({}, bundle);
    expect(Object.keys(bundle)).toEqual([loaded]);
  });
});

describe("Workers _headers file", () => {
  afterEach(() => {
    delete process.env.VITE_BASE_PATH;
  });

  // Runs the plugin on a copy of the layout Vite leaves behind for each build.
  const build = (base?: string) => {
    if (base) process.env.VITE_BASE_PATH = base;
    const { outDir } = resolve({ command: "build", mode: "production" }).build;
    const root = mkdtempSync(join(tmpdir(), "headers-"));
    mkdirSync(join(root, outDir), { recursive: true });
    writeFileSync(join(root, outDir, "_headers"), "/*\n");
    const plugin = headersAtAssetsRoot() as {
      configResolved: (config: unknown) => void;
      closeBundle: () => void;
    };
    plugin.configResolved({ root, build: { outDir } });
    plugin.closeBundle();
    return { root, outDir };
  };

  it.each([
    ["production", undefined],
    ["pull request previews", "/"],
  ])("sits at the assets root in %s builds", (_, base) => {
    const { root, outDir } = build(base);
    expect(existsSync(join(root, "dist", "_headers"))).toBe(true);
    if (outDir !== "dist") expect(existsSync(join(root, outDir, "_headers"))).toBe(false);
  });

  it("is part of the build", () => {
    const names = resolve({ command: "build", mode: "production" })
      .plugins.flat()
      .map((p) => p.name);
    expect(names).toContain("workers-headers-at-assets-root");
  });
});
