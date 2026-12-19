import { describe, expect, it } from "vitest";
import { parseScene, parseTheme } from "./params";

describe("?scene= pin", () => {
  it("maps 0–4 to the scenes in reading order", () => {
    expect(parseScene("0")).toBe("hero");
    expect(parseScene("2")).toBe("Component");
    expect(parseScene("4")).toBe("outro");
  });

  it("ignores anything else, rather than pinning a scene that does not exist", () => {
    for (const raw of ["", "5", "-1", "1.5", "abc", "02x"]) {
      expect(parseScene(raw), `?scene=${raw}`).toBeUndefined();
    }
    expect(parseScene(null)).toBeUndefined();
  });
});

describe("?theme= override", () => {
  it("accepts dark and light", () => {
    expect(parseTheme("dark")).toBe("dark");
    expect(parseTheme("light")).toBe("light");
  });

  it("leaves the system setting in charge for anything else", () => {
    for (const raw of ["", "Dark", "auto", " light", "system"]) {
      expect(parseTheme(raw), `?theme=${raw}`).toBeUndefined();
    }
    expect(parseTheme(null)).toBeUndefined();
  });
});
