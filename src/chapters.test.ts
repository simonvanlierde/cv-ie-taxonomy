import { describe, expect, it } from "vitest";
import { CHAPTER_COPY, FIELD_SPLIT, SCENE_DROP } from "./chapters";
import { cells, SCALES } from "./data/taxonomy";

/**
 * The chapter percentages quote the paper's figures. taxonomy.json is the
 * source of truth for those percentages. Label-reading counts come from the
 * cited study's Table 3 and are checked in Fan.test.tsx.
 */

/** every percentage in a string: "95.7%", "~82%", "39.7%" → "95.7", "82", "39.7" */
const percentages = (text: string) =>
  [...text.matchAll(/(\d+(?:\.\d+)?)\s*%/g)]
    .map((m) => m[1])
    .filter((v): v is string => v !== undefined);

describe("chapter prose is backed by taxonomy.json", () => {
  it.each(SCALES)("every percentage in the %s chapter appears in that scale's notes", (scale) => {
    const notes = cells
      .filter((c) => c.scale === scale)
      .map((c) => c.maturityNote)
      .join(" ");

    const { title, finding, body } = CHAPTER_COPY[scale];
    for (const figure of percentages(`${title} ${finding} ${body}`)) {
      expect(notes, `${scale} chapter cites ${figure}%, absent from taxonomy.json`).toContain(
        `${figure}%`,
      );
    }
  });

  it("draws a drop for the Product and Component scenes only", () => {
    expect(Object.keys(SCENE_DROP).sort()).toEqual(["Component", "Product"]);
  });

  it.each(["Product", "Component"] as const)(
    "every percentage the %s scene draws appears in its notes",
    (scale) => {
      const drop = SCENE_DROP[scale];
      if (!drop) throw new Error(`no drop for ${scale}`);
      const notes = cells
        .filter((c) => c.scale === scale)
        .map((c) => c.maturityNote)
        .join(" ");
      expect(notes).toContain(drop.from);
      expect(notes).toContain(drop.to);
    },
  );

  it("the Product chapter cites the label-read collapse, not a rounded version of it", () => {
    // 95.7 → 39.7 is the paper's repair-to-recycler drop; 96 → 40 would be a
    // second, unsourced set of numbers.
    expect(CHAPTER_COPY.Product.title).toContain("95.7%");
    expect(CHAPTER_COPY.Product.title).toContain("39.7%");
  });

  it("the Product finding states the same photo counts the scene draws", () => {
    const { fromCount, toCount } = SCENE_DROP.Product ?? {};
    for (const count of [fromCount, toCount]) {
      // "446 of 466 photos" on the scale, "446 of 466 repair photos" in the finding
      expect(CHAPTER_COPY.Product.finding).toContain(count?.replace(/ photos$/, ""));
    }
  });

  it("every chapter has a title, a one-sentence finding and a non-empty body", () => {
    for (const scale of SCALES) {
      expect(CHAPTER_COPY[scale].title).toBeTruthy();
      expect(CHAPTER_COPY[scale].finding.split(/(?<=\.)\s+/)).toHaveLength(1);
      expect(CHAPTER_COPY[scale].body.length).toBeGreaterThan(80);
    }
  });
});

describe("the Component scene's two scores", () => {
  it("say what each was measured on, without dataset jargon", () => {
    const drop = SCENE_DROP.Component;
    const said = `${CHAPTER_COPY.Component.body} ${drop?.fromLabel} ${drop?.toLabel}`;
    expect(said).not.toMatch(/generalis|first dataset|unseen dataset|on one dataset/i);
    // the deposit says "one dataset" and "an unseen dataset", not what the model was trained on
    expect(said).not.toMatch(/trained|familiar/i);
    expect(CHAPTER_COPY.Component.body).toMatch(/never seen/);
  });
});

describe("the map's field split", () => {
  it("states the article's 1 measured / 3 inferred / 3 untested split of seven field-bound rows", () => {
    expect(FIELD_SPLIT).toContain("Seven of the eleven assessments have a method to test.");
    expect(FIELD_SPLIT).toContain("falls short in one assessment (product identity)");
    expect(FIELD_SPLIT).toContain(
      "is judged from indirect evidence in three, and has not been tested in three.",
    );
    expect(FIELD_SPLIT).toMatch(/field photos/i);
  });
});
