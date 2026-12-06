import { describe, expect, it } from "vitest";
import {
  ensureCCW,
  ensureClosedRing,
  ensureCW,
  interiorAngleAtVertex,
  ringArea,
  ringEdges,
} from "../polygonUtils";

const ccwSquare: [number, number][] = [
  [0, 0],
  [2, 0],
  [2, 2],
  [0, 2],
];

describe("ensureClosedRing", () => {
  it("duplicates the first point when not closed", () => {
    const result = ensureClosedRing(ccwSquare);
    expect(result[result.length - 1]).toEqual(result[0]);
    expect(result.length).toBe(ccwSquare.length + 1);
  });

  it("leaves an already-closed ring unchanged", () => {
    const closed = [...ccwSquare, ccwSquare[0]];
    const result = ensureClosedRing(closed);
    expect(result).toEqual(closed);
  });
});

describe("ringArea", () => {
  it("is positive for a CCW ring and matches the geometric area", () => {
    expect(ringArea(ccwSquare)).toBeCloseTo(4, 9);
  });

  it("is negative for a CW ring with the same magnitude", () => {
    const cw = [...ccwSquare].reverse();
    expect(ringArea(cw)).toBeCloseTo(-4, 9);
  });
});

describe("ensureCCW / ensureCW", () => {
  it("leaves a CCW ring as-is", () => {
    expect(ringArea(ensureCCW(ccwSquare))).toBeGreaterThan(0);
  });

  it("reverses a CW ring to CCW", () => {
    const cw = [...ccwSquare].reverse();
    expect(ringArea(ensureCCW(cw))).toBeCloseTo(4, 9);
  });

  it("reverses a CCW ring to CW", () => {
    expect(ringArea(ensureCW(ccwSquare))).toBeCloseTo(-4, 9);
  });
});

describe("ringEdges", () => {
  it("wraps from the last vertex back to the first, for an open ring", () => {
    const edges = ringEdges(ccwSquare);
    expect(edges.length).toBe(4);
    expect(edges[3].from).toEqual([0, 2]);
    expect(edges[3].to).toEqual([0, 0]);
    expect(edges[0].length).toBeCloseTo(2, 9);
  });

  it("strips a duplicated closing point before building edges", () => {
    const closed = ensureClosedRing(ccwSquare);
    const edges = ringEdges(closed);
    expect(edges.length).toBe(4);
  });
});

describe("interiorAngleAtVertex", () => {
  it("is 90 degrees at every corner of a CCW square", () => {
    for (let i = 0; i < 4; i++) {
      expect(interiorAngleAtVertex(ccwSquare, i)).toBeCloseTo(90, 9);
    }
  });

  it("is 270 degrees at the reflex vertex of an L-shape", () => {
    const lShape: [number, number][] = [
      [0, 0],
      [4, 0],
      [4, 2],
      [2, 2],
      [2, 4],
      [0, 4],
    ];
    // vertex index 3 = (2,2), the inward-pointing reflex corner of the L
    expect(interiorAngleAtVertex(lShape, 3)).toBeCloseTo(270, 9);
  });
});
