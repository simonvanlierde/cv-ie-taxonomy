// Renders public/og.png (1200x630): the question and the fan's head from the live page, in the
// dark sheet. Text and the fan sit in the centred 630 px so a square crop keeps them.
// Also takes the README's public/screenshot.png: the label-reading scene at 1600x1000, dark.
// Run: node scripts/og-card.mjs
import { writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { chromium } from "playwright";
import { createServer } from "vite";

const root = resolve(import.meta.dirname, "..");
const server = await createServer({
  root,
  logLevel: "error",
  server: { port: 4533, strictPort: true },
});
await server.listen();
const site = "http://127.0.0.1:4533";
const browser = await chromium.launch();

const shot = await browser.newPage({ viewport: { width: 1600, height: 1000 } });
await shot.goto(`${site}/?scene=1&theme=dark`);
await shot.waitForSelector(".cvt-fan-parts");
await shot.waitForTimeout(1500);
await shot.screenshot({ path: join(root, "public/screenshot.png") });
await shot.close();

// The fan as the page draws it at the top, without its read-out marks, on a transparent ground.
const live = await browser.newPage({
  viewport: { width: 1600, height: 1000 },
  deviceScaleFactor: 2,
  colorScheme: "dark",
});
await live.goto(`${site}/`);
await live.waitForSelector(".cvt-fan-parts");
await live.waitForTimeout(1500);
await live.addStyleTag({
  content: "*{background:transparent !important}.cvt-fan-marks{display:none}",
});
// Square on the fan's guard ring, with a margin, so a layout change cannot crop the head.
const ring = await live.locator(".cvt-fan-parts circle.mat-steel").first().boundingBox();
const side = ring.width * 1.15;
const fan = await live.screenshot({
  clip: {
    x: ring.x + (ring.width - side) / 2,
    y: ring.y + (ring.height - side) / 2,
    width: side,
    height: side,
  },
  omitBackground: true,
});
await live.close();

const font = (name, file) =>
  `@font-face{font-family:${name};src:url("file://${root}/src/assets/${file}") format("woff2");font-weight:100 900}`;
const html = `<!doctype html><html lang="en"><meta charset="utf-8"><style>
${font("Overpass", "Overpass.woff2")}
*{box-sizing:border-box;margin:0}
body{width:1200px;height:630px;overflow:hidden;background:#0d3b5e;color:#e9f4ff;font-family:Overpass,sans-serif;position:relative}
.grid{position:absolute;inset:0;background-image:linear-gradient(rgba(233,244,255,.08) 1px,transparent 1px),linear-gradient(90deg,rgba(233,244,255,.08) 1px,transparent 1px);background-size:40px 40px}
.sheet{position:absolute;inset:16px;border:1px solid rgba(233,244,255,.34)}
.fan{position:absolute;right:-70px;top:140px;width:350px;height:350px;-webkit-mask-image:linear-gradient(#000 80%,transparent 98%)}
.text{position:absolute;left:285px;top:0;bottom:0;width:630px;display:flex;flex-direction:column;justify-content:center}
h1{font-size:68px;font-weight:800;line-height:1.02;letter-spacing:-.02em}
p{margin-top:28px;font-size:36px;line-height:1.3;color:#9dc2df}
.url{position:absolute;left:285px;bottom:56px;font-size:32px;font-weight:600;color:#e9f4ff}
</style><body>
<div class="grid"></div><div class="sheet"></div>
<img class="fan" alt="" src="data:image/png;base64,${fan.toString("base64")}">
<div class="text"><h1>What can a machine actually see?</h1><p>An explorable guide to what a photo can tell us about used products</p></div>
<div class="url">simonvanlierde.com/cv-ie-taxonomy</div>
</body></html>`;
const file = join(tmpdir(), "cv-ie-og-card.html");
writeFileSync(file, html);

const card = await browser.newPage({ viewport: { width: 1200, height: 630 } });
await card.goto(`file://${file}`);
await card.evaluate(() => document.fonts.ready);
await card.screenshot({ path: join(root, "public/og.png") });
await browser.close();
await server.close();
