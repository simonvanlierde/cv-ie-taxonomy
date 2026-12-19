import { act, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RealPhoto } from "./RealPhoto";
import { type RealModel, toBoxes } from "./realModels";

/** a model that answers at once, so no weights are downloaded in a test */
const fake = (run: RealModel["run"]): RealModel => ({
  name: "Fake detector",
  what: "a stand-in",
  task: "find the parts",
  size: "nothing",
  source: "nowhere",
  run,
});

// jsdom has no object URLs
beforeEach(() => {
  let n = 0;
  URL.createObjectURL = vi.fn(() => `blob:photo-${++n}`);
  URL.revokeObjectURL = vi.fn();
});
afterEach(() => vi.restoreAllMocks());

const photo = () => new File(["x"], "fan.jpg", { type: "image/jpeg" });

async function openWithPhoto(model: RealModel) {
  const user = userEvent.setup();
  const view = render(<RealPhoto scale="Component" model={model} />);
  await user.click(screen.getByRole("button", { name: /try your own photo/i }));
  await user.upload(screen.getByLabelText(/choose a photo/i), photo());
  return { user, view };
}

describe("real-model mode", () => {
  it.each(["Product", "Component", "Material"] as const)(
    "reader-check: explains the %s demo's limits before choosing a photo or running a model",
    async (scale) => {
      const user = userEvent.setup();
      const run = vi.fn();
      render(<RealPhoto scale={scale} model={fake(run)} />);
      await user.click(screen.getByRole("button", { name: /try your own photo/i }));
      expect(
        screen.getByText(/this demo does not reproduce the cited studies/i),
      ).toBeInTheDocument();
      expect(screen.getByText(/one photo cannot establish reliability/i)).toBeInTheDocument();
      expect(run).not.toHaveBeenCalled();
    },
  );

  it("stays folded away, and runs nothing, until the reader asks", () => {
    const run = vi.fn();
    render(<RealPhoto scale="Component" model={fake(run)} />);
    expect(screen.getByRole("button", { name: /try your own photo/i })).toHaveAttribute(
      "aria-expanded",
      "false",
    );
    expect(screen.queryByRole("button", { name: /analyse photo/i })).toBeNull();
    expect(run).not.toHaveBeenCalled();
  });

  it("offers to remove OWL-ViT files only in the scenes that download them", async () => {
    const user = userEvent.setup();
    const { unmount } = render(<RealPhoto scale="Product" model={fake(vi.fn())} />);
    await user.click(screen.getByRole("button", { name: /try your own photo/i }));
    expect(screen.queryByRole("button", { name: /remove owl-vit/i })).toBeNull();
    unmount();
    render(<RealPhoto scale="Component" model={fake(vi.fn())} />);
    await user.click(screen.getByRole("button", { name: /try your own photo/i }));
    expect(screen.getByRole("button", { name: /remove owl-vit/i })).toBeInTheDocument();
  });

  it("offers the reader's own photo when no example is available", async () => {
    const user = userEvent.setup();
    render(<RealPhoto scale="Material" model={fake(vi.fn())} />);
    await user.click(screen.getByRole("button", { name: /try your own photo/i }));
    expect(screen.getByText(/no example photo is available/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/choose a photo/i)).toBeInTheDocument();
  });

  it("runs on the reader's photo and labels the result as one photo, not a test of reliability", async () => {
    const run = vi.fn(async () => ({
      kind: "boxes" as const,
      boxes: [{ label: "an electric motor", score: 0.42, x: 0.1, y: 0.2, w: 0.3, h: 0.3 }],
    }));
    const { user } = await openWithPhoto(fake(run));
    await user.click(screen.getByRole("button", { name: /analyse photo/i }));

    expect(run).toHaveBeenCalledWith(screen.getByAltText("Your photo"), expect.any(Function));
    const result = await screen.findByRole("status");
    expect(result).toHaveTextContent(/one photo, not a test of reliability · Fake detector/i);
    expect(within(result).getByRole("listitem")).toHaveTextContent("an electric motor, score 0.42");
  });

  it("shows how far the download has got, then that the model runs", async () => {
    let report = (_: number) => {};
    const run = vi.fn((_image, onProgress) => {
      report = onProgress;
      return new Promise<never>(() => {});
    }) as RealModel["run"];
    const { user } = await openWithPhoto(fake(run));
    await user.click(screen.getByRole("button", { name: /analyse photo/i }));
    act(() => report(40));
    expect(screen.getByRole("status")).toHaveTextContent("Downloading Fake detector: 40%");
    act(() => report(100));
    expect(screen.getByRole("status")).toHaveTextContent("Running Fake detector…");
  });

  it("says plainly when the model cannot run", async () => {
    const { user } = await openWithPhoto(
      fake(async () => {
        throw new Error("offline");
      }),
    );
    await user.click(screen.getByRole("button", { name: /analyse photo/i }));
    await vi.waitFor(() => expect(screen.getByRole("status")).toHaveTextContent(/offline/));
  });

  it("prints what Tesseract read with its confidence, and says when it read nothing", async () => {
    const run = vi
      .fn<RealModel["run"]>()
      .mockResolvedValueOnce({ kind: "text", text: "TYP 4212/A", confidence: 76.4 })
      .mockResolvedValueOnce({ kind: "text", text: "", confidence: 0 });
    const { user } = await openWithPhoto(fake(run));
    const button = screen.getByRole("button", { name: /analyse photo/i });
    await user.click(button);
    await vi.waitFor(() =>
      expect(screen.getByRole("status")).toHaveTextContent(
        "Read: TYP 4212/A (Tesseract’s own confidence: 76%)",
      ),
    );
    await user.click(button);
    await vi.waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("Read: nothing"));
  });
});

describe("removing the downloaded models", () => {
  it("empties the model cache, and says so", async () => {
    const del = vi.fn(async () => true);
    vi.stubGlobal("caches", { delete: del });
    try {
      const user = userEvent.setup();
      render(<RealPhoto scale="Component" model={fake(vi.fn())} />);
      await user.click(screen.getByRole("button", { name: /try your own photo/i }));
      await user.click(screen.getByRole("button", { name: /remove OWL-ViT downloads/i }));
      expect(del).toHaveBeenCalledWith("transformers-cache");
      await vi.waitFor(() =>
        expect(screen.getByRole("status")).toHaveTextContent(
          /Saved OWL-ViT files have been removed/i,
        ),
      );
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("says plainly when the browser refuses", async () => {
    vi.stubGlobal("caches", { delete: vi.fn().mockRejectedValue(new Error("storage blocked")) });
    try {
      const user = userEvent.setup();
      render(<RealPhoto scale="Component" model={fake(vi.fn())} />);
      await user.click(screen.getByRole("button", { name: /try your own photo/i }));
      await user.click(screen.getByRole("button", { name: /remove OWL-ViT downloads/i }));
      await vi.waitFor(() =>
        expect(screen.getByRole("status")).toHaveTextContent(
          /Could not remove the saved OWL-ViT files: storage blocked/,
        ),
      );
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe("a run belongs to its photo", () => {
  /** a model whose answer the test releases by hand */
  const deferred = () => {
    let release: (r: Awaited<ReturnType<RealModel["run"]>>) => void = () => {};
    const run = vi.fn(
      () =>
        new Promise<Awaited<ReturnType<RealModel["run"]>>>((resolve) => {
          release = resolve;
        }),
    );
    return { run, release: (r: Awaited<ReturnType<RealModel["run"]>>) => release(r) };
  };
  const answer = { kind: "boxes" as const, boxes: [] };

  it("drops an answer that arrives after the reader chose another photo", async () => {
    const model = deferred();
    const { user } = await openWithPhoto(fake(model.run));
    await user.click(screen.getByRole("button", { name: /analyse photo/i }));
    await user.upload(screen.getByLabelText(/choose another photo/i), photo());
    model.release(answer);
    await new Promise((r) => setTimeout(r, 0));
    expect(screen.getByRole("status")).toBeEmptyDOMElement();
  });

  it("drops a failure that arrives after the reader chose another photo", async () => {
    let fail: (e: Error) => void = () => {};
    const run = vi.fn(
      () =>
        new Promise<never>((_, reject) => {
          fail = reject;
        }),
    );
    const { user } = await openWithPhoto(fake(run));
    await user.click(screen.getByRole("button", { name: /analyse photo/i }));
    await user.upload(screen.getByLabelText(/choose another photo/i), photo());
    fail(new Error("too late"));
    await new Promise((r) => setTimeout(r, 0));
    expect(screen.getByRole("status")).toBeEmptyDOMElement();
  });

  it("starts one run however often Run is pressed while it is running, and keeps focus", async () => {
    const model = deferred();
    const { user } = await openWithPhoto(fake(model.run));
    const button = screen.getByRole("button", { name: /analyse photo/i });
    await user.click(button);
    await user.click(button);
    expect(model.run).toHaveBeenCalledTimes(1);
    expect(button).toHaveAttribute("aria-disabled", "true");
    expect(button).toHaveFocus();
    model.release(answer);
    await vi.waitFor(() => expect(button).toHaveAttribute("aria-disabled", "false"));
  });

  it("removes nothing while a run is downloading, since the download would land after", async () => {
    const del = vi.fn(async () => true);
    vi.stubGlobal("caches", { delete: del });
    try {
      const model = deferred();
      const { user } = await openWithPhoto(fake(model.run));
      await user.click(screen.getByRole("button", { name: /analyse photo/i }));
      const remove = screen.getByRole("button", { name: /remove OWL-ViT downloads/i });
      expect(remove).toHaveAttribute("aria-disabled", "true");
      await user.click(remove);
      expect(del).not.toHaveBeenCalled();
      expect(screen.getByRole("status")).toHaveTextContent(/running/i);
      model.release(answer);
      await vi.waitFor(() => expect(remove).toHaveAttribute("aria-disabled", "false"));
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("says it is removing while the removal waits, and takes no second press", async () => {
    let finish = (_: boolean) => {};
    const del = vi.fn(() => new Promise<boolean>((resolve) => (finish = resolve)));
    vi.stubGlobal("caches", { delete: del });
    try {
      const { user } = await openWithPhoto(fake(vi.fn()));
      const remove = screen.getByRole("button", { name: /remove OWL-ViT downloads/i });
      await user.click(remove);
      expect(screen.getByRole("status")).toHaveTextContent("Removing saved OWL-ViT files…");
      expect(remove).toHaveAttribute("aria-disabled", "true");
      expect(screen.getByRole("button", { name: /analyse photo/i })).toHaveAttribute(
        "aria-disabled",
        "true",
      );
      await user.click(remove);
      expect(del).toHaveBeenCalledTimes(1);
      act(() => finish(true));
      await screen.findByText(/saved OWL-ViT files have been removed/i);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("frees each photo's object URL when it is replaced, and the last on close", async () => {
    const { user, view } = await openWithPhoto(fake(vi.fn()));
    await user.upload(screen.getByLabelText(/choose another photo/i), photo());
    expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:photo-1");
    view.unmount();
    expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:photo-2");
  });
});

describe("toBoxes", () => {
  it("turns pixel boxes into fractions of the photo, best score first", () => {
    const boxes = toBoxes(
      [
        { label: "a", score: 0.2, box: { xmin: 0, ymin: 0, xmax: 50, ymax: 25 } },
        { label: "b", score: 0.9, box: { xmin: 100, ymin: 50, xmax: 200, ymax: 100 } },
      ],
      200,
      100,
    );
    expect(boxes).toEqual([
      { label: "b", score: 0.9, x: 0.5, y: 0.5, w: 0.5, h: 0.5 },
      { label: "a", score: 0.2, x: 0, y: 0, w: 0.25, h: 0.25 },
    ]);
  });
});

describe("photo limits", () => {
  const start = async () => {
    const user = userEvent.setup({ applyAccept: false });
    render(<RealPhoto scale="Component" model={fake(vi.fn())} />);
    await user.click(screen.getByRole("button", { name: /try your own photo/i }));
    return { user, input: screen.getByLabelText(/choose a photo/i) };
  };

  it("rejects a file that is not an image", async () => {
    const { user, input } = await start();
    await user.upload(input, new File(["x"], "a.pdf", { type: "application/pdf" }));
    expect(screen.getByRole("status")).toHaveTextContent(/not an image/i);
    expect(screen.queryByRole("button", { name: /analyse photo/i })).not.toBeInTheDocument();
  });

  it("rejects a photo over 25 MB", async () => {
    const { user, input } = await start();
    const big = new File(["x"], "big.jpg", { type: "image/jpeg" });
    Object.defineProperty(big, "size", { value: 26 * 1024 * 1024 });
    await user.upload(input, big);
    expect(screen.getByRole("status")).toHaveTextContent(/larger than 25 MB/i);
    expect(screen.queryByRole("button", { name: /analyse photo/i })).not.toBeInTheDocument();
  });

  it("rejects an image over 50 megapixels once it loads", async () => {
    const { user, input } = await start();
    await user.upload(input, photo());
    const img = screen.getByRole("img", { name: /your photo/i });
    Object.defineProperty(img, "naturalWidth", { value: 10000 });
    Object.defineProperty(img, "naturalHeight", { value: 6000 });
    fireEvent.load(img);
    expect(screen.getByRole("status")).toHaveTextContent(/50 megapixels/i);
    expect(screen.queryByRole("button", { name: /analyse photo/i })).not.toBeInTheDocument();
  });

  it("says so when the browser cannot decode the file", async () => {
    const { user, input } = await start();
    await user.upload(input, photo());
    fireEvent.error(screen.getByRole("img", { name: /your photo/i }));
    expect(screen.getByRole("status")).toHaveTextContent(/cannot open that photo/i);
    expect(screen.queryByRole("button", { name: /analyse photo/i })).not.toBeInTheDocument();
  });
});
