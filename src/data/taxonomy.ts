import raw from "./taxonomy.json";
import type { Cell, InfoType, Scale, Taxonomy, Verdict } from "./types";

export const taxonomy = raw as Taxonomy;
export const cells = taxonomy.cells;

export const SCALES = taxonomy.meta.axes.scale;
export const INFO_TYPES = taxonomy.meta.axes.informationType;

/** Short letter shown inside a hotspot for each verdict (texture carries the rest).
 *  Derived from the source-of-truth maturity legend, never hand-maintained, so a
 *  letter can only change by changing taxonomy.json. */
export const VERDICT_LETTER = Object.fromEntries(
  taxonomy.meta.maturityLevels.map((m) => [m.verdict, m.letter]),
) as Record<Verdict, string>;

/** The grid is complete (every scale × information type), so a miss means
 *  taxonomy.json drifted from its axes — see taxonomy.test.ts. */
export function cellAt(scale: Scale, info: InfoType): Cell {
  const cell = cells.find((c) => c.scale === scale && c.informationType === info);
  if (!cell) throw new Error(`no cell for ${scale} × ${info}`);
  return cell;
}

const BY_ID = new Map(cells.map((c) => [c.id, c]));

/** Look a cell up by its JSON id ("product-identity", …). The fan addresses its
 *  overlays this way; an unknown id is a typo, not a runtime condition. */
export function cellById(id: string): Cell {
  const cell = BY_ID.get(id);
  if (!cell) throw new Error(`no cell with id ${id}`);
  return cell;
}

/** A verdict's place in the maturity legend: 0 is Strong, so lower is stronger. */
export const verdictRank = (v: Verdict) =>
  taxonomy.meta.maturityLevels.findIndex((m) => m.verdict === v);

export function maturityLevel(verdict: Verdict) {
  const level = taxonomy.meta.maturityLevels.find((m) => m.verdict === verdict);
  if (!level) throw new Error(`no maturity level for verdict ${verdict}`);
  return level;
}

/** Exactly two sub-verdicts render as a diagonal split (matrix cells, cell-list
 *  rows); anything else is one verdict. Compound cells must never flatten to
 *  their primary maturity alone — the split IS the paper's verdict. */
export function splitOf(cell: Cell): readonly [Verdict, Verdict] | undefined {
  const [first, second, ...rest] = cell.subVerdicts ?? [];
  if (!first || !second || rest.length > 0) return undefined;
  // stronger first: the matrix stands the block at [0] and rules [1] across it
  return verdictRank(first.maturity) <= verdictRank(second.maturity)
    ? [first.maturity, second.maturity]
    : [second.maturity, first.maturity];
}

/** The cell `step` places along its scale's row, wrapping round at either end. */
export function neighbour(cell: Cell, step: number): Cell {
  const ring = cells.filter((c) => c.scale === cell.scale);
  const index = ring.findIndex((c) => c.id === cell.id);
  return ring[(index + step + ring.length) % ring.length] ?? cell;
}

/** The verdict as words, both sub-verdicts for a compound cell. */
export const maturityName = (cell: Cell) => {
  const split = splitOf(cell);
  return split ? [...new Set(split)].join(" and ") : cell.maturity;
};

/** A cell's task as a heading or label; the two structurally empty cells have
 *  no task of their own, and "(structurally empty)" is not a name. Every place
 *  that names an empty cell uses this pointer, beside the state "Not applicable". */
export const taskName = (cell: Cell) =>
  cell.structurallyEmpty ? "Connections are rated in Component · Structure" : cell.task;
