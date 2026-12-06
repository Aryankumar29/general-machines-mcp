import { describe, expect, it } from "vitest";
import { PolygonValidationError, validatePolygon, validatePolygonOrThrow } from "../validation";

const cleanRectangle: [number, number][] = [
  [0, 0],
  [10, 0],
  [10, 5],
  [0, 5],
];

const bowtie: [number, number][] = [
  [0, 0],
  [1, 1],
  [1, 0],
  [0, 1],
];

describe("validatePolygon", () => {
  it("accepts a clean rectangle", () => {
    const result = validatePolygon(cleanRectangle);
    expect(result.valid).toBe(true);
  });

  it("rejects a self-intersecting bowtie polygon with the actual intersection point", () => {
    const result = validatePolygon(bowtie);
    expect(result.valid).toBe(false);
    if (!result.valid) {
      expect(result.selfIntersections.length).toBeGreaterThan(0);
      const [x, y] = result.selfIntersections[0];
      expect(x).toBeCloseTo(0.5, 6);
      expect(y).toBeCloseTo(0.5, 6);
    }
  });

  it("validatePolygonOrThrow throws PolygonValidationError carrying the intersection points", () => {
    expect(() => validatePolygonOrThrow(bowtie)).toThrow(PolygonValidationError);
    try {
      validatePolygonOrThrow(bowtie);
      expect.fail("should have thrown");
    } catch (e) {
      expect(e).toBeInstanceOf(PolygonValidationError);
      expect((e as PolygonValidationError).selfIntersections.length).toBeGreaterThan(0);
    }
  });

  it("validatePolygonOrThrow does not throw on a clean rectangle", () => {
    expect(() => validatePolygonOrThrow(cleanRectangle)).not.toThrow();
  });
});
