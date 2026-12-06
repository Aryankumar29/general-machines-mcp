import { describe, expect, it } from "vitest";
import { DEFAULT_STEP_HEIGHT_M, terraceCount } from "../terraceConfig";

describe("terraceCount", () => {
  it("defaults to a 3m step", () => {
    expect(DEFAULT_STEP_HEIGHT_M).toBe(3);
  });

  it("returns 0 for a non-positive height", () => {
    expect(terraceCount(0)).toBe(0);
    expect(terraceCount(-5)).toBe(0);
  });

  it("ceils maxHeight/step", () => {
    expect(terraceCount(9, 3)).toBe(3);
    expect(terraceCount(10, 3)).toBe(4);
    expect(terraceCount(23, 3)).toBe(8);
  });

  it("throws on a non-positive step height", () => {
    expect(() => terraceCount(10, 0)).toThrow();
    expect(() => terraceCount(10, -1)).toThrow();
  });
});
