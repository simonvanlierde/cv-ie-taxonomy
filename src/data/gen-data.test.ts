import { describe, expect, it } from "vitest";
import { type DepositRow, generate } from "../../scripts/gen-data.ts";
import deposit from "./deposit-rubric-marks.json";
import taxonomy from "./taxonomy.json";
import type { Taxonomy } from "./types";

const site = taxonomy as Taxonomy;
const rows = deposit as DepositRow[];

describe("gen:data", () => {
  it("leaves taxonomy.json as it is: run `pnpm gen:data` if this fails", () => {
    expect(generate(site, rows)).toEqual(site);
  });

  it("restores verdicts, marks and citation keys that drifted from the deposit", () => {
    const drifted = structuredClone(site);
    for (const cell of drifted.cells) {
      cell.maturity = "Strong";
      cell.rubricMarks = cell.rubricMarks.replaceAll("✗", "✓");
      // the missing key comes back last, so drop the last one
      cell.citations = [...cell.citations.slice(0, -1), "staleKey"];
      for (const s of cell.subVerdicts ?? []) {
        s.maturity = "Absent";
        s.rubricMarks = "B · ✓ · ✓";
      }
    }
    const regenerated = generate(drifted, rows);
    for (const cell of regenerated.cells.filter((c) => !c.structurallyEmpty)) {
      const want = site.cells.find((c) => c.id === cell.id);
      expect(cell, cell.id).toEqual(want);
    }
  });
});
