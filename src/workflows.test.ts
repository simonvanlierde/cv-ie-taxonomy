import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const workflows = readdirSync(".github/workflows")
  .filter((name) => name.endsWith(".yml"))
  .map((name) => ({ name, text: readFileSync(`.github/workflows/${name}`, "utf8") }));

// Every workflow, so a new one that runs Wrangler under pnpm is covered too.
const wranglerWorkflows = workflows.filter(({ text }) => text.includes("packageManager: pnpm"));

it("finds the workflows that run Wrangler under pnpm", () => {
  expect(wranglerWorkflows.map(({ name }) => name)).toEqual(
    expect.arrayContaining(["ci.yml", "preview-retire.yml"]),
  );
});

describe.each(wranglerWorkflows)("$name", ({ text }) => {
  it("installs pnpm before each Wrangler action that selects it", () => {
    const jobs = text.split(/\n {2}[\w-]+:\n/);
    const pnpmJobs = jobs.filter((job) => job.includes("packageManager: pnpm"));

    expect(pnpmJobs.length).toBeGreaterThan(0);
    for (const job of pnpmJobs) {
      const setup = job.indexOf("pnpm/action-setup@");
      const wrangler = job.indexOf("cloudflare/wrangler-action@");
      expect(setup).toBeGreaterThanOrEqual(0);
      expect(wrangler).toBeGreaterThan(setup);
    }
  });
});

describe("the production licence check in ci.yml", () => {
  const ci = workflows.find(({ name }) => name === "ci.yml")?.text ?? "";
  const pattern = ci.match(/select\(test\("([^"]+)"\)\)/)?.[1];

  // jq's Oniguruma and JavaScript read this pattern the same way.
  it.each(["GPL-3.0", "GPL-2.0-or-later", "AGPL-3.0-only", "(MIT OR GPL-2.0)"])(
    "rejects %s",
    (licence) => {
      expect(pattern).toBeDefined();
      expect(new RegExp(pattern ?? "").test(licence)).toBe(true);
    },
  );

  it.each(["LGPL-3.0-or-later", "MIT", "Apache-2.0", "(MIT OR CC0-1.0)"])(
    "allows %s",
    (licence) => {
      expect(new RegExp(pattern ?? "").test(licence)).toBe(false);
    },
  );
});
