import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import "./CvTaxonomy.css";
import { RealPhoto } from "./RealPhoto";
import type { RealModel } from "./realModels";

const photo = async () => {
  const canvas = document.createElement("canvas");
  canvas.width = 300;
  canvas.height = 200;
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve));
  if (!blob) throw new Error("canvas gave no PNG");
  return new File([blob], "fan.png", { type: "image/png" });
};

afterEach(async () => {
  cleanup();
  await page.viewport(1280, 900);
});

describe("the detector's box labels", () => {
  it.each([0.05, 0.6, 0.9])("stay inside the photo for a box at x = %f", async (x) => {
    await page.viewport(390, 844);
    const model: RealModel = {
      name: "Fake detector",
      what: "a stand-in",
      task: "find the parts",
      size: "nothing",
      source: "nowhere",
      run: async () => ({
        kind: "boxes",
        boxes: [
          { label: "a front-loading washing machine", score: 0.91, x, y: 0.3, w: 0.08, h: 0.3 },
        ],
      }),
    };
    render(<RealPhoto scale="Component" model={model} />);
    await userEvent.click(screen.getByRole("button", { name: /try your own photo/i }));
    await userEvent.upload(screen.getByLabelText(/choose a photo/i), await photo());
    await vi.waitFor(() =>
      expect(screen.getByAltText("Your photo")).toHaveProperty("complete", true),
    );
    await userEvent.click(screen.getByRole("button", { name: /analyse photo/i }));
    const tag = await vi.waitFor(() => {
      const el = document.querySelector<HTMLElement>(".cvt-real-boxes b");
      expect(el).not.toBeNull();
      return el as HTMLElement;
    });
    const frame = (
      document.querySelector(".cvt-real-photo") as HTMLElement
    ).getBoundingClientRect();
    expect(tag.getBoundingClientRect().right).toBeLessThanOrEqual(frame.right + 0.5);
    // the full label stays in the list under the photo
    expect(screen.getByRole("status")).toHaveTextContent(
      "a front-loading washing machine, score 0.91",
    );
  });
});
