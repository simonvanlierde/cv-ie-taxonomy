// The public interface in docs/interface.md: cell IDs, the served data and its schema.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import schema from "../docs/taxonomy.schema.json";
import config from "../vite.config";
import raw from "./data/taxonomy.json";

// Links in the wild carry these IDs (?cell=). Renaming one breaks them.
const CELL_IDS = [
  "product-identity",
  "product-quantity",
  "product-structure",
  "product-condition",
  "component-identity",
  "component-quantity",
  "component-structure",
  "component-condition",
  "material-identity",
  "material-quantity",
  "material-structure",
  "material-condition",
];

type Schema = {
  $ref?: string;
  type?: string | string[];
  enum?: unknown[];
  pattern?: string;
  required?: string[];
  properties?: Record<string, Schema>;
  items?: Schema;
};

const typeOf = (v: unknown) => (v === null ? "null" : Array.isArray(v) ? "array" : typeof v);

/** Checks `value` against the JSON Schema keywords taxonomy.schema.json uses,
 *  and fails on any other keyword so the schema cannot outgrow this check. */
function validate(value: unknown, s: Schema, path: string, errors: string[]): void {
  const known = ["$ref", "type", "enum", "pattern", "required", "properties", "items"];
  const meta = ["$schema", "$id", "$defs", "title", "description"];
  for (const k of Object.keys(s)) {
    if (!known.includes(k) && !meta.includes(k)) errors.push(`${path}: unsupported keyword ${k}`);
  }
  if (s.$ref) {
    const target = (schema.$defs as Record<string, Schema>)[s.$ref.replace("#/$defs/", "")];
    if (target) validate(value, target, path, errors);
    else errors.push(`${path}: unknown $ref ${s.$ref}`);
    return;
  }
  if (s.type && ![s.type].flat().includes(typeOf(value))) errors.push(`${path}: not ${s.type}`);
  if (s.enum && !s.enum.includes(value)) errors.push(`${path}: ${String(value)} not in enum`);
  if (s.pattern && typeof value === "string" && !new RegExp(s.pattern).test(value))
    errors.push(`${path}: ${value} does not match ${s.pattern}`);
  if (typeOf(value) === "object") {
    const obj = value as Record<string, unknown>;
    for (const k of s.required ?? []) if (!(k in obj)) errors.push(`${path}: missing ${k}`);
    for (const [k, sub] of Object.entries(s.properties ?? {}))
      if (k in obj) validate(obj[k], sub, `${path}.${k}`, errors);
  }
  if (Array.isArray(value) && s.items)
    value.forEach((v, i) => {
      validate(v, s.items as Schema, `${path}[${i}]`, errors);
    });
}

const errorsFor = (data: unknown) => {
  const errors: string[] = [];
  validate(data, schema as Schema, "$", errors);
  return errors;
};

describe("public interface", () => {
  it("keeps every cell ID stable", () => {
    expect(raw.cells.map((c) => c.id)).toEqual(CELL_IDS);
  });

  it("taxonomy.json matches its published schema", () => {
    expect(errorsFor(raw)).toEqual([]);
  });

  it("the schema check catches a broken file", () => {
    type Cell = Record<string, unknown>;
    const broken = structuredClone(raw) as unknown as { cells: [Cell, Cell, Cell] };
    broken.cells[0].maturity = "Excellent";
    delete broken.cells[1].task;
    broken.cells[2].id = "Product Structure";
    expect(errorsFor(broken)).toEqual([
      "$.cells[0].maturity: Excellent not in enum",
      "$.cells[1]: missing task",
      expect.stringMatching(/^\$\.cells\[2\]\.id: Product Structure does not match/),
    ]);
  });

  it("the build serves the data and schema unchanged, next to the page", () => {
    type Emit = { type: string; fileName: string; source: Buffer };
    const emitted: Emit[] = [];
    const plugins = (
      config as unknown as (env: { command: "build"; mode: string }) => {
        plugins: { name: string; generateBundle?: (this: unknown) => void }[];
      }
    )({ command: "build", mode: "production" }).plugins;
    const plugin = plugins.find((p) => p.name === "taxonomy-data");
    plugin?.generateBundle?.call({ emitFile: (f: Emit) => emitted.push(f) });

    expect(emitted).toEqual([
      { type: "asset", fileName: "taxonomy.json", source: readFileSync("src/data/taxonomy.json") },
      {
        type: "asset",
        fileName: "taxonomy.schema.json",
        source: readFileSync("docs/taxonomy.schema.json"),
      },
    ]);
  });
});
