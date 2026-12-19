import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CellList, CvTaxonomy, frameFor, MaturityKey, Outro } from "./CvTaxonomy";
import { cellById, taskName } from "./data/taxonomy";
import { CHAPTER_FRAMES, cameraTransform, VIEW } from "./frames";
import { matchMediaStub } from "./test-helpers";
import { flyIntoMap, morphBayIntoDetail, withViewTransition } from "./viewTransitions";

/**
 * The detail is an enlargement drawn on the sheet, not a <dialog>: on desktop it
 * takes the narrative column's place rather than floating over the drawing. That
 * means the focus trap, Esc and focus return are the component's own (see
 * useDialogRegion), so unlike the native versions they can actually be asserted
 * here rather than taken on trust.
 */

/** the fan's callout chips are the desktop controls, id `cvt-co-<cellId>`; a chip is
 *  operable only while its scale's scene is on stage, so tests that click one
 *  pin that scene via `debugChapter` */
const trigger = (cellId: string) => document.getElementById(`cvt-co-${cellId}`) as HTMLElement;

it("hero hint points at the scenes' tasks, not at labels the hero fan does not show", () => {
  render(<CvTaxonomy />);
  expect(screen.getByRole("heading", { level: 1 }).parentElement).not.toHaveTextContent(
    /label on the fan/i,
  );
});

describe("detail on the sheet (desktop)", () => {
  const detail = () => screen.findByRole("complementary", { name: /component · identity/i });

  it("opens on a cell click, and shows that cell's verdict", async () => {
    const user = userEvent.setup();
    render(<CvTaxonomy debugChapter="Component" />);

    expect(screen.queryByRole("complementary")).not.toBeInTheDocument();

    await user.click(trigger("component-identity"));

    const region = await detail();
    expect(within(region).getByRole("heading", { level: 1 })).toBeInTheDocument();
    expect(within(region).getByText(/no photo was analysed/i)).toBeInTheDocument();
  });

  it("moves focus into the detail when it opens", async () => {
    const user = userEvent.setup();
    render(<CvTaxonomy debugChapter="Component" />);

    await user.click(trigger("component-identity"));
    expect(await detail()).toHaveFocus();
  });

  it("does not trap focus: the sheet it is drawn on stays usable", async () => {
    const user = userEvent.setup();
    render(<CvTaxonomy debugChapter="Component" />);

    await user.click(trigger("component-identity"));
    const region = await detail();

    // Deliberate. An enlargement drawn ON the sheet is not modal: the drawing,
    // the other eleven cells are still there, and the obvious
    // next thing a reader does is look at another cell. Trapping made the fan's
    // own callouts — the controls — unreachable while a detail was open.
    const outside = document.querySelector<HTMLElement>(".cvt-footer a");
    outside?.focus();
    expect(region.contains(document.activeElement)).toBe(false);
    expect(outside).toHaveFocus();
  });

  it("ignores Esc while focus is elsewhere on the sheet: two details can be open at once, and one keypress must not close both", async () => {
    const user = userEvent.setup();
    render(<CvTaxonomy debugChapter="Component" />);

    await user.click(trigger("component-identity"));
    await detail();
    document.querySelector<HTMLElement>(".cvt-footer a")?.focus();
    await user.keyboard("{Escape}");
    expect(screen.getByRole("complementary")).toBeInTheDocument();
  });

  it("closes on Esc, landing focus back on the cell that opened it", async () => {
    const user = userEvent.setup();
    render(<CvTaxonomy debugChapter="Component" />);

    await user.click(trigger("component-identity"));
    await detail();

    await user.keyboard("{Escape}");

    expect(screen.queryByRole("complementary")).not.toBeInTheDocument();
    // by id, not by node: the detail replaces the column the opener lives in,
    // so the element that comes back is a different node
    expect(trigger("component-identity")).toHaveFocus();
    expect(document.activeElement).not.toBe(document.body);
  });

  it("closes on the detail's own close button", async () => {
    const user = userEvent.setup();
    render(<CvTaxonomy debugChapter="Material" />);

    await user.click(trigger("material-identity"));
    const region = await screen.findByRole("complementary", { name: /material · identity/i });

    await user.click(within(region).getByRole("button", { name: /close details/i }));

    expect(screen.queryByRole("complementary")).not.toBeInTheDocument();
  });

  it("steps to a sibling cell of the same chapter on ArrowRight while the detail has focus", async () => {
    const user = userEvent.setup();
    render(<CvTaxonomy debugChapter="Material" />);

    await user.click(trigger("material-identity"));
    const region = await screen.findByRole("complementary", { name: /material · identity/i });
    expect(region).toHaveFocus();

    await user.keyboard("{ArrowRight}");
    expect(
      await screen.findByRole("complementary", { name: /material · quantity/i }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("complementary", { name: /material · identity/i })).toBeNull();
  });

  it("closes on the browser's Back", async () => {
    const user = userEvent.setup();
    render(<CvTaxonomy debugChapter="Material" />);

    await user.click(trigger("material-identity"));
    await screen.findByRole("complementary", { name: /material · identity/i });
    const entry = history.state?.cvtDetail;
    expect(entry).toBeTruthy();

    await act(async () => {
      history.back();
      await new Promise((r) => setTimeout(r, 50));
    });
    expect(screen.queryByRole("complementary")).not.toBeInTheDocument();
    expect(history.state?.cvtDetail).not.toBe(entry);
  });

  it("names the open cell in the address bar, and drops it on close", async () => {
    const user = userEvent.setup();
    render(<CvTaxonomy debugChapter="Material" />);
    await user.click(trigger("material-identity"));
    const region = await screen.findByRole("complementary", { name: /material · identity/i });
    expect(new URL(location.href).searchParams.get("cell")).toBe("material-identity");
    await user.click(within(region).getByRole("button", { name: /close details/i }));
    expect(new URL(location.href).searchParams.has("cell")).toBe(false);
  });

  it("keeps one history entry however many details are opened and closed with ×", async () => {
    const user = userEvent.setup();
    render(<CvTaxonomy debugChapter="Material" />);
    const lengths: number[] = [];

    for (let i = 0; i < 3; i++) {
      await user.click(trigger("material-identity"));
      const region = await screen.findByRole("complementary", { name: /material · identity/i });
      await user.click(within(region).getByRole("button", { name: /close details/i }));
      lengths.push(history.length);
    }

    expect(new Set(lengths).size).toBe(1);
  });

  it("closes on a press on the sheet outside it, but not on a press on a control", async () => {
    const user = userEvent.setup();
    const { container } = render(<CvTaxonomy debugChapter="Material" />);

    await user.click(trigger("material-identity"));
    const region = await screen.findByRole("complementary", { name: /material · identity/i });

    // a control outside is that control's business: a chapter stop navigates
    const chapters = screen.getByRole("navigation", { name: "Scenes" });
    await user.click(within(chapters).getByRole("button", { name: /^component$/i }));
    expect(screen.getByRole("complementary")).toBeInTheDocument();

    // open ground on the sheet dismisses the detail the reader is in — the press
    // is scoped to whichever region holds focus, so put focus back first (the
    // toggle above took it), as clicking into the detail would
    region.focus();
    await user.click(container.querySelector(".cvt-outro h2") as HTMLElement);
    expect(screen.queryByRole("complementary")).not.toBeInTheDocument();
  });

  it("dismisses only the detail that owns focus when two are open", async () => {
    // Act one's docked detail and act two's inline one can be open together, so
    // a background press must be scoped the way Esc is: one press, one close.
    const user = userEvent.setup();
    const { container } = render(<CvTaxonomy debugChapter="Material" />);

    await user.click(trigger("material-identity"));
    await screen.findByRole("complementary", { name: /material · identity/i });
    await user.click(document.getElementById("cvt-mx-component-quantity") as HTMLElement);
    await screen.findByRole("complementary", { name: /component · quantity/i });

    await user.click(container.querySelector(".cvt-outro h2") as HTMLElement);

    expect(screen.queryByRole("complementary", { name: /component · quantity/i })).toBeNull();
    expect(screen.getByRole("complementary", { name: /material · identity/i })).toBeInTheDocument();
  });

  it("deep-links straight into a cell's detail via initialCell", async () => {
    const cell = cellById("material-quantity");
    render(<CvTaxonomy initialCell={cell.id} />);

    const region = await screen.findByRole("complementary", { name: /material · quantity/i });
    expect(within(region).getByRole("heading", { level: 1 })).toHaveTextContent(cell.task);
    expect(within(region).getByText(/illustration/i)).toBeInTheDocument();
  });

  it("defines EoL before source copy uses the abbreviation", async () => {
    render(<CvTaxonomy initialCell="product-identity" debugChapter="Product" />);

    const region = await screen.findByRole("complementary", { name: /product · identity/i });
    expect(region.querySelector(".cvt-term-note")).toHaveTextContent(
      /End-of-life \(EoL\) means after a product has been used/i,
    );
  });

  it("offers a deep-link return to the start", async () => {
    const user = userEvent.setup();
    const scrollTo = vi.spyOn(window, "scrollTo").mockImplementation(() => {});
    render(<CvTaxonomy initialCell="material-quantity" />);

    const region = await screen.findByRole("complementary", { name: /material · quantity/i });
    await user.click(within(region).getByRole("button", { name: "Go to the start of the page" }));

    expect(scrollTo).toHaveBeenCalledWith({ top: 0, behavior: "smooth" });
    expect(screen.queryByRole("complementary")).not.toBeInTheDocument();
    scrollTo.mockRestore();
  });

  it("lands focus on the deep-linked cell's own callout when its detail closes", async () => {
    // a deep link has no opener to return to; the cell's chip stands in, and
    // the link has scrolled its chapter on stage so the chip is operable
    const user = userEvent.setup();
    render(<CvTaxonomy initialCell="material-quantity" debugChapter="Material" />);
    const region = await screen.findByRole("complementary", { name: /material · quantity/i });
    region.focus();
    await user.keyboard("{Escape}");
    expect(trigger("material-quantity")).toHaveFocus();
  });

  it("ignores an initialCell that names no cell, rather than throwing", () => {
    render(<CvTaxonomy initialCell="not-a-cell" />);
    expect(screen.queryByRole("complementary")).not.toBeInTheDocument();
  });
});

describe("detail as a sheet (mobile)", () => {
  // Modality follows the layout, not the act: the mobile detail covers the
  // drawing it belongs to, so unlike the desktop one it is a real modal.
  const mobile = () => {
    window.matchMedia = matchMediaStub((q) => q.includes("max-width"));
  };

  it("is a modal dialog, and keeps Tab inside itself", async () => {
    mobile();
    const user = userEvent.setup();
    render(<CvTaxonomy initialCell="component-identity" />);

    const dialog = await screen.findByRole("dialog");
    expect(dialog).toHaveAttribute("aria-modal", "true");

    for (let i = 0; i < 12; i++) await user.tab();
    expect(dialog.contains(document.activeElement)).toBe(true);
  });

  it("lists each scene's cells as buttons, since the phone's fan has no chips", async () => {
    mobile();
    const user = userEvent.setup();
    const { container } = render(<CvTaxonomy />);
    expect(container.querySelector(".cvt-co")).toBeNull();

    const product = container.querySelector("#cvt-ch-Product") as HTMLElement;
    await user.click(within(product).getByRole("button", { name: /^Product · Identity/ }));
    expect(await screen.findByRole("dialog", { name: /product · identity/i })).toBeInTheDocument();
  });

  it("takes the scenes behind it out of the accessibility tree while it is open", async () => {
    // The trap only catches Tab and focus; a browse cursor walks the DOM. `inert`
    // is what actually removes the scenes' controls from behind the sheet.
    mobile();
    const user = userEvent.setup();
    const { container } = render(<CvTaxonomy initialCell="component-identity" />);
    const scenes = container.querySelector(".cvt-scroll") as HTMLElement;

    const dialog = await screen.findByRole("dialog");
    expect(scenes).toHaveAttribute("inert");

    await user.click(within(dialog).getByRole("button", { name: /close details/i }));
    expect(scenes).not.toHaveAttribute("inert");
  });

  it("pulls focus back when something outside it takes focus", async () => {
    mobile();
    render(<CvTaxonomy initialCell="component-identity" />);
    const dialog = await screen.findByRole("dialog");

    document.querySelector<HTMLElement>(".cvt-footer a")?.focus();
    expect(dialog.contains(document.activeElement)).toBe(true);
  });
});

describe("theme has a single owner", () => {
  it("follows the theme prop, and keeps following it when it changes", () => {
    const { container, rerender } = render(<CvTaxonomy theme="light" />);
    const island = () => container.querySelector(".cvt");

    expect(island()).toHaveAttribute("data-theme", "light");

    // seeding state from the prop froze it at mount: the island never followed
    rerender(<CvTaxonomy theme="dark" />);
    expect(island()).toHaveAttribute("data-theme", "dark");
  });

  it("stamps an explicit theme on <html>, so the page behind the island matches", () => {
    render(<CvTaxonomy theme="dark" />);
    expect(document.documentElement).toHaveAttribute("data-theme", "dark");
    expect(document.documentElement.style.colorScheme).toBe("dark");
  });

  it("leaves the host document alone when no theme is forced", () => {
    document.documentElement.removeAttribute("data-theme");
    document.documentElement.style.colorScheme = "";

    render(<CvTaxonomy />);

    expect(document.documentElement).not.toHaveAttribute("data-theme");
    expect(document.documentElement.style.colorScheme).toBe("");
  });

  it("restores the host document on unmount", () => {
    document.documentElement.removeAttribute("data-theme");
    const meta = document.head.appendChild(document.createElement("meta"));
    meta.name = "theme-color";
    meta.content = "#f7f8f5";
    const { unmount } = render(<CvTaxonomy theme="dark" />);
    expect(document.documentElement).toHaveAttribute("data-theme", "dark");
    expect(meta.content).not.toBe("#f7f8f5");

    unmount();
    expect(document.documentElement).not.toHaveAttribute("data-theme");
    expect(meta.content).toBe("#f7f8f5");
    meta.remove();
  });

  // There is no in-page theme control: `?theme=` wins, and without it the OS
  // decides.
  it("offers no theme control", () => {
    render(<CvTaxonomy theme="light" />);
    expect(screen.queryByRole("button", { name: /theme/i })).not.toBeInTheDocument();
  });
});

// Force reduced motion ON (so the camera cuts instantly and is deterministic),
// everything else OFF (desktop). Restore is handled by the shared afterEach.
function forceReducedMotion() {
  window.matchMedia = matchMediaStub((query) => query.includes("prefers-reduced-motion"));
}

/** the camera, as the transform it sets on the drawing's box */
const camera = (container: HTMLElement) =>
  (container.querySelector(".cvt-cam") as HTMLElement).style.transform;

describe("camera framing (desktop)", () => {
  // The camera holds the chapter's own frame, not the envelope of every chapter:
  // the hero's fan is assembled and unannotated, so VIEW drew it small inside a
  // frame sized for parts that have not moved yet.
  it("starts framed on the product itself, not on the whole envelope", async () => {
    forceReducedMotion();
    const { container } = render(<CvTaxonomy />);
    await waitFor(() => expect(camera(container)).toBe(cameraTransform(CHAPTER_FRAMES.hero)));
  });

  it("zooms to a cell's frame when its panel opens, and back home on close", async () => {
    forceReducedMotion();
    const user = userEvent.setup();
    // the zoom holds while the reader is in the cell's own chapter
    const { container } = render(<CvTaxonomy debugChapter="Component" />);

    await user.click(trigger("component-quantity"));
    await screen.findByRole("complementary");
    await waitFor(() =>
      expect(camera(container)).toBe(cameraTransform(frameFor("component-quantity"))),
    );

    await user.keyboard("{Escape}");
    expect(camera(container)).toBe(cameraTransform(CHAPTER_FRAMES.Component));
  });

  it("pulls the camera home once the reader scrolls on to another chapter", async () => {
    forceReducedMotion();
    const user = userEvent.setup();
    const { container, rerender } = render(<CvTaxonomy debugChapter="Component" />);
    await user.click(trigger("component-quantity"));
    await screen.findByRole("complementary");
    await waitFor(() =>
      expect(camera(container)).toBe(cameraTransform(frameFor("component-quantity"))),
    );

    // the sheet is not locked: the next chapter arrives under the docked detail,
    // and its frame would point at parts that have since drifted
    rerender(<CvTaxonomy debugChapter="Material" />);
    expect(camera(container)).toBe(cameraTransform(CHAPTER_FRAMES.Material));
    expect(screen.getByRole("complementary")).toBeInTheDocument();
  });

  it("mounts a deep link with the camera at home, then dives to the part", async () => {
    const { container } = render(
      <CvTaxonomy initialCell="material-condition" debugChapter="Material" />,
    );
    expect(camera(container)).toBe(cameraTransform(VIEW));
    await waitFor(() =>
      expect(camera(container)).toBe(cameraTransform(frameFor("material-condition"))),
    );
  });

  it("frames the fan on a cell opened via the initialCell deep link", async () => {
    forceReducedMotion();
    const { container } = render(
      <CvTaxonomy initialCell="material-condition" debugChapter="Material" />,
    );
    await waitFor(() =>
      expect(camera(container)).toBe(cameraTransform(frameFor("material-condition"))),
    );
  });
});

describe("body scroll lock", () => {
  it("leaves the sheet scrollable under a desktop detail: non-modal in ARIA, non-modal in behaviour", async () => {
    const user = userEvent.setup();
    render(<CvTaxonomy debugChapter="Component" />);
    await user.click(trigger("component-identity"));
    await screen.findByRole("complementary");
    expect(document.body.style.overflow).toBe("");
  });

  it("locks the page under the mobile sheet, which covers it, and restores it on close", async () => {
    window.matchMedia = matchMediaStub((q) => q.includes("max-width"));
    const user = userEvent.setup();
    render(<CvTaxonomy initialCell="component-identity" />);
    await screen.findByRole("dialog");
    expect(document.body.style.overflow).toBe("hidden");

    await user.keyboard("{Escape}");
    expect(document.body.style.overflow).toBe("");
  });
});

describe("panel progressive disclosure", () => {
  it("shows the failure mode up front and tucks rubric marks into a closed details", async () => {
    render(<CvTaxonomy initialCell="component-structure" />);
    const dialog = await screen.findByRole("complementary");

    // primary: failure mode is not inside the collapsible
    const failure = within(dialog).getByText(/where it fails/i);
    expect(failure.closest("details")).toBeNull();

    // secondary: rubric marks live inside a closed <details>
    const rubric = within(dialog).getByText(/rubric marks \(/i);
    const details = rubric.closest("details");
    expect(details).not.toBeNull();
    expect(details).not.toHaveAttribute("open");
  });
});

describe("withViewTransition", () => {
  it("runs the callback directly when the API is unavailable", () => {
    let ran = false;
    withViewTransition(() => {
      ran = true;
    }, true);
    expect(ran).toBe(true);
  });

  it("swallows an aborted transition instead of leaving a rejected promise", async () => {
    // The browser aborts a transition when, say, the viewport resizes mid-morph,
    // and rejects its `ready` promise. The panel still opens, so that is not an error.
    const unhandled: unknown[] = [];
    const onUnhandled = (reason: unknown) => unhandled.push(reason);
    process.on("unhandledRejection", onUnhandled);
    (
      document as unknown as { startViewTransition?: (cb: () => void) => unknown }
    ).startViewTransition = (cb) => {
      cb();
      return { ready: Promise.reject(new DOMException("aborted", "InvalidStateError")) };
    };
    try {
      withViewTransition(() => {}, true);
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(unhandled).toEqual([]);
    } finally {
      process.off("unhandledRejection", onUnhandled);
      (document as unknown as { startViewTransition?: unknown }).startViewTransition = undefined;
    }
  });

  it("runs the update through startViewTransition when the API exists", async () => {
    // openCell passes !reduceMotion, so the API path needs motion ON. The default
    // matchMedia stub (restored after every test) already returns matches:false.
    const calls: Array<() => void> = [];
    (
      document as unknown as { startViewTransition?: (cb: () => void) => void }
    ).startViewTransition = (cb) => {
      calls.push(cb);
      cb();
      return undefined as never;
    };
    try {
      const user = userEvent.setup();
      render(<CvTaxonomy debugChapter="Component" />);
      await user.click(trigger("component-identity"));
      expect(await screen.findByRole("complementary")).toBeInTheDocument();
      expect(calls.length).toBeGreaterThan(0);
    } finally {
      (document as unknown as { startViewTransition?: unknown }).startViewTransition = undefined;
    }
  });
});

describe("flyIntoMap", () => {
  it("names each chip for the old snapshot and its matrix cell for the new one", () => {
    render(<CvTaxonomy debugChapter="Material" />);
    const chip = document.getElementById("cvt-co-material-identity") as HTMLElement;
    const cell = document.getElementById("cvt-mx-material-identity") as HTMLElement;
    const seen: string[] = [];
    (
      document as unknown as { startViewTransition?: (cb: () => void) => unknown }
    ).startViewTransition = (cb) => {
      seen.push(`before: chip ${chip.style.viewTransitionName}`);
      cb();
      seen.push(
        `after: cell ${cell.style.viewTransitionName}, chip ${chip.style.viewTransitionName || "none"}`,
      );
      return undefined;
    };
    try {
      flyIntoMap(["material-identity"]);
      expect(seen).toEqual([
        "before: chip cvt-fly-material-identity",
        "after: cell cvt-fly-material-identity, chip none",
      ]);
    } finally {
      (document as unknown as { startViewTransition?: unknown }).startViewTransition = undefined;
    }
  });

  it("does nothing where the browser has no view transitions", () => {
    render(<CvTaxonomy debugChapter="Material" />);
    expect(() => flyIntoMap(["material-identity"])).not.toThrow();
  });
});

describe("the closing flight", () => {
  // counts the transitions started, without running any
  const spy = () => {
    const calls: number[] = [];
    (document as unknown as { startViewTransition?: () => unknown }).startViewTransition = () => {
      calls.push(1);
      return undefined;
    };
    return calls;
  };
  afterEach(() => {
    (document as unknown as { startViewTransition?: unknown }).startViewTransition = undefined;
  });

  it("starts once, crossing from the Material scene into the map", () => {
    const calls = spy();
    const { rerender } = render(<CvTaxonomy debugChapter="Material" />);
    rerender(<CvTaxonomy debugChapter="outro" />);
    expect(calls).toHaveLength(1);
  });

  it("stays put on any other step, and backwards", () => {
    const calls = spy();
    const { rerender } = render(<CvTaxonomy debugChapter="Component" />);
    rerender(<CvTaxonomy debugChapter="Material" />);
    rerender(<CvTaxonomy debugChapter="Component" />);
    expect(calls).toHaveLength(0);
  });

  it("stays put with reduced motion", () => {
    forceReducedMotion();
    const calls = spy();
    const { rerender } = render(<CvTaxonomy debugChapter="Material" />);
    rerender(<CvTaxonomy debugChapter="outro" />);
    expect(calls).toHaveLength(0);
  });

  it("stays put on a phone, which has no chips", () => {
    window.matchMedia = matchMediaStub((q) => q.includes("max-width"));
    const calls = spy();
    const { rerender } = render(<CvTaxonomy debugChapter="Material" />);
    rerender(<CvTaxonomy debugChapter="outro" />);
    expect(calls).toHaveLength(0);
  });
});

describe("what each cell is missing", () => {
  it.each(["Product", "Material"] as const)(
    "does not rate %s connections in a phone list",
    (scale) => {
      render(<CellList scale={scale} onOpen={() => {}} />);
      const button = screen.getByRole("button", { name: new RegExp(`${scale} · Structure`) });
      expect(button).toHaveAccessibleName(/not applicable/i);
      expect(button).not.toHaveAccessibleName(/absent/i);
    },
  );

  it("gives the two empty cells one state and one pointer wherever they appear", async () => {
    const user = userEvent.setup();
    const pointer = taskName(cellById("product-structure"));
    render(<CellList scale="Product" onOpen={() => {}} />);
    render(<CvTaxonomy initialCell="product-structure" />);
    const detail = await screen.findByRole("complementary", { name: /product · structure/i });
    expect(within(detail).getByRole("heading", { level: 1 })).toHaveTextContent(pointer);
    expect(detail).toHaveTextContent("Not applicable");
    expect(detail).toHaveTextContent("Why this cell is not applicable");
    const list = document.getElementById("cvt-m-product-structure") as HTMLElement;
    expect(list).toHaveTextContent(pointer);
    expect(list).toHaveAccessibleName(/Not applicable/);
    const bay = document.querySelector('.cvt-mx-cell[data-ghost="true"]') as HTMLElement;
    expect(bay).toHaveTextContent(pointer);
    expect(bay).toHaveAccessibleName(new RegExp(`Not applicable\\. ${pointer}`));
    expect(screen.getByText(/two hatched cells/)).toHaveTextContent(
      `The two hatched cells are not applicable: c${pointer.slice(1)}`,
    );
    await user.click(screen.getByRole("button", { name: /plain table/i }));
    const row = screen.getByRole("row", { name: /Product Structure/ });
    expect(row).toHaveTextContent(pointer);
    expect(row).toHaveTextContent("Not applicable");
    expect(document.body).not.toHaveTextContent(/no rating/);
  });

  it("spells out each letter in a phone list, without saying it twice", () => {
    render(<CellList scale="Component" onOpen={() => {}} />);
    const split = screen.getByRole("button", { name: /Component · Structure/ });
    expect(split.querySelector(".cvt-mcell-verdict")).toHaveTextContent(
      "Partial / Plausible-but-unvalidated",
    );
    // the name is the visible text, which states the verdict once
    expect(split).toHaveAccessibleName(
      /^[^:]*Partial \/ Plausible-but-unvalidated P \/ U Open details\.$/,
    );
    expect(split).not.toHaveAccessibleName(/unvalidated .*unvalidated/);
  });

  it("does not light the Absent rung for a connections placeholder", async () => {
    const user = userEvent.setup();
    render(<CvTaxonomy debugChapter="Product" />);
    await user.hover(trigger("product-structure"));
    expect(document.querySelector('.cvt-rung[data-verdict="A"]')).toHaveAttribute(
      "data-reading",
      "false",
    );
  });

  it("sets data-split on .cvt-instrument only while a split chip is pointed at", async () => {
    const user = userEvent.setup();
    render(<CvTaxonomy debugChapter="Component" />);
    const instrument = document.querySelector(".cvt-instrument");
    await user.hover(trigger("component-identity"));
    expect(instrument).toHaveAttribute("data-split", "false");
    await user.hover(trigger("component-structure"));
    expect(instrument).toHaveAttribute("data-split", "true");
  });

  it("is in each matrix cell's name, after the letter it shows", () => {
    render(<CvTaxonomy debugChapter="outro" />);
    const cell = document.getElementById("cvt-mx-component-structure") as HTMLElement;
    expect(cell.getAttribute("aria-label")).toMatch(
      /^P \/ U no agreed categories yet, likely to fall short on field photos\. Component · Structure: /,
    );
  });

  it("is a row in the detail, named per sub-task in a compound cell", async () => {
    const { unmount } = render(<CvTaxonomy initialCell="product-identity" />);
    const plain = await screen.findByRole("complementary");
    expect(within(plain).getByText("What is missing").nextElementSibling).toHaveTextContent(
      "Fell short on field photos",
    );
    unmount();

    render(<CvTaxonomy initialCell="component-structure" />);
    const compound = await screen.findByRole("complementary");
    const row = within(compound).getByText("What is missing").nextElementSibling as HTMLElement;
    expect(row).toHaveTextContent(
      "Finding and outlining parts: likely to fall short on field photos",
    );
    expect(row).toHaveTextContent("How parts attach: no agreed categories yet");
  });

  it("has no row when the cell is structurally empty", async () => {
    render(<CvTaxonomy initialCell="product-structure" />);
    const detail = await screen.findByRole("complementary");
    expect(within(detail).queryByText("What is missing")).toBeNull();
    expect(detail).toHaveTextContent(/not applicable/i);
    expect(detail).not.toHaveTextContent(/A: Absent/);
    expect(within(detail).queryByText("How to use the result")).toBeNull();
  });
});

describe("real-model mode", () => {
  it("offers one real-photo panel per scale scene, folded", () => {
    render(<CvTaxonomy />);
    for (const scale of ["Product", "Component", "Material"]) {
      const scene = document.getElementById(`cvt-ch-${scale}`) as HTMLElement;
      expect(within(scene).getByRole("button", { name: /try your own photo/i })).toHaveAttribute(
        "aria-expanded",
        "false",
      );
    }
  });
});

describe("per-cell share", () => {
  it("copies a deep link to this cell to the clipboard", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    const user = userEvent.setup();
    // user-event's setup() installs its own clipboard stub, so the mock must be
    // defined after that (and jsdom's navigator.clipboard is a getter-only
    // accessor, so it must be redefined rather than assigned).
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    Object.assign(navigator, { share: undefined });

    // the theme survives; the dev-only scene pin and the skip-link fragment do not
    // biome-ignore lint/security/noSecrets: a page URL, not a credential
    history.replaceState(null, "", "/?theme=dark&scene=2#cvt-matrix");

    render(<CvTaxonomy initialCell="material-condition" />);
    const dialog = await screen.findByRole("complementary");
    await user.click(within(dialog).getByRole("button", { name: /copy link/i }));

    history.replaceState(null, "", "/");
    expect(writeText).toHaveBeenCalledWith(
      `${location.origin}/?theme=dark&cell=material-condition`,
    );
  });

  it("offers no share button without a share sheet or clipboard", async () => {
    Object.defineProperty(navigator, "clipboard", { value: undefined, configurable: true });
    Object.assign(navigator, { share: undefined });

    render(<CvTaxonomy initialCell="material-condition" />);
    const dialog = await screen.findByRole("complementary");

    expect(within(dialog).queryByRole("button", { name: /copy link|share link/i })).toBeNull();
  });
});

describe("container-driven layout", () => {
  it("switches to the compact fan when the container is narrow", () => {
    const callbacks: Array<(entries: unknown) => void> = [];
    class RO {
      cb: (entries: unknown) => void;
      constructor(cb: (entries: unknown) => void) {
        this.cb = cb;
        callbacks.push(cb);
      }
      observe() {}
      disconnect() {}
      unobserve() {}
    }
    const savedRO = globalThis.ResizeObserver;
    globalThis.ResizeObserver = RO as unknown as typeof ResizeObserver;
    try {
      const { container } = render(<CvTaxonomy />);
      // desktop by default (no measurement / wide fallback)
      // simulate the observer reporting a 390px container
      const root = container.querySelector(".cvt") as HTMLElement;
      // React 19 batches this state update into a microtask since it's dispatched
      // outside a React-managed event; act() flushes it before the assertion below.
      act(() => {
        for (const cb of callbacks) cb([{ contentRect: { width: 390 }, target: root }]);
      });
      expect(container.querySelector(".cvt-fan-compact")).toBeInTheDocument();
    } finally {
      globalThis.ResizeObserver = savedRO;
    }
  });
});

describe("the chapter rail is navigation, not decoration", () => {
  // The fan's chips are gated to their chapter's plateau, so without an operable
  // rail a desktop keyboard user cannot reach the Component or Material cells at
  // all: only scrolling brings them on stage.
  it("gives every scale a real control, and the closing figure a link", () => {
    window.matchMedia = matchMediaStub(() => false); // desktop
    render(<CvTaxonomy />);
    const rail = screen.getByRole("navigation", { name: "Scenes" });
    for (const scale of ["Product", "Component", "Material"]) {
      expect(within(rail).getByRole("button", { name: scale })).toBeInTheDocument();
    }
    expect(within(rail).getByRole("link", { name: /the map/i })).toHaveAttribute(
      "href",
      "#cvt-matrix",
    );
  });

  it("marks the current scene, the map included", () => {
    window.matchMedia = matchMediaStub(() => false);
    render(<CvTaxonomy debugChapter="outro" />);
    const rail = screen.getByRole("navigation", { name: "Scenes" });
    expect(within(rail).getByRole("link", { name: /the map/i })).toHaveAttribute(
      "aria-current",
      "true",
    );
    expect(within(rail).getByRole("button", { name: "Material" })).not.toHaveAttribute(
      "aria-current",
    );
  });

  it("scrolls to a scale's scene when its stop is activated", async () => {
    window.matchMedia = matchMediaStub(() => false);
    // jsdom has no scrollIntoView
    const scrolled: Element[] = [];
    Element.prototype.scrollIntoView = function (this: Element) {
      scrolled.push(this);
    };
    try {
      render(<CvTaxonomy />);
      const rail = screen.getByRole("navigation", { name: "Scenes" });
      await userEvent.click(within(rail).getByRole("button", { name: "Material" }));
      expect(scrolled.at(-1)).toHaveAttribute("id", "cvt-ch-Material");
    } finally {
      delete (Element.prototype as { scrollIntoView?: unknown }).scrollIntoView;
    }
  });
});

describe("reader-check guidance", () => {
  it("keeps the checks and adjustment qualification in the map's Partial key", () => {
    render(<MaturityKey />);
    expect(
      screen.getByText(
        /a method exists\. It needs adjustment or human checks, or works less well in a different setting\./i,
      ),
    ).toBeInTheDocument();
  });

  it("links the label-reading counts to the study and table beside the scene", () => {
    render(<CvTaxonomy debugChapter="Product" />);
    const scene = document.getElementById("cvt-ch-Product") as HTMLElement;
    expect(
      within(scene).getByRole("button", { name: "Sterkens et al., 2023, Table 3" }),
    ).toHaveAttribute("popovertarget");
  });
});

describe("the map key", () => {
  it("names the empty Strong rung and where the map draws it", () => {
    render(<MaturityKey />);
    expect(
      screen.getByRole("list", { name: "Maturity letter key" }).firstElementChild,
    ).toHaveTextContent(
      "S Strong: no task reaches it; it is the dashed line at the top of each bay.",
    );
  });
});

describe("the plain table", () => {
  it("keeps the rubric key out of its scroll box, as the table's description", () => {
    render(<Outro />);
    const table = document.querySelector(".cvt-tablewrap table") as HTMLElement;
    expect(table).toHaveAccessibleDescription(/^The first mark describes the evidence\./);
    expect(table.querySelector("caption")).not.toHaveTextContent(/first mark/);
  });

  it("keeps a space between the key's sentences", () => {
    render(<Outro />);
    expect(document.getElementById("cvt-table-key")).toHaveTextContent(
      /similar products\. N: tested on one type/,
    );
  });
});

describe("the map caption", () => {
  it("keeps contribution guidance and its privacy warning in one closed disclosure", () => {
    render(<Outro />);
    const disclosure = screen.getByText("Contribute product evidence").closest("details");
    expect(disclosure).not.toHaveAttribute("open");
    expect(disclosure).toContainElement(screen.getByText(/R9lab uploads are public/));
    expect(disclosure).toContainElement(
      screen.getByRole("link", { name: "collection guide", hidden: true }),
    );
  });
});

describe("the plain-table twin", () => {
  it.each(["Product", "Material"])(
    "does not give %s connections an Absent rating",
    async (scale) => {
      const user = userEvent.setup();
      render(<Outro />);
      await user.click(screen.getByRole("button", { name: /plain table/i }));
      const row = screen.getByRole("row", { name: new RegExp(`${scale} Structure`) });
      expect(row).toHaveTextContent("Not applicable");
      expect(row).not.toHaveTextContent("Absent");
    },
  );

  // The only native <dialog> left on the sheet, and the sole consumer of the
  // showModal/close emulation in test-setup — so its contract is asserted here
  // rather than assumed.
  it("opens on its own control, closes, and hands focus back to it", async () => {
    const user = userEvent.setup();
    const { container } = render(<Outro />);
    const dialog = container.querySelector("dialog") as HTMLDialogElement;
    expect(dialog.hasAttribute("open")).toBe(false);

    const opener = screen.getByRole("button", { name: /plain table/i });
    await user.click(opener);
    expect(dialog.hasAttribute("open")).toBe(true);
    expect(within(dialog).getByRole("table")).toBeInTheDocument();

    await user.click(within(dialog).getByRole("button", { name: /close table view/i }));
    expect(dialog.hasAttribute("open")).toBe(false);
    expect(opener).toHaveFocus();
  });

  it("closes on Esc", async () => {
    const user = userEvent.setup();
    const { container } = render(<Outro />);
    const dialog = container.querySelector("dialog") as HTMLDialogElement;

    await user.click(screen.getByRole("button", { name: /plain table/i }));
    await user.keyboard("{Escape}");

    expect(dialog.hasAttribute("open")).toBe(false);
  });
});

describe("the footer", () => {
  it("links the accessibility statement and the privacy page", () => {
    render(<CvTaxonomy />);
    const footer = document.querySelector(".cvt-footer") as HTMLElement;
    expect(within(footer).getByRole("link", { name: "Statement" })).toHaveAttribute(
      "href",
      expect.stringMatching(/\/accessibility\.html$/),
    );
    expect(within(footer).getByRole("link", { name: "No tracking" })).toHaveAttribute(
      "href",
      expect.stringMatching(/\/privacy\.html$/),
    );
  });
});

describe("morphBayIntoDetail", () => {
  type Doc = { startViewTransition?: unknown };
  const stub = (fn: unknown) => {
    (document as unknown as Doc).startViewTransition = fn;
  };
  afterEach(() => stub(undefined));

  const bay = () => {
    const el = document.createElement("button");
    document.body.append(el);
    return el;
  };

  it("names the bay for the old snapshot, the detail head for the new, and clears both", async () => {
    const el = bay();
    const head = document.createElement("div");
    head.className = "cvt-inline-head";
    let finish: () => void = () => {};
    const finished = new Promise<void>((resolve) => {
      finish = resolve;
    });
    const seen: string[] = [];
    stub((cb: () => void) => {
      seen.push(`before: ${el.style.viewTransitionName}`);
      cb();
      seen.push(
        `after: bay ${el.style.viewTransitionName || "none"}, head ${head.style.viewTransitionName}`,
      );
      return { ready: Promise.resolve(), finished };
    });
    morphBayIntoDetail(el, () => document.body.append(head));
    expect(seen).toEqual(["before: cvt-bay", "after: bay none, head cvt-bay"]);
    expect(document.documentElement).toHaveClass("cvt-bay-morphing");
    finish();
    await finished;
    await Promise.resolve();
    expect(document.documentElement).not.toHaveClass("cvt-bay-morphing");
    expect(head.style.viewTransitionName).toBe("");
    expect(el.style.viewTransitionName).toBe("");
  });

  it("clears the names when the transition is aborted", async () => {
    const el = bay();
    stub((cb: () => void) => {
      cb();
      return {
        ready: Promise.reject(new DOMException("x")),
        finished: Promise.reject(new DOMException("x")),
      };
    });
    morphBayIntoDetail(el, () => {});
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(el.style.viewTransitionName).toBe("");
  });

  it("keeps the bay's name when a closing flight on the same cell finishes mid-morph", async () => {
    const chip = document.createElement("div");
    chip.id = "cvt-co-x";
    const el = bay();
    el.id = "cvt-mx-x";
    document.body.append(chip);
    let endFlight: () => void = () => {};
    const flight = new Promise<void>((resolve) => {
      endFlight = resolve;
    });
    stub((cb: () => void) => {
      cb();
      return { ready: Promise.resolve(), finished: flight };
    });
    flyIntoMap(["x"]);
    // the morph's old snapshot is not taken yet when the skipped flight settles
    stub(() => ({ ready: Promise.resolve(), finished: new Promise(() => {}) }));
    morphBayIntoDetail(el, () => {});
    endFlight();
    await flight;
    await Promise.resolve();
    expect(el.style.viewTransitionName).toBe("cvt-bay");
  });

  it("lets only the latest morph clean up", async () => {
    let endFirst: () => void = () => {};
    const first = new Promise<void>((resolve) => {
      endFirst = resolve;
    });
    stub(() => ({ ready: Promise.resolve(), finished: first }));
    const a = bay();
    morphBayIntoDetail(a, () => {});
    stub(() => ({ ready: Promise.resolve(), finished: new Promise(() => {}) }));
    const b = bay();
    morphBayIntoDetail(b, () => {});
    // the first bay's name came off when the second morph began: never two cvt-bay names
    expect(a.style.viewTransitionName).toBe("");
    endFirst();
    await first;
    await Promise.resolve();
    expect(b.style.viewTransitionName).toBe("cvt-bay");
    expect(document.documentElement).toHaveClass("cvt-bay-morphing");
  });

  it("skips the transition under reduced motion and just runs the update", () => {
    window.matchMedia = matchMediaStub((q) => q.includes("reduce"));
    const start = vi.fn();
    stub(start);
    const run = vi.fn();
    morphBayIntoDetail(bay(), run);
    expect(start).not.toHaveBeenCalled();
    expect(run).toHaveBeenCalledOnce();
  });
});
