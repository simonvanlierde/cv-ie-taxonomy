import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const workflows = readdirSync(".github/workflows")
  .filter((name) => name.endsWith(".yml"))
  .map((name) => ({ name, text: readFileSync(`.github/workflows/${name}`, "utf8") }));

// Jobs by name, from each workflow's `jobs:` block, so a new workflow is covered too.
const jobs = workflows.flatMap(({ name, text }) => {
  const parts = text.slice(text.indexOf("\njobs:\n")).split(/\n {2}([\w-]+):\n/);
  return parts
    .slice(1)
    .flatMap((part, i) => (i % 2 ? [] : [{ workflow: name, job: part, text: parts[i + 2] ?? "" }]));
});
const job = (name: string) => jobs.find(({ job }) => job === name)?.text ?? "";
const steps = (text: string) => text.split(/\n {6}- /).slice(1);

it("finds every job, including those that run Wrangler", () => {
  expect(jobs.map(({ job }) => job)).toEqual(
    expect.arrayContaining([
      "build",
      "codecov",
      "deploy",
      "preview",
      "preview-skipped",
      "skip-fork",
      "retire",
    ]),
  );
});

it.each(jobs)("$workflow $job has a timeout", ({ text }) => {
  expect(text).toMatch(/\n {4}timeout-minutes: \d+\n/);
});

describe("Wrangler", () => {
  const wranglerJobs = jobs.filter(({ text }) => /wrangler/.test(text));

  it("runs in the three deploy jobs", () => {
    expect(wranglerJobs.map(({ job }) => job).sort()).toEqual(["deploy", "preview", "retire"]);
  });

  it("is a pinned devDependency", () => {
    const { devDependencies } = JSON.parse(readFileSync("package.json", "utf8"));
    expect(devDependencies.wrangler).toMatch(/^\d+\.\d+\.\d+$/);
  });

  it.each(wranglerJobs)(
    "$job runs the lockfile's Wrangler after an install with no scripts or secrets",
    ({ text }) => {
      expect(text).not.toContain("wrangler-action");
      const jobSteps = steps(text);
      const install = jobSteps.findIndex((step) =>
        step.includes("pnpm install --frozen-lockfile --ignore-scripts"),
      );
      const deploy = jobSteps.findIndex((step) => step.includes("pnpm exec wrangler "));
      expect(install).toBeGreaterThanOrEqual(0);
      expect(deploy).toBeGreaterThan(install);
      expect(
        jobSteps.slice(0, deploy).filter((step) => step.includes("pnpm install")),
      ).toHaveLength(1);
      expect(jobSteps[install]).not.toContain("secrets.");
    },
  );

  it.each(["preview", "retire"])("%s uses the preview token, never the production one", (name) => {
    expect(job(name)).toContain("secrets.CLOUDFLARE_PREVIEW_API_TOKEN");
    expect(job(name)).not.toContain("secrets.CLOUDFLARE_API_TOKEN");
  });
});

// Scorecard's own workflow needs the token to publish its results.
it("grants the OIDC token in ci.yml only to the Codecov upload", () => {
  const ci = jobs.filter(({ workflow }) => workflow === "ci.yml");
  expect(ci.filter(({ text }) => text.includes("id-token: write")).map(({ job }) => job)).toEqual([
    "codecov",
  ]);
  expect(
    jobs.filter(({ text }) => text.includes("codecov/codecov-action@")).map(({ job }) => job),
  ).toEqual(["codecov"]);
});

it("checks page weight and smoke tests the build before deploying it", () => {
  const build = steps(job("build"));
  const at = (needle: string) => build.findIndex((step) => step.includes(needle));
  expect(at("node scripts/check-page-weight.mjs")).toBeGreaterThan(at("pnpm build"));
  expect(at("node scripts/smoke-deployment.mjs")).toBeGreaterThan(at("pnpm build"));
  expect(build[at("node scripts/smoke-deployment.mjs")]).toContain("vite preview");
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
