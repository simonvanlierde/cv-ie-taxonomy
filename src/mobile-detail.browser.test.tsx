import { cleanup, render, screen, within } from "@testing-library/react";
import axe from "axe-core";
import { afterEach, describe, expect, it, vi } from "vitest";
import { commands, page, userEvent } from "vitest/browser";
import { CvTaxonomy } from "./CvTaxonomy";
import { cellById, cells, maturityName, taskName } from "./data/taxonomy";
import { METHODS, REFERENCES } from "./References";

const dialog = () => screen.getByRole("dialog");
const button = (name: string | RegExp) => within(dialog()).getByRole("button", { name });
const rect = (selector: string) =>
  (document.querySelector(selector) as HTMLElement).getBoundingClientRect();

async function scrollTextIntoSheet(element: HTMLElement) {
  await document.fonts.ready;
  const range = document.createRange();
  range.selectNodeContents(element);
  const count = range.getClientRects().length;
  expect(count).toBeGreaterThan(0);
  for (let i = 0; i < count; i++) {
    const line = range.getClientRects()[i];
    if (!line) throw new Error("A text line disappeared while scrolling");
    const sheet = dialog();
    sheet.scrollTop += line.top - sheet.getBoundingClientRect().top - 16;
    await vi.waitFor(() => {
      const visible = range.getClientRects()[i];
      if (!visible) throw new Error("A text line disappeared while scrolling");
      const bounds = sheet.getBoundingClientRect();
      expect(visible.top).toBeGreaterThanOrEqual(bounds.top);
      expect(visible.bottom).toBeLessThanOrEqual(bounds.bottom);
      const hit = document.elementFromPoint(
        visible.left + visible.width / 2,
        visible.top + visible.height / 2,
      );
      expect(element.contains(hit)).toBe(true);
    });
  }
}

async function press(name: string | RegExp, input: "pointer" | "keyboard") {
  const control = button(name);
  if (input === "pointer") await userEvent.click(control);
  else {
    control.focus();
    await userEvent.keyboard("{Enter}");
  }
  return control;
}

async function open(id = "product-identity", width = 390, height = 844) {
  await page.viewport(width, height);
  await commands.emulateMedia({ reducedMotion: "reduce" });
  render(<CvTaxonomy debugChapter={cellById(id).scale} />);
  const opener = await vi.waitFor(() => {
    const el = document.getElementById(`cvt-m-${id}`);
    expect(el).not.toBeNull();
    return el as HTMLElement;
  });
  opener.scrollIntoView({ block: "center" });
  opener.focus();
  await userEvent.keyboard("{Enter}");
  await vi.waitFor(() => expect(dialog()).toHaveFocus());
  return opener;
}

const cellInUrl = () => new URLSearchParams(location.search).get("cell");

afterEach(async () => {
  const url = new URL(location.href);
  url.searchParams.delete("cell");
  history.replaceState(null, "", url);
  document.documentElement.style.fontSize = "";
  await commands.emulateMedia({ reducedMotion: null });
  await page.viewport(1280, 900);
});

describe("mobile compact evidence", () => {
  it.each([
    [390, 844],
    [844, 390],
  ])("expands and collapses at %i × %i without losing place", async (w, h) => {
    const opener = await open("product-identity", w, h);
    const scroll = window.scrollY;
    const entry = history.state.cvtDetail;
    expect(
      within(dialog()).getByRole("heading", { name: taskName(cellById("product-identity")) }),
    ).toBeVisible();
    expect(within(dialog()).getByText(/Partial/)).toBeVisible();
    expect(within(dialog()).getByText("Where it fails")).toBeVisible();
    expect(within(dialog()).queryByText("Why this verdict")).toBeNull();
    expect(dialog().querySelector(".cvt-cite-chip")).toBeNull();
    await vi.waitFor(() => {
      const figure = rect(".cvt-sticky");
      const detail = dialog().getBoundingClientRect();
      expect(figure.height).toBeGreaterThan(100);
      expect(w < h ? figure.bottom <= detail.top + 1 : figure.right <= detail.left + 1).toBe(true);
    });
    await userEvent.click(button("Read evidence"));
    expect(within(dialog()).getByText("Why this verdict")).toBeVisible();
    expect(dialog().querySelector(".cvt-cite-chip")).not.toBeNull();
    expect(button("Show less")).toHaveFocus();
    await userEvent.click(button("Show less"));
    await vi.waitFor(() => expect(button("Read evidence")).toHaveFocus());
    expect(within(dialog()).queryByText("Why this verdict")).toBeNull();
    expect(history.state.cvtDetail).toBe(entry);
    await userEvent.keyboard("{Escape}");
    await vi.waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(opener).toHaveFocus();
    expect(window.scrollY).toBe(scroll);
  });

  it("names what each sheet button does, and the names are the visible words", async () => {
    await open("product-identity");
    // the row wraps, so Previous names the scale's last cell
    for (const name of ["Read evidence", "Previous: Condition", "Next: Quantity"]) {
      expect(button(name)).toHaveTextContent(name);
    }
    await userEvent.click(button("Read evidence"));
    expect(button("Show less")).toHaveTextContent("Show less");
    await userEvent.click(button("Next: Quantity"));
    await vi.waitFor(() => expect(dialog()).toHaveAccessibleName("Product · Quantity"));
    expect(button("Previous: Identity")).toBeVisible();
    expect(button("Next: Structure")).toBeVisible();
  });

  it.each([
    [390, 844],
    [844, 390],
  ])("hides the text scrolling under the button bar at %i × %i", async (w, h) => {
    await open("component-structure", w, h);
    await userEvent.click(button("Read evidence"));
    const sheet = dialog();
    sheet.scrollTop = sheet.scrollHeight / 3;
    const bar = sheet.querySelector(".cvt-detail-controls") as HTMLElement;
    await vi.waitFor(() => {
      const foot = sheet.getBoundingClientRect().bottom - 3;
      expect(bar.getBoundingClientRect().bottom).toBeGreaterThanOrEqual(foot);
      // below the buttons, in the sheet's bottom padding, the bar and not the text
      const { left, width } = sheet.getBoundingClientRect();
      const hit = document.elementFromPoint(left + width / 2, foot);
      expect(bar.contains(hit)).toBe(true);
    });
  });

  it("gives the skip links and source chips a 24px target at 390 wide", async () => {
    await open();
    await userEvent.click(button("Read evidence"));
    const targets = [
      ...document.querySelectorAll<HTMLElement>(".cvt-skip"),
      ...document.querySelectorAll<HTMLElement>(".cvt-cites .cvt-cite-chip"),
    ];
    expect(targets.length).toBeGreaterThan(1);
    for (const el of targets) {
      const { width, height } = el.getBoundingClientRect();
      expect([el.className, width >= 24, height >= 24]).toEqual([el.className, true, true]);
    }
  });

  it("keeps navigation, verdicts, source overlays and focus synchronized through the whole scale", async () => {
    await open("component-identity");
    const ring = cells.filter((c) => c.scale === "Component");
    const entry = history.state.cvtDetail;
    await userEvent.click(button("Read evidence"));
    for (const cell of [...ring.slice(1), ...ring.slice(0, 1)]) {
      await userEvent.click(button(/^Next: /));
      await vi.waitFor(() =>
        expect(dialog()).toHaveAccessibleName(`${cell.scale} · ${cell.informationType}`),
      );
      expect(button(/^Next: /)).toHaveFocus();
      expect(dialog().querySelector(".cvt-sr-only[role=status]")).toHaveTextContent(
        `${cell.scale} · ${cell.informationType}`,
      );
      expect(within(dialog()).getByText(new RegExp(maturityName(cell)))).toBeVisible();
      expect(document.querySelector(".cvt-scroll")).toHaveAttribute("data-cell", cell.id);
      expect(within(dialog()).getByText("Why this verdict")).toBeInTheDocument();
    }
    await userEvent.click(button(/^Previous: /));
    expect(dialog()).toHaveAccessibleName("Component · Condition");
    expect(history.state.cvtDetail).toBe(entry);
    await userEvent.click(button("Close details"));
    await vi.waitFor(() =>
      expect(document.getElementById("cvt-m-component-condition")).toHaveFocus(),
    );
  });

  it.each([
    ["product-structure", 390, 844],
    ["material-structure", 390, 844],
    ["component-structure", 390, 844],
    ["material-condition", 390, 844],
    ["product-identity", 844, 390],
    ["component-structure", 844, 390],
  ] as const)(
    "preserves the complete compact content for %s at larger text (%i × %i)",
    async (id, width, height) => {
      document.documentElement.style.fontSize = "24px";
      await open(id, width, height);
      const cell = cellById(id);
      expect(within(dialog()).getByRole("heading", { name: taskName(cell) })).toBeVisible();
      expect(
        within(dialog()).getByText(
          cell.structurallyEmpty ? "Not applicable" : new RegExp(maturityName(cell)),
        ),
      ).toBeVisible();
      if (cell.failureMode) expect(dialog().textContent).toContain(cell.failureMode);
      expect(within(dialog()).queryByText("How to use the result")).toBeNull();
      const detail = dialog();
      expect(detail.scrollWidth).toBeLessThanOrEqual(detail.clientWidth);
      const verdictEnd = detail.querySelector<HTMLElement>(".cvt-subverdicts li:last-child");
      if (verdictEnd) await scrollTextIntoSheet(verdictEnd);
      if (cell.failureMode) {
        const failure = within(detail).getByText("Where it fails")
          .nextElementSibling as HTMLElement;
        await scrollTextIntoSheet(failure);
        expect(failure.textContent).toBe(cell.failureMode);
        if (cell.subVerdicts) expect(detail.scrollTop).toBeGreaterThan(0);
      }
      await userEvent.click(button("Read evidence"));
      expect(button("Show less")).toBeVisible();
      if (cell.failureMode) {
        await scrollTextIntoSheet(
          within(dialog()).getByText("Where it fails").nextElementSibling as HTMLElement,
        );
      }
      await userEvent.click(button("Show less"));
      await vi.waitFor(() => expect(button("Read evidence")).toHaveFocus());
      if (cell.failureMode) {
        await scrollTextIntoSheet(
          within(dialog()).getByText("Where it fails").nextElementSibling as HTMLElement,
        );
      }
      await userEvent.click(button("Close details"));
      await vi.waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
      expect(document.getElementById(`cvt-m-${id}`)).toHaveFocus();
    },
  );

  it("keeps compact navigation and the source overlays in agreement, including an empty cell", async () => {
    await open();
    const overlays = [...document.querySelectorAll<SVGElement>(".ov-layer")];
    await vi.waitFor(() =>
      expect(Number(getComputedStyle(overlays[0] as SVGElement).opacity)).toBeCloseTo(1),
    );
    await userEvent.click(button(/^Next: /));
    expect(dialog()).toHaveAccessibleName("Product · Quantity");
    await vi.waitFor(() =>
      expect(Number(getComputedStyle(overlays[0] as SVGElement).opacity)).toBeCloseTo(0),
    );
    expect(Number(getComputedStyle(overlays[1] as SVGElement).opacity)).toBeCloseTo(1);
    await userEvent.click(button(/^Next: /));
    expect(dialog()).toHaveAccessibleName("Product · Structure");
    expect(within(dialog()).getByText("Not applicable")).toBeVisible();
    expect(within(dialog()).queryByText("Why this cell is not applicable")).toBeNull();
    await userEvent.click(button("Read evidence"));
    expect(within(dialog()).getByText(cellById("product-structure").maturityNote)).toBeVisible();
    await userEvent.click(button(/^Previous: /));
    expect(dialog()).toHaveAccessibleName("Product · Quantity");
    await userEvent.click(button("Show less"));
    await userEvent.click(button("Close details"));
    expect(document.getElementById("cvt-m-product-quantity")).toHaveFocus();
  });

  it("applies both presses during rapid navigation with motion enabled", async () => {
    await open();
    await commands.emulateMedia({ reducedMotion: null });
    await userEvent.dblClick(button(/^Next: /));
    await vi.waitFor(() => expect(dialog()).toHaveAccessibleName("Product · Structure"));
    expect(within(dialog()).getByText("Not applicable")).toBeVisible();
  });

  it("keeps selection and focus through mobile and desktop transitions", async () => {
    await open("component-condition");
    await userEvent.click(button("Read evidence"));
    await page.viewport(1280, 900);
    const desktop = await screen.findByRole("complementary", { name: "Component · Condition" });
    await vi.waitFor(() => expect(desktop).toHaveFocus());
    expect(document.body.style.overflow).not.toBe("hidden");
    expect(document.querySelector(".cvt-scroll")).not.toHaveAttribute("inert");
    await userEvent.click(within(desktop).getByRole("button", { name: "Close details" }));
    expect(document.getElementById("cvt-co-component-condition")).toHaveFocus();
    await userEvent.keyboard("{Enter}");
    await screen.findByRole("complementary", { name: "Component · Condition" });
    await page.viewport(390, 844);
    await vi.waitFor(() => expect(dialog()).toHaveFocus());
    expect(button("Read evidence")).toBeVisible();
    await userEvent.keyboard("{Escape}");
    await vi.waitFor(() =>
      expect(document.getElementById("cvt-m-component-condition")).toHaveFocus(),
    );
    const other = document.getElementById("cvt-m-component-quantity") as HTMLElement;
    other.focus({ preventScroll: true });
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    expect(other).toHaveFocus();
  });

  it("keeps one history entry through expand, navigation, Back and Forward", async () => {
    await open();
    const length = history.length;
    const entry = history.state.cvtDetail;
    await userEvent.click(button("Read evidence"));
    await userEvent.click(button(/^Next: /));
    expect(history.length).toBe(length);
    history.back();
    await vi.waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(document.getElementById("cvt-m-product-quantity")).toHaveFocus();
    history.forward();
    await vi.waitFor(() => expect(history.state.cvtDetail).toBe(entry));
    expect(screen.queryByRole("dialog")).toBeNull();
    await userEvent.keyboard("{Enter}");
    await vi.waitFor(() => expect(dialog()).toHaveFocus());
    expect(button("Read evidence")).toBeVisible();
    expect(history.length).toBe(length);
  });

  it("drops ?cell= when Forward returns to a closed detail's entry", async () => {
    await open();
    history.back();
    await vi.waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    history.forward();
    await vi.waitFor(() => expect(history.state?.cvtDetail).toBeDefined());
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(cellInUrl()).toBeNull();
  });

  it("drops ?cell= when Back leaves a closed deep link", async () => {
    await page.viewport(390, 844);
    const url = new URL(location.href);
    url.searchParams.set("cell", "product-identity");
    history.replaceState(null, "", url);
    render(<CvTaxonomy initialCell="product-identity" />);
    await vi.waitFor(() => expect(dialog()).toHaveFocus());
    await userEvent.click(button("Close details"));
    await vi.waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(cellInUrl()).toBeNull();
    history.back();
    await vi.waitFor(() => expect(history.state?.cvtDetail).toBeUndefined());
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(cellInUrl()).toBeNull();
  });

  it("reuses the open detail's entry after a reload, so one Back closes it", async () => {
    await open();
    const length = history.length;
    expect(cellInUrl()).toBe("product-identity");
    // a reload keeps the entry's state and URL and mounts afresh from ?cell=
    cleanup();
    render(<CvTaxonomy initialCell="product-identity" />);
    await vi.waitFor(() => expect(dialog()).toHaveFocus());
    expect(history.length).toBe(length);
    history.back();
    await vi.waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(history.state?.cvtDetail).toBeUndefined();
    expect(cellInUrl()).toBeNull();
  });

  it("opens a deep-linked empty cell compactly and keeps its scale visible", async () => {
    await page.viewport(390, 844);
    render(<CvTaxonomy initialCell="material-structure" />);
    await vi.waitFor(() => expect(dialog()).toHaveFocus());
    expect(document.querySelector(".cvt-scroll")).toHaveAttribute("data-chapter", "Material");
    expect(within(dialog()).getByText("Not applicable")).toBeVisible();
    await userEvent.click(button("Close details"));
    await vi.waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(document.getElementById("cvt-m-material-structure")).toHaveFocus();
  });

  it.each(["pointer", "keyboard"] as const)(
    "retains the evidence toggle on %s activation without later stealing focus",
    async (input) => {
      await open();
      const region = dialog();
      for (const name of ["Read evidence", "Show less"]) {
        const toggle = await press(name, input);
        expect(dialog()).toBe(region);
        expect(toggle).toHaveFocus();
        const next = button(/^Next: /);
        next.focus();
        await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        expect(next).toHaveFocus();
      }
      await userEvent.keyboard("{Escape}");
      expect(screen.queryByRole("dialog")).toBeNull();
    },
  );

  it.each([
    [320, 568, "pointer"],
    [320, 568, "keyboard"],
    [844, 390, "pointer"],
    [844, 390, "keyboard"],
  ] as const)(
    "reaches the longest caveat at %i × %i with larger text and %s controls",
    async (width, height, input) => {
      document.documentElement.style.fontSize = "24px";
      await open("material-identity", width, height);
      const cell = cellById("material-identity");
      const region = dialog();
      const failure = () =>
        within(region).getByText("Where it fails").nextElementSibling as HTMLElement;
      expect(failure().textContent).toBe(cell.failureMode);
      expect(region.scrollWidth).toBeLessThanOrEqual(region.clientWidth);
      await scrollTextIntoSheet(failure());
      expect(region.scrollTop).toBeGreaterThan(0);
      expect(region.scrollHeight).toBeGreaterThan(region.clientHeight);
      expect(within(region).queryByRole("button", { name: "TrashNet" })).toBeNull();
      const toggle = await press("Read evidence", input);
      expect(toggle).toHaveFocus();
      await scrollTextIntoSheet(failure());
      for (const name of ["TrashNet", "MultiWaste"]) {
        const method = within(failure()).getByRole("button", { name });
        if (input === "pointer") await userEvent.click(method);
        else {
          method.focus();
          await userEvent.keyboard("{Enter}");
        }
        const popover = document.querySelector(".cvt-cite-pop:popover-open") as HTMLElement;
        const ref = REFERENCES.find((r) => r.key === METHODS.find((m) => m.name === name)?.key);
        expect(ref).toBeDefined();
        expect(within(popover).getByRole("link")).toHaveAttribute("href", ref?.url);
        expect(popover.querySelector(".cvt-cite-apa")?.textContent).toBe(
          ref?.apa.replaceAll("*", ""),
        );
        await userEvent.keyboard("{Escape}");
        expect(dialog()).toBe(region);
      }
      expect(await press("Show less", input)).toHaveFocus();
      await scrollTextIntoSheet(failure());
      await press("Close details", input);
      await vi.waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
      expect(document.getElementById("cvt-m-material-identity")).toHaveFocus();
    },
  );

  it("passes axe in both compact and expanded states", async () => {
    await open("component-structure");
    for (const expanded of [false, true]) {
      if (expanded) await userEvent.click(button("Read evidence"));
      const result = await axe.run(document, {
        runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"] },
      });
      expect(result.violations.map((v) => v.id)).toEqual([]);
    }
  });
});

describe("mobile compact sheet polish", () => {
  it("draws no scroll fog over the compact sheet", async () => {
    await open("component-structure");
    expect(getComputedStyle(dialog(), "::after").content).toBe("none");
  });

  it.each(["product-structure", "material-structure"] as const)(
    "keeps the reason a structural cell has no rating in %s",
    async (id) => {
      await open(id);
      expect(within(dialog()).getByText(cellById(id).maturityNote)).toBeVisible();
    },
  );

  it("keeps the illustration stamp and a short scores clause to two lines", async () => {
    await open("component-structure");
    const note = dialog().querySelector<HTMLElement>(".cvt-illustrative-note");
    expect(note?.firstChild?.textContent).toContain("Illustration · no photo was analysed");
    const lineHeight = Number.parseFloat(getComputedStyle(note as HTMLElement).lineHeight);
    expect((note as HTMLElement).getBoundingClientRect().height).toBeLessThan(lineHeight * 2.1);
  });

  it.each(
    (
      [
        "product-identity",
        "component-quantity",
        "component-structure",
        "component-condition",
        "product-condition",
      ] as const
    ).flatMap((id) => [[id, 390, 844] as const, [id, 844, 390] as const]),
  )(
    "shows the verdict of %s without scrolling at double text size (%i × %i)",
    async (id, width, height) => {
      document.documentElement.style.fontSize = "32px";
      await open(id, width, height);
      const sheet = dialog().getBoundingClientRect();
      // a compound cell's sub-verdicts are part of its verdict, upright and on
      // its side alike
      const verdict = (dialog().querySelector(".cvt-subverdicts") ??
        dialog().querySelector(".cvt-verdict strong")) as HTMLElement;
      await vi.waitFor(() => {
        const line = verdict.getBoundingClientRect();
        expect(line.top).toBeGreaterThanOrEqual(sheet.top);
        expect(line.bottom).toBeLessThanOrEqual(Math.min(sheet.bottom, innerHeight));
      });
    },
  );

  it("shows a split verdict's parts above the buttons on its side at ordinary text", async () => {
    await open("component-structure", 844, 390);
    const parts = dialog().querySelector(".cvt-subverdicts") as HTMLElement;
    const bar = dialog().querySelector(".cvt-detail-controls") as HTMLElement;
    await vi.waitFor(() =>
      expect(parts.getBoundingClientRect().bottom).toBeLessThanOrEqual(
        bar.getBoundingClientRect().top,
      ),
    );
  });

  it("keeps the figure and the sheet one size while stepping through a scale", async () => {
    await open("component-identity");
    const sizes = () => [rect(".cvt-sticky").height, dialog().getBoundingClientRect().height];
    const lap = async () => {
      for (let i = 0; i < cells.filter((c) => c.scale === "Component").length; i++) {
        await userEvent.click(button(/^Next: /));
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
    };
    await lap();
    const settled = sizes();
    for (let i = 0; i < 4; i++) {
      await userEvent.click(button(/^Next: /));
      await vi.waitFor(() => expect(sizes()).toEqual(settled));
    }
  });

  it("sizes the figure for the tallest cell before the first step", async () => {
    await open("component-identity");
    const sizes = () => [rect(".cvt-sticky").height, dialog().getBoundingClientRect().height];
    const first = sizes();
    for (let i = 1; i < cells.filter((c) => c.scale === "Component").length; i++) {
      await userEvent.click(button(/^Next: /));
      await new Promise((resolve) => setTimeout(resolve, 50));
      expect(sizes()).toEqual(first);
    }
  });

  it.each([
    [390, 844],
    [844, 390],
  ])("keeps the drawing beside an open sheet inside its figure at %i × %i", async (w, h) => {
    await open("product-identity", w, h);
    await vi.waitFor(() => {
      const stage = rect(".cvt-stage");
      expect(stage.top).toBeGreaterThanOrEqual(rect(".cvt-sticky").top);
      // held upright the sheet carries the stamp and the figure has no band
      const floor = w < h ? rect(".cvt-sticky").bottom : rect(".cvt-hud-foot").top;
      expect(stage.bottom).toBeLessThanOrEqual(floor + 1);
    });
    if (w < h) expect(document.querySelector(".cvt-hud")).not.toBeVisible();
  });

  it.each([
    ["component-structure", 390, 844],
    ["component-structure", 360, 780],
    ["product-identity", 360, 780],
  ] as const)(
    "shows some of the drawing above the open %s at %i × %i and double text size",
    async (id, width, height) => {
      document.documentElement.style.fontSize = "32px";
      await open(id, width, height);
      await vi.waitFor(() => {
        const stage = rect(".cvt-stage");
        const sheet = dialog().getBoundingClientRect();
        expect(stage.top).toBeGreaterThanOrEqual(0);
        expect(stage.bottom).toBeLessThanOrEqual(sheet.top + 1);
        // a recognisable fan, not a sliver: an eighth of the screen
        expect(stage.height).toBeGreaterThanOrEqual(height / 8);
      });
    },
  );

  it("runs the expanded sheet to the foot of the screen on its side", async () => {
    await open("component-structure", 844, 390);
    await userEvent.click(button("Read evidence"));
    await vi.waitFor(() => expect(dialog().getBoundingClientRect().bottom).toBe(innerHeight));
    expect(dialog().getBoundingClientRect().top).toBe(0);
  });

  it("drops the height floor when the phone turns on its side", async () => {
    await open("component-structure");
    await page.viewport(844, 390);
    await vi.waitFor(() =>
      expect(dialog().getBoundingClientRect().height).toBeLessThanOrEqual(390),
    );
  });
});

// jsdom's focusin fallback pulls a stray focus back to the sheet, which hides
// whether Tab itself wraps; only a real engine moves focus out on Tab
describe("mobile sheet focus ring", () => {
  const controls = () =>
    [...dialog().querySelectorAll<HTMLElement>("button")].filter((b) => b.offsetParent !== null);

  it("wraps Tab from the last control to Close", async () => {
    await open();
    const last = controls().at(-1) as HTMLElement;
    last.focus();
    await userEvent.keyboard("{Tab}");
    expect(button("Close details")).toHaveFocus();
  });

  it("wraps Shift+Tab from the newly focused sheet to the last control", async () => {
    await open();
    await userEvent.tab({ shift: true });
    expect(controls().at(-1)).toHaveFocus();
  });

  it("returns focus to the page, not to an opener taken out of the tab order", async () => {
    const opener = await open();
    opener.setAttribute("tabindex", "-1");
    await userEvent.keyboard("{Escape}");
    await vi.waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(document.activeElement).toBe(document.body);
  });

  it("stays open when a press outside turns into a scroll", async () => {
    await open();
    const fire = (type: string) =>
      document.body.dispatchEvent(new PointerEvent(type, { bubbles: true }));
    fire("pointerdown");
    fire("pointercancel");
    fire("click");
    // a close renders after the event, so give one the time to land
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(screen.queryByRole("dialog")).not.toBeNull();
    // the same press without the cancel is a light dismiss
    fire("pointerdown");
    fire("click");
    await vi.waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });
});
