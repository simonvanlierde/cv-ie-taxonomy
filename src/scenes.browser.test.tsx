import { render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { CvTaxonomy } from "./CvTaxonomy";
import { CHAPTER_COPY } from "./chapters";
import { cells } from "./data/taxonomy";

/**
 * The scenes, driven by real scrolling: no scene is pinned here. jsdom has no
 * IntersectionObserver and no scroll timelines, so the scene detection and the
 * CSS that moves the fan can only be checked in a real engine.
 */
const DESKTOP = { w: 1280, h: 900 };

const scroller = () => document.querySelector(".cvt-scroll") as HTMLElement;
const sticky = () => document.querySelector(".cvt-sticky") as HTMLElement;
const num = (prop: string) => Number(getComputedStyle(sticky()).getPropertyValue(prop));

/** put a scene's top at `at` (a fraction of the screen height) */
function scrollSceneTo(id: string, at: number) {
  const el = document.getElementById(id) as HTMLElement;
  window.scrollTo({ top: el.getBoundingClientRect().top + window.scrollY - at * innerHeight });
}

/** scroll a scale scene in, then wait for the page to report it and for the
 *  presence transitions to end: a waitFor on the value alone gives up after 1 s,
 *  which a slow machine can spend before the scene is even reported */
async function enterScene(scale: string) {
  scrollSceneTo(`cvt-ch-${scale}`, 0.3);
  await vi.waitFor(() => expect(scroller().dataset.chapter).toBe(scale));
  await Promise.all(
    sticky()
      .getAnimations()
      .filter((a) => a instanceof CSSTransition)
      .map((a) => a.finished),
  );
}

afterEach(async () => {
  window.scrollTo({ top: 0 });
  await page.viewport(DESKTOP.w, DESKTOP.h);
});

describe("the scenes, on real scrolling", () => {
  it("reports the scene crossing the middle of the screen", async () => {
    render(<CvTaxonomy />);
    for (const scale of ["Product", "Component", "Material"]) {
      // the scene's top a little above the middle line
      scrollSceneTo(`cvt-ch-${scale}`, 0.4);
      await vi.waitFor(() => expect(scroller().dataset.chapter).toBe(scale));
    }
    scrollSceneTo("cvt-matrix", 0.3);
    await vi.waitFor(() => expect(scroller().dataset.chapter).toBe("outro"));
  });

  it("on a phone, reports the scene crossing the text under the figure", async () => {
    render(<CvTaxonomy />);
    await page.viewport(420, 900);
    await vi.waitFor(() => expect(scroller().dataset.layout).toBe("phone"));
    // the scene's heading readable under the figure, below the middle of the screen
    scrollSceneTo("cvt-ch-Component", 0.6);
    await vi.waitFor(() => expect(scroller().dataset.chapter).toBe("Component"));
  });

  it("explodes, drifts and blurs the fan with the scroll, and shows one scene's read-outs", async () => {
    render(<CvTaxonomy />);
    // the scroll-driven block exists and is in force (Chromium has view timelines)
    expect(getComputedStyle(sticky()).animationName).toContain("cvt-explode");

    await enterScene("Product");
    expect(num("--pr-product")).toBeCloseTo(1, 3);
    expect(num("--e")).toBeCloseTo(0, 3);
    expect(num("--pr-component")).toBeCloseTo(0, 3);

    await enterScene("Component");
    expect(num("--pr-component")).toBeCloseTo(1, 3);
    expect(num("--e")).toBeCloseTo(1, 3);
    expect(num("--m")).toBeCloseTo(0, 3);
    expect(num("--pr-product")).toBeCloseTo(0, 3);

    await enterScene("Material");
    expect(num("--pr-material")).toBeCloseTo(1, 3);
    expect(num("--m")).toBeCloseTo(1, 3);
    expect(num("--fog")).toBeGreaterThan(0);
  });

  it("keeps the drawing's aspect ratio in a narrow column, so the camera centres", async () => {
    // a 1024px sheet gives the figure a column narrower than the screen is tall
    await page.viewport(1024, 768);
    render(<CvTaxonomy />);
    const stage = document.querySelector(".cvt-stage") as HTMLElement;
    await vi.waitFor(() => {
      const r = stage.getBoundingClientRect();
      expect(r.width / r.height).toBeCloseTo(800 / 875, 2);
    });
  });
});

describe("the chips on the sheet", () => {
  // what is on screen: the scene's chips and its drop, once the fades settle
  const boxes = async () => {
    await Promise.all(
      document
        .getAnimations()
        .filter(
          (a) => a.timeline === document.timeline && a.effect?.getTiming().iterations !== Infinity,
        )
        .map((a) => a.finished.catch(() => undefined)),
    );
    return [...document.querySelectorAll<HTMLElement>(".cvt-chips .cvt-co, .cvt-drop")]
      .filter((el) => Number(getComputedStyle(el).opacity) > 0.5)
      .map((el) => ({ el, r: el.getBoundingClientRect() }));
  };
  const overlap = (a: DOMRect, b: DOMRect) =>
    a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

  it.each([
    [1200, 800],
    [1440, 900],
  ])("keep a 13px floor and stay clear of each other at %ipx", async (w, h) => {
    await page.viewport(w, h);
    for (const chapter of ["Product", "Component", "Material"] as const) {
      const { unmount } = render(<CvTaxonomy debugChapter={chapter} />);
      await vi.waitFor(() => expect(scroller().dataset.layout).toBe("sheet"));
      const shown = await boxes();
      expect(shown.length, chapter).toBeGreaterThan(0);
      // the chip font follows the figure (14.5 of its 800 units) with a 13px floor;
      // a stray `font: inherit` that beat the rule would give the page's 15px
      const figure = (document.querySelector(".cvt-stage") as HTMLElement).clientWidth;
      const expected = Math.max(13, (figure * 14.5) / 800);
      for (const { el } of shown.filter(({ el }) => el.matches(".cvt-co"))) {
        expect(Number.parseFloat(getComputedStyle(el).fontSize), el.id).toBeCloseTo(expected, 0);
      }
      for (const [i, a] of shown.entries()) {
        for (const b of shown.slice(i + 1)) {
          expect(overlap(a.r, b.r), `${chapter}: ${a.el.id || "drop"} × ${b.el.id || "drop"}`).toBe(
            false,
          );
        }
      }
      unmount();
    }
  });
});

describe("the phone figure", () => {
  const box = (selector: string) =>
    (document.querySelector(selector) as HTMLElement).getBoundingClientRect();
  afterEach(() => {
    document.documentElement.style.fontSize = "";
  });

  it.each([
    [390, 844],
    [360, 780],
  ])(
    "takes at most two fifths of a %i × %i screen and states the scene's finding beside the drawing",
    async (w, h) => {
      await page.viewport(w, h);
      const { rerender } = render(<CvTaxonomy debugChapter="Product" />);
      await vi.waitFor(() => expect(scroller().dataset.layout).toBe("phone"));
      await document.fonts.ready;
      const heights = new Set<number>();
      for (const scale of ["Product", "Component", "Material"] as const) {
        rerender(<CvTaxonomy debugChapter={scale} />);
        const figure = box(".cvt-sticky");
        expect(figure.height, scale).toBeLessThanOrEqual(0.4 * innerHeight + 1);
        heights.add(figure.height);
        // the claim is on screen with the drawing, inside the figure and clear of the fan
        const claim = document.querySelector(".cvt-hud-claim") as HTMLElement;
        expect(claim.textContent).toBe(CHAPTER_COPY[scale].title);
        expect(claim.dataset.shown, scale).toBe("true");
        const r = claim.getBoundingClientRect();
        expect(r.height, scale).toBeGreaterThan(0);
        expect(claim.scrollHeight, scale).toBeLessThanOrEqual(claim.clientHeight + 1);
        expect(r.bottom, scale).toBeLessThanOrEqual(figure.bottom);
        const stage = box(".cvt-stage");
        // the compact fan is drawn 420 x 910, centred in its box
        const fanRight = stage.left + stage.width / 2 + (stage.height * 210) / 910;
        expect(r.left, scale).toBeGreaterThanOrEqual(fanRight);
        expect(r.bottom, scale).toBeLessThanOrEqual(box(".cvt-hud-foot").top);
      }
      // a fixed cap: the figure does not resize from scene to scene
      expect(heights.size).toBe(1);
    },
  );

  it.each([
    [390, 844, 16],
    [360, 780, 32],
  ])("lists the scenes in one row under the figure at %i × %i and %ipx text", async (w, h, px) => {
    document.documentElement.style.fontSize = `${px}px`;
    await page.viewport(w, h);
    render(<CvTaxonomy />);
    await vi.waitFor(() => expect(scroller().dataset.layout).toBe("phone"));
    await document.fonts.ready;
    const index = screen.getByRole("navigation", { name: "Scenes" });
    const stops = [...index.querySelectorAll<HTMLElement>("button, a")];
    expect(stops.map((s) => s.textContent)).toEqual([
      "Product",
      "Component",
      "Material",
      "the map",
    ]);
    // one row of full-size targets, clear of the drawing and of the screen's edges
    for (const stop of stops) {
      expect(stop.getBoundingClientRect().height, stop.textContent ?? "").toBeGreaterThanOrEqual(
        44,
      );
      expect(stop.getBoundingClientRect().top).toBeCloseTo(
        stops[0]?.getBoundingClientRect().top ?? 0,
        0,
      );
    }
    expect(index.getBoundingClientRect().top).toBeGreaterThanOrEqual(box(".cvt-sticky").bottom - 1);
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(innerWidth);
    // reading on, not pressing a stop: the current stop is scrolled into the row
    scrollSceneTo("cvt-ch-Material", 0.6);
    await vi.waitFor(() => expect(scroller().dataset.chapter).toBe("Material"));
    const current = within(index).getByRole("button", { name: "Material" });
    await vi.waitFor(() => expect(current).toHaveAttribute("aria-current", "true"));
    const row = (index.querySelector(".cvt-ind") as HTMLElement).getBoundingClientRect();
    await vi.waitFor(() => {
      const r = current.getBoundingClientRect();
      expect(r.left).toBeGreaterThanOrEqual(row.left);
      expect(r.right).toBeLessThanOrEqual(row.right);
    });
    // the stops work
    window.scrollTo({ top: 0 });
    await userEvent.click(within(index).getByRole("button", { name: "Component" }));
    // a smooth scroll down a page at double text size outlasts the default second
    await vi.waitFor(() => expect(scroller().dataset.chapter).toBe("Component"), {
      timeout: 5000,
    });
    // the scene's heading lands under the index, not behind it
    const heading = document.querySelector("#cvt-ch-Component h2") as HTMLElement;
    await vi.waitFor(() =>
      expect(heading.getBoundingClientRect().top).toBeGreaterThanOrEqual(
        index.getBoundingClientRect().bottom,
      ),
    );
  });

  it("draws a focused stop's outline inside the row that clips it", async () => {
    await page.viewport(390, 844);
    render(<CvTaxonomy />);
    await vi.waitFor(() => expect(scroller().dataset.layout).toBe("phone"));
    const index = screen.getByRole("navigation", { name: "Scenes" });
    const list = index.querySelector(".cvt-ind") as HTMLElement;
    // the row scrolls sideways, so it clips on both axes
    expect(getComputedStyle(list).overflowY).not.toBe("visible");
    within(index).getByRole("button", { name: "Product" }).focus();
    await userEvent.keyboard("{Tab}");
    const stop = within(index).getByRole("button", { name: "Component" });
    expect(stop).toHaveFocus();
    const style = getComputedStyle(stop);
    expect(style.outlineStyle).toBe("solid");
    const reach = Number.parseFloat(style.outlineOffset) + Number.parseFloat(style.outlineWidth);
    const r = stop.getBoundingClientRect();
    const clip = list.getBoundingClientRect();
    expect(r.top - reach).toBeGreaterThanOrEqual(clip.top);
    expect(r.bottom + reach).toBeLessThanOrEqual(clip.bottom);
  });

  it.each([16, 32])("keeps 44px stops in the row on its side at %ipx text", async (px) => {
    document.documentElement.style.fontSize = `${px}px`;
    await page.viewport(844, 390);
    render(<CvTaxonomy />);
    await vi.waitFor(() => expect(scroller().dataset.layout).toBe("phone"));
    const index = screen.getByRole("navigation", { name: "Scenes" });
    const list = (index.querySelector(".cvt-ind") as HTMLElement).getBoundingClientRect();
    for (const stop of index.querySelectorAll<HTMLElement>("button, a")) {
      const r = stop.getBoundingClientRect();
      expect(r.height, stop.textContent ?? "").toBeGreaterThanOrEqual(44);
      // and not cut off by the row that clips it
      expect(r.bottom, stop.textContent ?? "").toBeLessThanOrEqual(list.bottom);
    }
  });

  it("lands focus on the scene's heading from a stop, so Tab goes on into that scene", async () => {
    await page.viewport(390, 844);
    render(<CvTaxonomy />);
    await vi.waitFor(() => expect(scroller().dataset.layout).toBe("phone"));
    const index = screen.getByRole("navigation", { name: "Scenes" });
    within(index).getByRole("button", { name: "Component" }).focus();
    await userEvent.keyboard("{Enter}");
    const scene = document.getElementById("cvt-ch-Component") as HTMLElement;
    await vi.waitFor(() => expect(document.activeElement).toBe(scene.querySelector("h2")), {
      timeout: 3000,
    });
    await userEvent.keyboard("{Tab}");
    expect(scene.contains(document.activeElement)).toBe(true);
  });

  it("repeats the claim beside the drawing once its heading has scrolled under the figure", async () => {
    await page.viewport(390, 844);
    render(<CvTaxonomy />);
    await vi.waitFor(() => expect(scroller().dataset.layout).toBe("phone"));
    const claim = () => document.querySelector(".cvt-hud-claim") as HTMLElement;
    // the scene's heading is on screen under the figure: no second copy beside it
    scrollSceneTo("cvt-ch-Product", 0.6);
    await vi.waitFor(() => expect(scroller().dataset.chapter).toBe("Product"));
    await vi.waitFor(() => expect(claim().dataset.shown).toBe("false"));
    // read on: the heading is under the figure, so the figure states the claim
    scrollSceneTo("cvt-ch-Product", -0.2);
    await vi.waitFor(() => expect(claim().dataset.shown).toBe("true"));
    expect(claim().textContent).toBe(CHAPTER_COPY.Product.title);
  });

  it("counts a heading behind the scene index row as scrolled under", async () => {
    await page.viewport(390, 844);
    render(<CvTaxonomy />);
    await vi.waitFor(() => expect(scroller().dataset.layout).toBe("phone"));
    const claim = () => document.querySelector(".cvt-hud-claim") as HTMLElement;
    scrollSceneTo("cvt-ch-Product", 0.6);
    await vi.waitFor(() => expect(claim().dataset.shown).toBe("false"));
    // the heading's foot sits just above the index row's foot: hidden behind it
    const heading = document.querySelector("#cvt-ch-Product h2") as HTMLElement;
    const row = (document.querySelector(".cvt-ind-row") as HTMLElement).getBoundingClientRect();
    window.scrollBy({ top: heading.getBoundingClientRect().bottom - row.bottom + 2 });
    await vi.waitFor(() => expect(claim().dataset.shown).toBe("true"));
  });

  it("repeats the claim after a deep-linked sheet closes", async () => {
    await page.viewport(390, 844);
    render(<CvTaxonomy initialCell="product-identity" />);
    await vi.waitFor(() => expect(scroller().dataset.layout).toBe("phone"));
    await userEvent.click(screen.getByRole("button", { name: "Close details" }));
    await vi.waitFor(() => expect(scroller().dataset.panel).not.toBe("open"));
    const claim = () => document.querySelector(".cvt-hud-claim") as HTMLElement;
    // the heading's foot just above the index row's foot: under the figure
    const heading = document.querySelector("#cvt-ch-Product h2") as HTMLElement;
    const row = (document.querySelector(".cvt-ind-row") as HTMLElement).getBoundingClientRect();
    window.scrollBy({ top: heading.getBoundingClientRect().bottom - row.bottom + 2 });
    await vi.waitFor(() => expect(scroller().dataset.chapter).toBe("Product"));
    await vi.waitFor(() => expect(claim().dataset.shown).toBe("true"));
    const url = new URL(location.href);
    url.searchParams.delete("cell");
    history.replaceState(null, "", url);
  });

  it.each([
    [390, 844],
    [360, 780],
  ])(
    "keeps the cap, the stamp and half the figure for the drawing at %i × %i and double text size",
    async (w, h) => {
      document.documentElement.style.fontSize = "32px";
      await page.viewport(w, h);
      render(<CvTaxonomy debugChapter="Product" />);
      await vi.waitFor(() => expect(scroller().dataset.layout).toBe("phone"));
      await document.fonts.ready;
      const figure = box(".cvt-sticky");
      expect(figure.height).toBeLessThanOrEqual(0.4 * innerHeight + 1);
      const foot = box(".cvt-hud-foot");
      expect(foot.bottom).toBeLessThanOrEqual(figure.bottom);
      expect(foot.top).toBeGreaterThanOrEqual(box(".cvt-stage").bottom - 1);
      expect(document.querySelector(".cvt-hud-foot")?.textContent).toContain(
        "Illustration · no photo was analysed",
      );
      // the band gives the drawing at least half the figure
      expect(box(".cvt-stage").height).toBeGreaterThanOrEqual(figure.height / 2);
    },
  );

  it.each([16, 32])(
    "keeps the whole drawing inside the figure and clear of its band on its side at %ipx text",
    async (px) => {
      document.documentElement.style.fontSize = `${px}px`;
      await page.viewport(844, 390);
      for (const scale of ["Product", "Material"] as const) {
        const { unmount } = render(<CvTaxonomy debugChapter={scale} />);
        await vi.waitFor(() => expect(scroller().dataset.layout).toBe("phone"));
        await document.fonts.ready;
        const stage = box(".cvt-stage");
        expect(stage.top, scale).toBeGreaterThanOrEqual(box(".cvt-sticky").top);
        expect(stage.bottom, scale).toBeLessThanOrEqual(box(".cvt-hud-foot").top + 1);
        unmount();
      }
    },
  );
});

describe("the scene text", () => {
  it.each(["Product", "Component", "Material"] as const)(
    "leads the %s scene with its finding in one emphasised sentence, on the first screen",
    async (scale) => {
      await page.viewport(390, 844);
      render(<CvTaxonomy />);
      await vi.waitFor(() => expect(scroller().dataset.layout).toBe("phone"));
      const scene = document.getElementById(`cvt-ch-${scale}`) as HTMLElement;
      const [lead, caveats, ...rest] = scene.querySelectorAll<HTMLElement>(".cvt-body");
      expect(rest).toHaveLength(0);
      // the finding is the whole first paragraph, one sentence, in strong
      const finding = lead?.querySelector("strong");
      expect(finding?.textContent).toBe(lead?.textContent);
      expect(finding?.textContent?.split(/(?<=\.)\s+/)).toHaveLength(1);
      expect(Number(getComputedStyle(finding as HTMLElement).fontWeight)).toBeGreaterThanOrEqual(
        600,
      );
      expect(caveats?.textContent?.length).toBeGreaterThan(80);
      scene.scrollIntoView();
      // on the first screen under the sticky figure, not behind it
      await vi.waitFor(() => {
        const r = lead?.getBoundingClientRect();
        expect(r?.top).toBeGreaterThanOrEqual(sticky().getBoundingClientRect().bottom);
        expect(r?.bottom).toBeLessThanOrEqual(innerHeight);
      });
    },
  );
});

describe("the scale bar", () => {
  const swatch = (letter: string) =>
    document.querySelector(`.cvt-rung[data-verdict="${letter}"] i`) as HTMLElement;

  it("draws Absent as a floor and the unreached Strong as an outline, as the map does", async () => {
    await page.viewport(DESKTOP.w, DESKTOP.h);
    render(<CvTaxonomy debugChapter="Material" />);
    await vi.waitFor(() => expect(scroller().dataset.layout).toBe("sheet"));
    const strong = getComputedStyle(swatch("S"));
    const absent = getComputedStyle(swatch("A"));
    // Strong: the shelf no task reaches, dashed all round
    for (const side of ["Top", "Right", "Bottom", "Left"] as const) {
      expect(strong[`border${side}Style`], side).toBe("dashed");
    }
    // Absent: open ground on a dashed floor, no box
    expect(absent.borderBottomStyle).toBe("dashed");
    for (const side of ["Top", "Right", "Left"] as const) {
      expect(absent[`border${side}Style`], side).toBe("none");
    }
    // the reading outline still marks it when a chip points at it
    expect(swatch("A").parentElement).toHaveAttribute("data-reading", "false");
    await userEvent.hover(document.getElementById("cvt-co-material-quantity") as HTMLElement);
    await vi.waitFor(() =>
      expect(swatch("A").parentElement).toHaveAttribute("data-reading", "true"),
    );
    expect(getComputedStyle(swatch("A")).outlineStyle).toBe("solid");
  });
});

describe("the desktop detail's foot", () => {
  afterEach(() => {
    const url = new URL(location.href);
    url.searchParams.delete("cell");
    history.replaceState(null, "", url);
  });

  it.each(["material-structure", "component-structure"])(
    "leaves the link back to the start in full ink in %s",
    async (id) => {
      await page.viewport(1440, 900);
      render(<CvTaxonomy initialCell={id} />);
      const back = await vi.waitFor(() =>
        screen.getByRole("button", { name: "Go to the start of the page" }),
      );
      const detail = back.closest(".cvt-detail") as HTMLElement;
      // a detail that scrolls still shows the fog at its top
      if (detail.scrollHeight > detail.clientHeight) {
        await vi.waitFor(() =>
          expect(Number(getComputedStyle(detail, "::after").opacity)).toBeGreaterThan(0.5),
        );
      }
      detail.scrollTop = detail.scrollHeight;
      // the fog says there is more below; at the end, or with nothing to
      // scroll, it is gone and does not lie over the last line
      await vi.waitFor(() => expect(getComputedStyle(detail, "::after").opacity).toBe("0"));
    },
  );
});

describe("a chapter stop", () => {
  it("lets go of focus once it has landed, even when the scene was already on screen", async () => {
    render(<CvTaxonomy />);
    const scene = document.querySelector('[data-chapter-at="Component"]') as HTMLElement;
    scene.scrollIntoView({ block: "start" });
    await vi.waitFor(() => expect(scroller().dataset.chapter).toBe("Component"));
    const [first, second] = cells.filter((c) => c.scale === "Component" && !c.structurallyEmpty);
    const chip = document.getElementById(`cvt-co-${first?.id}`) as HTMLElement;
    await vi.waitFor(() => expect(chip.inert).toBe(false));
    // the scene is where the stop puts it, so pressing the stop scrolls nothing
    const index = screen.getByRole("navigation", { name: "Scenes" });
    await userEvent.click(within(index).getByRole("button", { name: "Component" }));
    await vi.waitFor(() => expect(chip).toHaveFocus(), { timeout: 3000 });
    // the reader moves on; a later scroll must not pull focus back
    const other = document.getElementById(`cvt-co-${second?.id}`) as HTMLElement;
    other.focus();
    const settled = new Promise((resolve) =>
      addEventListener("scrollend", resolve, { once: true }),
    );
    window.scrollBy({ top: 40 });
    await settled;
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    expect(other).toHaveFocus();
  });
});
