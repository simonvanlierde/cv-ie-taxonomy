import type { CSSProperties } from "react";
import type { Scale, Verdict } from "./data/types";

export type Theme = "light" | "dark";

/** The one layout fork, shared by the JS layout switch and the CSS container
 *  queries: below this width the page is a phone (figure over text, detail as a
 *  sheet), at or above it the drawing sheet. Container queries cannot read a TS
 *  constant, so CvTaxonomy.css hard-codes it as `(width < 1180px)` /
 *  `(width >= 1180px)`; scripts/check-theme.ts fails CI if the two drift.
 *  Below 1180px the sheet's figure column falls under about 600px, where the
 *  13px chips would cover each other and the drawing. */
export const BREAKPOINT_PX = 1180;

/** The phone figure's height, in percent of the screen (`svh` in the CSS, where
 *  it is `--cvt-fig-h`). The scene observers' root margins follow it, so the
 *  scene line sits in the text under the figure; scripts/check-theme.ts fails
 *  CI if the two drift. */
export const PHONE_FIGURE_PCT = 40;

// Colourblind-safe (Okabe–Ito) hue per physical scale. Maturity is NEVER colour.
// One set per ground, each held at 3:1 against its own surface (theme.test.ts).
// On paper, Okabe–Ito's reddish purple sits at 2.9:1, so Material takes a darker
// step of the same hue. On the blue sheet, Product is Okabe–Ito's sky blue rather
// than its blue, which would sit at 2.3:1 on paper of its own hue. They clear 3:1
// as marks but not 4.5:1 as text: carry them on a swatch, never on glyph text.
export const SCALE_HUE: Record<Theme, Record<Scale, string>> = {
  light: { Product: "#0072B2", Component: "#009E73", Material: "#b8508c" },
  dark: { Product: "#56B4E9", Component: "#009E73", Material: "#CC79A7" },
};

/** the `var(--cvt-sc-…)` consumer map — anything painting a scale mark uses this,
 *  so the mark follows the theme without every call site branching on it */
export const SCALE_VAR: Record<Scale, string> = {
  Product: "var(--cvt-sc-product)",
  Component: "var(--cvt-sc-component)",
  Material: "var(--cvt-sc-material)",
};

// Light is drafting paper with Prussian-blue linework, so the cyanotype is the
// figure. Dark is the cyanotype sheet itself, with the linework burnt out white.
export const SURFACE: Record<Theme, string> = {
  light: "#f7f8f5",
  dark: "#0d3b5e",
};

// Maturity is ordinal, so it rides ink coverage: one ink, monotone in lightness,
// stepped away from each exposure's own ground. `Absent` is not a step — it is the
// hollow no-data cell, marked by its dashed stroke. Partial, Emerging and
// Plausible are spaced evenly in contrast (about 2:1 apart on either ground):
// with the faintest held at 2:1 off the ground there is not room for 3:1 between
// every neighbour. Strong sits just above Partial, since no cell reaches it.
// Order here is the encoding; `verdictRamp.test.ts` holds it to that.

export const VERDICT_RAMP: Record<Theme, Record<Verdict, string | null>> = {
  light: {
    Strong: "#020a12",
    Partial: "#2c4a64",
    "Emerging-but-narrow": "#607c96",
    "Plausible-but-unvalidated": "#9fb3c5",
    Absent: null,
  },
  dark: {
    Strong: "#f4f9ff",
    Partial: "#d5e1ec",
    "Emerging-but-narrow": "#889fb2",
    "Plausible-but-unvalidated": "#596976",
    Absent: null,
  },
};

/** The fan's part slots. One list feeds both the property side (THEME_VARS) and
 *  the consumer side (SEG_VAR), so a renamed slot cannot strand a `var(--seg-…)`
 *  on an undefined custom property — there is no hand-written copy to go stale. */
const SEG_SLOTS = ["fg", "bl", "rg", "mo", "nk", "ba", "warn"] as const;
type SegSlot = (typeof SEG_SLOTS)[number];

/**
 * Instance-segmentation overlay hues: a deliberate quote of COCO/YOLO output, not
 * maturity and not scale. The blue sheet takes the familiar neon set; paper takes
 * the same hues a few steps darker, since neon on white falls under 3:1. Every
 * mask carries a class label, the secondary encoding the colour-blind floor needs.
 */
export const SEG_HUE: Record<Theme, Record<SegSlot, string>> = {
  light: {
    fg: "#a16207",
    bl: "#0e7490",
    rg: "#6d28d9",
    mo: "#c2410c",
    nk: "#be185d",
    ba: "#047857",
    warn: "#b45309",
  },
  dark: {
    fg: "#facc15",
    bl: "#22d3ee",
    rg: "#a78bfa",
    mo: "#fb923c",
    nk: "#f472b6",
    ba: "#34d399",
    warn: "#ffb454",
  },
};

/** the `var(--seg-…)` consumer map, derived from the same slot list as THEME_VARS */
export const SEG_VAR = Object.fromEntries(
  SEG_SLOTS.map((slot) => [slot, `var(--seg-${slot})`]),
) as Record<SegSlot, string>;

// One verdict, one custom property; Absent has none (the hollow no-data cell).
// Both the property side (THEME_VARS) and the consumer side (VERDICT_VAR)
// derive from this map, so a renamed token cannot leave a stale var() behind.
const VERDICT_TOKEN: Record<Verdict, string | null> = {
  Strong: "--cvt-v-strong",
  Partial: "--cvt-v-partial",
  "Emerging-but-narrow": "--cvt-v-emerging",
  "Plausible-but-unvalidated": "--cvt-v-plausible",
  Absent: null,
};

/**
 * The ramp again, as area. Ink coverage alone left `Partial` and
 * `Plausible-but-unvalidated` two mid-tones roughly 20% apart on a 24px swatch,
 * so a grid of twelve cells read as uniform — the exact opposite of the paper's
 * finding. Height is the second, stronger channel: a bay's block rises to its
 * verdict, so a row's silhouette carries the claim before any label is read.
 * `Absent` keeps a hairline rather than nothing, so an empty cell still reads as
 * a cell. Fractions of the bay, ordered; verdictRamp.test.ts holds the order, and
 * holds the void to more than half the figure — at Partial = 0.66 the six Partial
 * cells filled two thirds of their bays and the grid read "mostly two-thirds
 * full", which is not what the paper found.
 */
export const VERDICT_HEIGHT: Record<Verdict, number> = {
  Strong: 1,
  Partial: 0.42,
  "Emerging-but-narrow": 0.26,
  "Plausible-but-unvalidated": 0.14,
  Absent: 0.02,
};

/** the `var(--cvt-v-…)` consumer map for anything painting a ramp step */
export const VERDICT_VAR = Object.fromEntries(
  Object.entries(VERDICT_TOKEN).map(([verdict, token]) => [verdict, token && `var(${token})`]),
) as Record<Verdict, string | null>;

const themeVars = (theme: Theme): CSSProperties => {
  const vars: Record<string, string> = {};
  for (const slot of SEG_SLOTS) vars[`--seg-${slot}`] = SEG_HUE[theme][slot];
  for (const [scale, hex] of Object.entries(SCALE_HUE[theme])) {
    vars[`--cvt-sc-${scale.toLowerCase()}`] = hex;
  }
  for (const [verdict, token] of Object.entries(VERDICT_TOKEN)) {
    const hex = VERDICT_RAMP[theme][verdict as Verdict];
    if (token && hex) vars[token] = hex;
  }
  return vars;
};

/** Every overlay/ramp hue as CSS custom properties for the root element's inline
 *  style, precomputed per theme so each render hands React the same object. */
export const THEME_VARS: Record<Theme, CSSProperties> = {
  light: themeVars("light"),
  dark: themeVars("dark"),
};
