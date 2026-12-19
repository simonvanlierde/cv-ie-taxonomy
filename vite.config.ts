/// <reference types="vitest/config" />

import { createHash } from "node:crypto";
import { readFileSync, renameSync } from "node:fs";
import { resolve } from "node:path";
import react from "@vitejs/plugin-react";
import { playwright } from "@vitest/browser-playwright";
import { defineConfig, type Plugin } from "vite";

const TESSERACT_ENG = "tesseract/eng.traineddata.gz";
const ENG_SOURCE = "node_modules/@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz";

// Platforms cache a preview by image URL, so the card URL carries the PNG's hash.
const ogVersion = createHash("sha256")
  .update(readFileSync("public/og.png"))
  .digest("hex")
  .slice(0, 8);
const ogCardVersion = {
  name: "og-card-version",
  transformIndexHtml: (html: string) => html.replace('/og.png"', `/og.png?v=${ogVersion}"`),
};

// The built page's content security policy is a <meta> tag, because the
// static asset deployment has no Worker code. It is added at build only: the
// dev server injects inline scripts. Scripts and workers come only from this
// site (blob: is the ONNX runtime's factory and wasm needs 'wasm-unsafe-eval');
// a reader's photo can only be fetched by the page itself, and the only host it
// may contact is Hugging Face, which serves the detector's weights.
export const contentSecurityPolicy = {
  name: "content-security-policy",
  apply: "build",
  transformIndexHtml: () => [
    {
      tag: "meta",
      injectTo: "head-prepend",
      attrs: {
        "http-equiv": "Content-Security-Policy",
        content: [
          "default-src 'self'",
          "script-src 'self' blob: 'wasm-unsafe-eval'",
          "worker-src 'self' blob:",
          "style-src 'self' 'unsafe-inline'",
          "img-src 'self' data: blob:",
          "font-src 'self'",
          "connect-src 'self' blob: data: https://huggingface.co https://*.huggingface.co https://*.hf.co",
          "object-src 'none'",
          "base-uri 'self'",
        ].join("; "),
      },
    },
  ],
};

// Workers reads _headers only at the assets root (dist), but Vite copies public/
// into the nested production outDir, where Workers would serve it as a plain file.
export function headersAtAssetsRoot(): Plugin {
  let from = "";
  let to = "";
  return {
    name: "workers-headers-at-assets-root",
    apply: "build",
    configResolved(config) {
      from = resolve(config.root, config.build.outDir, "_headers");
      to = resolve(config.root, "dist", "_headers");
    },
    closeBundle() {
      if (from !== to) renameSync(from, to);
    },
  };
}

const deploymentBase = (command: "build" | "serve", isPreview?: boolean) =>
  process.env.VITE_BASE_PATH ?? (command === "build" || isPreview ? "/cv-ie-taxonomy/" : "/");

export default defineConfig(({ command, isPreview }) => ({
  // Pull request previews set this to `/`; production and local previews use the public path.
  base: deploymentBase(command, isPreview),
  plugins: [
    react(),
    ogCardVersion,
    contentSecurityPolicy,
    headersAtAssetsRoot(),
    // transformers.js references its default (asyncify) ONNX runtime build, so
    // Vite emits it; realModels.ts points the runtime at the plain build instead,
    // and nothing ever loads this 27 MB file
    {
      name: "drop-unused-onnx-runtime",
      apply: "build",
      generateBundle(_, bundle) {
        for (const file of Object.keys(bundle)) {
          if (/ort-wasm-simd-threaded\.asyncify-.*\.wasm$/.test(file)) delete bundle[file];
        }
      },
    },
    // tesseract.js fetches `${langPath}/eng.traineddata.gz`, so the English data
    // needs a fixed name; a hashed asset would not match it
    {
      name: "tesseract-english-data",
      configureServer(server) {
        server.middlewares.use(`/${TESSERACT_ENG}`, (_, res) => res.end(readFileSync(ENG_SOURCE)));
      },
      generateBundle() {
        this.emitFile({
          type: "asset",
          fileName: TESSERACT_ENG,
          source: readFileSync(ENG_SOURCE),
        });
      },
    },
    // The data and its schema, byte for byte, at fixed URLs for other tools;
    // docs/interface.md is the contract
    {
      name: "taxonomy-data",
      generateBundle() {
        for (const [fileName, path] of [
          ["taxonomy.json", "src/data/taxonomy.json"],
          ["taxonomy.schema.json", "docs/taxonomy.schema.json"],
        ] as const) {
          this.emitFile({ type: "asset", fileName, source: readFileSync(path) });
        }
      },
    },
  ],
  // transformers.js is one lazy 540 kB chunk, loaded only when a reader runs a
  // real model; the page's own bundle stays near 330 kB
  build: {
    chunkSizeWarningLimit: 600,
    // Workers serves production at a subpath and previews from their hostname root.
    outDir: deploymentBase(command, isPreview) === "/" ? "dist" : "dist/cv-ie-taxonomy",
  },
  test: {
    // Two projects, because two different things are worth proving.
    //
    // `unit` runs in jsdom: fast, and enough for everything that is our own
    // logic. `browser` runs the same library in real Chromium, and holds only
    // the handful of contracts jsdom cannot honour — the ones the platform
    // implements for us (a modal <dialog>'s focus restore, `inert` removing a
    // subtree from the a11y tree, the top layer's Esc precedence) and the ones
    // that need real layout (the container query behind the mobile seam).
    //
    // A test belongs in `browser` only if jsdom would make it a tautology.
    // Everything else stays in `unit`, where it costs milliseconds.
    // Off unless run with --coverage; CI uploads coverage/lcov.info to Codecov.
    coverage: {
      provider: "v8",
      include: ["src/**/*.{ts,tsx}"],
      exclude: ["src/test-helpers.ts"],
      reporter: ["text", "lcov"],
    },
    projects: [
      {
        extends: true,
        test: {
          name: "unit",
          environment: "jsdom",
          include: ["src/**/*.test.{ts,tsx}"],
          exclude: ["src/**/*.browser.test.{ts,tsx}"],
          setupFiles: ["./src/test-setup.ts"],
          globals: false,
          // the first render of the whole island in jsdom is heavy, and on a
          // loaded machine it alone crossed the 5s default; that is a slow
          // test, not a broken one
          testTimeout: 15_000,
        },
      },
      {
        extends: true,
        test: {
          name: "browser",
          include: ["src/**/*.browser.test.{ts,tsx}"],
          setupFiles: ["./src/browser-setup.ts"],
          globals: false,
          testTimeout: 15_000,
          browser: {
            enabled: true,
            provider: playwright(),
            headless: true,
            // the reduced-motion and forced-colours tests flip those media
            // queries on the real page
            commands: {
              emulateMedia: async (
                { page },
                media: { reducedMotion?: "reduce" | null; forcedColors?: "active" | null },
              ) => {
                await page.emulateMedia(media);
              },
            },
            // Chromium alone. These tests assert spec'd platform behaviour, not
            // engine quirks; a second engine would triple CI time to re-prove
            // the same spec. Add one when a real cross-engine bug turns up.
            instances: [
              {
                browser: "chromium",
                // Wider than the 1180px seam, so the desktop tree is the default
                // and only the seam test resizes away from it.
                viewport: { width: 1280, height: 900 },
              },
            ],
          },
        },
      },
    ],
  },
}));
