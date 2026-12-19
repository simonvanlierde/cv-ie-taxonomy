// Writes the deposit's verdicts, rubric marks and citation keys into
// src/data/taxonomy.json, from the deposit copy in src/data/deposit-rubric-marks.json.
// Run `pnpm gen:data`; gen-data.test.ts fails when taxonomy.json has drifted.
//
// Evidence: a cell's citation keys are every source its Table S2 row cites in
// the Maturity, Adjacent-field example and Source status columns, as the deposit
// builds them. The other columns (method family, marks, hardware, failure mode)
// are not evidence.
//
// Everything else in taxonomy.json is the site's own wording and is kept: the
// sub-task label and the parenthetical note printed around the marks, and the
// order of citation keys the cell already lists (new keys go last, sorted).
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { Taxonomy, Verdict } from "../src/data/types.ts";

export interface DepositRow {
  cell: string;
  sub_cell: string | null;
  evidence_mark: string;
  field_gate: string;
  field_gate_basis: string | null;
  deployment_gate: string;
  derived_verdict: string;
  evidence_citekeys: string[];
}

const GLYPH: Record<string, string> = { measured: "ᵐ", "adjacent-inferred": "ᵃ", untested: "ᵘ" };
// strongest first: a compound cell stands at its stronger sub-verdict
const LADDER: Verdict[] = [
  "Strong",
  "Partial",
  "Emerging-but-narrow",
  "Plausible-but-unvalidated",
  "Absent",
];

// "Component · Structure (BoC)" -> "component-structure"
const idOf = (name: string) =>
  name
    .replace(/\(.*?\)/g, "")
    .split("·")
    .map((s) => s.trim().toLowerCase())
    .join("-");

const marksOf = (r: DepositRow) =>
  `${r.evidence_mark} · ${r.field_gate}${r.field_gate_basis ? GLYPH[r.field_gate_basis] : ""} · ${r.deployment_gate}`;

const verdictOf = (r: DepositRow) => {
  const v = LADDER.find((l) => l === r.derived_verdict);
  if (!v) throw new Error(`${r.cell}: unknown verdict ${r.derived_verdict}`);
  return v;
};

export function generate(taxonomy: Taxonomy, deposit: DepositRow[]): Taxonomy {
  const cells = taxonomy.cells.map((cell) => {
    const rows = deposit.filter((r) => idOf(r.cell) === cell.id);
    if (rows.length === 0) {
      if (!cell.structurallyEmpty) throw new Error(`${cell.id}: not in the deposit`);
      return cell;
    }
    const runs = cell.rubricMarks.split("; ");
    if (runs.length !== rows.length) {
      throw new Error(`${cell.id}: ${runs.length} printed runs, ${rows.length} deposit rows`);
    }
    const rubricMarks = runs
      .map((run, i) => {
        const row = rows[i] as DepositRow;
        const m = /^(\S+ )?\S+ · \S+ · \S+(.*)$/.exec(run);
        if (!m) throw new Error(`${cell.id}: cannot read marks "${run}"`);
        const label = m[1]?.trim() ?? null;
        if (label !== null && !row.sub_cell?.startsWith(label)) {
          throw new Error(`${cell.id}: run "${label}" does not match sub-cell ${row.sub_cell}`);
        }
        return `${m[1] ?? ""}${marksOf(row)}${m[2]}`;
      })
      .join("; ");

    const keys = new Set(rows.flatMap((r) => r.evidence_citekeys));
    const citations = [
      ...cell.citations.filter((k) => keys.has(k)),
      ...[...keys].filter((k) => !cell.citations.includes(k)).sort(),
    ];

    const verdicts = rows.map(verdictOf);
    const maturity = LADDER.find((l) => verdicts.includes(l)) as Verdict;
    const subVerdicts = cell.subVerdicts?.map((s, i) => ({
      ...s,
      maturity: verdicts[i] as Verdict,
      rubricMarks: marksOf(rows[i] as DepositRow),
    }));
    if (subVerdicts && subVerdicts.length !== rows.length) {
      throw new Error(
        `${cell.id}: ${subVerdicts.length} sub-verdicts, ${rows.length} deposit rows`,
      );
    }
    return { ...cell, maturity, rubricMarks, citations, ...(subVerdicts && { subVerdicts }) };
  });
  const unknown = deposit.filter((r) => !cells.some((c) => c.id === idOf(r.cell)));
  if (unknown.length > 0) throw new Error(`deposit cells not on the site: ${unknown[0]?.cell}`);
  return { ...taxonomy, cells };
}

if (import.meta.main) {
  const path = (f: string) => fileURLToPath(new URL(`../src/data/${f}`, import.meta.url));
  const read = (f: string) => JSON.parse(readFileSync(path(f), "utf8"));
  const out = generate(read("taxonomy.json"), read("deposit-rubric-marks.json"));
  // biome formats the file afterwards (see the gen:data script)
  writeFileSync(path("taxonomy.json"), `${JSON.stringify(out, null, 2)}\n`);
}
