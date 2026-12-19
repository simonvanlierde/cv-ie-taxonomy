import { realpathSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * The real runners, with both libraries mocked: what each scene asks for, where
 * the runtimes load from, and that a failed load can be retried. No weights are
 * downloaded.
 */
const detector = vi.fn();
const pipeline = vi.fn();
const env = { backends: { onnx: { wasm: {} as { wasmPaths?: unknown } } } };
vi.mock("@huggingface/transformers", () => ({ pipeline, env }));

const worker = { recognize: vi.fn(), terminate: vi.fn() };
const createWorker = vi.fn();
vi.mock("tesseract.js", () => ({ createWorker, OEM: { LSTM_ONLY: 1 } }));

/** realModels caches the detector in module state, so each test loads it fresh */
const load = async () => {
  vi.resetModules();
  return import("./realModels");
};
const image = () =>
  Object.assign(new Image(), { src: "blob:photo" }) as HTMLImageElement & { naturalWidth: number };

beforeEach(() => {
  vi.clearAllMocks();
  pipeline.mockResolvedValue(detector);
  Object.assign(detector, { dispose: vi.fn().mockResolvedValue(undefined) });
  detector.mockResolvedValue([]);
  createWorker.mockResolvedValue(worker);
  worker.recognize.mockResolvedValue({ data: { text: "  TYP 4212/A \n", confidence: 76 } });
});

describe("the real models", () => {
  afterEach(() => vi.useRealTimers());

  it("loads nothing until a model runs", async () => {
    await load();
    expect(pipeline).not.toHaveBeenCalled();
    expect(createWorker).not.toHaveBeenCalled();
  });

  it("asks the detector for the parts in Component and the materials in Material", async () => {
    const { REAL_MODELS } = await load();
    await REAL_MODELS.Component.run(image());
    await REAL_MODELS.Material.run(image());
    expect(detector.mock.calls.map((c) => c[1])).toEqual([
      ["a fan blade", "an electric motor", "a fan grille", "a fan base"],
      ["steel", "plastic", "copper wire", "a circuit board"],
    ]);
    expect(detector.mock.calls[0]?.[0]).toBe("blob:photo");
    // one model serves both scenes, loaded once
    expect(pipeline).toHaveBeenCalledTimes(1);
  });

  it("loads the ONNX runtime from this site and the weights at a fixed commit", async () => {
    const { REAL_MODELS } = await load();
    await REAL_MODELS.Component.run(image());
    const paths = env.backends.onnx.wasm.wasmPaths as { mjs: string; wasm: string };
    for (const url of [paths.mjs, paths.wasm]) expect(url).not.toMatch(/^https?:/);
    expect(pipeline.mock.calls[0]?.[2]?.revision).toMatch(/^[0-9a-f]{40}$/);
  });

  it("lets a failed load be retried", async () => {
    const { REAL_MODELS } = await load();
    pipeline.mockRejectedValueOnce(new Error("offline"));
    await expect(REAL_MODELS.Component.run(image())).rejects.toThrow("offline");
    await REAL_MODELS.Component.run(image());
    expect(pipeline).toHaveBeenCalledTimes(2);
  });

  it("passes the download's progress on in steps of ten", async () => {
    pipeline.mockImplementation(async (_task, _model, { progress_callback }) => {
      progress_callback({ status: "progress", progress: 99 });
      progress_callback({ status: "progress_total", progress: 47.3 });
      return detector;
    });
    const { REAL_MODELS } = await load();
    const onProgress = vi.fn();
    await REAL_MODELS.Component.run(image(), onProgress);
    expect(onProgress.mock.calls).toEqual([[40]]);
  });

  it("gives up a download that stops, and lets it be retried", async () => {
    vi.useFakeTimers();
    pipeline.mockReturnValueOnce(new Promise(() => {}));
    const { REAL_MODELS, STALL_MS } = await load();
    const run = REAL_MODELS.Component.run(image());
    const failed = expect(run).rejects.toThrow("the model download stopped");
    await vi.advanceTimersByTimeAsync(STALL_MS);
    await failed;
    await REAL_MODELS.Component.run(image());
    expect(pipeline).toHaveBeenCalledTimes(2);
  });

  it("keeps waiting while the download makes progress", async () => {
    vi.useFakeTimers();
    const { REAL_MODELS, STALL_MS } = await load();
    pipeline.mockImplementationOnce(async (_task, _model, { progress_callback }) => {
      for (let t = 0; t < 3 * STALL_MS; t += STALL_MS - 1) {
        await new Promise((resolve) => setTimeout(resolve, STALL_MS - 1));
        progress_callback({ status: "progress", progress: 1 });
      }
      return detector;
    });
    const run = REAL_MODELS.Component.run(image());
    await vi.advanceTimersByTimeAsync(4 * STALL_MS);
    await expect(run).resolves.toEqual({ kind: "boxes", boxes: [] });
  });

  it("disposes a detector that arrives after the download was given up", async () => {
    vi.useFakeTimers();
    let finish = (_: unknown) => {};
    pipeline.mockReturnValueOnce(new Promise((resolve) => (finish = resolve)));
    const { REAL_MODELS, STALL_MS } = await load();
    const run = REAL_MODELS.Component.run(image());
    const failed = expect(run).rejects.toThrow("the model download stopped");
    await vi.advanceTimersByTimeAsync(STALL_MS);
    await failed;
    finish(detector);
    const { dispose } = detector as unknown as { dispose: ReturnType<typeof vi.fn> };
    await vi.waitFor(() => expect(dispose).toHaveBeenCalledTimes(1));
  });

  it("reads the label with Tesseract from this site, and always frees its worker", async () => {
    const { REAL_MODELS } = await load();
    await expect(REAL_MODELS.Product.run(image())).resolves.toEqual({
      kind: "text",
      text: "TYP 4212/A",
      confidence: 76,
    });
    const options = createWorker.mock.calls[0]?.[2];
    expect(options.cacheMethod).toBe("none");
    expect(options.workerPath).not.toMatch(/^https?:/);
    expect(options.corePath).not.toMatch(/^https?:/);
    expect(options.langPath).not.toMatch(/^https?:/);
    expect(detector).not.toHaveBeenCalled();

    worker.recognize.mockRejectedValueOnce(new Error("bad image"));
    await expect(REAL_MODELS.Product.run(image())).rejects.toThrow("bad image");
    expect(worker.terminate).toHaveBeenCalledTimes(2);
  });
});

describe("the runtimes this site serves", () => {
  // The site serves the ONNX runtime's wasm and Tesseract's core from the
  // top-level packages, while each library's own code comes from the copy it
  // depends on. pnpm keeps a package's dependencies beside it, so the two are
  // the same files only when the versions match.
  const real = (p: string) => realpathSync(join("node_modules", p));
  // the dependency as `pkg` itself resolves it: up out of the package's own name
  const beside = (pkg: string, dep: string) =>
    realpathSync(join(real(pkg), ...pkg.split("/").map(() => ".."), dep));

  it("serves the ONNX runtime transformers.js was built against", () => {
    expect(beside("@huggingface/transformers", "onnxruntime-web")).toBe(real("onnxruntime-web"));
  });

  it("serves the Tesseract core tesseract.js was built against", () => {
    expect(beside("tesseract.js", "tesseract.js-core")).toBe(real("tesseract.js-core"));
  });
});

describe("removing the downloads", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("deletes the detector's persistent cache", async () => {
    const del = vi.fn().mockResolvedValue(true);
    vi.stubGlobal("caches", { delete: del });
    const { removeDownloads } = await load();
    await removeDownloads();
    expect(del).toHaveBeenCalledExactlyOnceWith("transformers-cache");
  });

  it("drops the loaded detector even when Cache Storage is unavailable", async () => {
    vi.stubGlobal("caches", undefined);
    const { REAL_MODELS, removeDownloads } = await load();
    await REAL_MODELS.Component.run(image());
    await expect(removeDownloads()).resolves.toBeUndefined();
    await REAL_MODELS.Component.run(image());
    expect(pipeline).toHaveBeenCalledTimes(2);
  });

  it("drops the loaded detector, so the next run downloads it again", async () => {
    const { REAL_MODELS, removeDownloads } = await load();
    await REAL_MODELS.Component.run(image());
    await removeDownloads();
    await REAL_MODELS.Component.run(image());
    expect(pipeline).toHaveBeenCalledTimes(2);
  });

  it("disposes the loaded detector before dropping it", async () => {
    const { REAL_MODELS, removeDownloads } = await load();
    await REAL_MODELS.Component.run(image());
    await removeDownloads();
    expect((detector as unknown as { dispose: unknown }).dispose).toHaveBeenCalledTimes(1);
  });

  it("still deletes the files when dispose fails", async () => {
    const del = vi.fn().mockResolvedValue(true);
    vi.stubGlobal("caches", { delete: del });
    const { REAL_MODELS, removeDownloads } = await load();
    await REAL_MODELS.Component.run(image());
    (detector as unknown as { dispose: ReturnType<typeof vi.fn> }).dispose.mockRejectedValue(
      new Error("boom"),
    );
    await expect(removeDownloads()).rejects.toThrow("boom");
    expect(del).toHaveBeenCalledWith("transformers-cache");
  });

  it("waits for another scene's run before disposing the detector", async () => {
    const { REAL_MODELS, removeDownloads } = await load();
    await REAL_MODELS.Component.run(image());
    let finish = (_: unknown) => {};
    detector.mockReturnValueOnce(new Promise((resolve) => (finish = resolve)));
    const run = REAL_MODELS.Material.run(image());
    await vi.waitFor(() => expect(detector).toHaveBeenCalledTimes(2));
    const removed = removeDownloads();
    const { dispose } = detector as unknown as { dispose: ReturnType<typeof vi.fn> };
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(dispose).not.toHaveBeenCalled();
    finish([]);
    await Promise.all([run, removed]);
    expect(dispose).toHaveBeenCalledTimes(1);
  });

  it("waits for a download in flight, so its files cannot land after the delete", async () => {
    const del = vi.fn().mockResolvedValue(true);
    vi.stubGlobal("caches", { delete: del });
    let finish = (_: unknown) => {};
    pipeline.mockReturnValue(new Promise((resolve) => (finish = resolve)));
    const { REAL_MODELS, removeDownloads } = await load();
    const run = REAL_MODELS.Material.run(image());
    const removed = removeDownloads();
    await vi.waitFor(() => expect(pipeline).toHaveBeenCalled());
    expect(del).not.toHaveBeenCalled();
    finish(detector);
    await Promise.all([run, removed]);
    expect(del).toHaveBeenCalledExactlyOnceWith("transformers-cache");
  });
});
