import { describe, expect, it } from "vitest";
import { combineConfidence } from "../confidence";

describe("combineConfidence", () => {
  it("is confirmed when every input is confirmed", () => {
    expect(combineConfidence("confirmed", "confirmed", "confirmed")).toBe("confirmed");
  });

  it("is estimated if any single input is estimated", () => {
    expect(combineConfidence("confirmed", "estimated")).toBe("estimated");
    expect(combineConfidence("estimated", "confirmed", "confirmed")).toBe("estimated");
  });

  it("handles a single input", () => {
    expect(combineConfidence("confirmed")).toBe("confirmed");
    expect(combineConfidence("estimated")).toBe("estimated");
  });

  it("handles zero inputs (vacuously confirmed)", () => {
    expect(combineConfidence()).toBe("confirmed");
  });
});
