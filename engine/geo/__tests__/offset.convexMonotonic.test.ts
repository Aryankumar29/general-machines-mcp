import { beforeAll, describe, expect, it } from "vitest";
import { readyClipper } from "../offset";
import { ensureOpenRing, ringArea, type Ring } from "../polygonUtils";
import { validatePolygon } from "../validation";

beforeAll(async () => {
  await readyClipper();
});

function area(o: Ring | null): number {
  return o ? Math.abs(ringArea(o)) : 0;
}

describe("offsetPolygonVariableEdges — convex straight-skeleton failure regression", () => {
  // Concrete minimization of a failure found by independent per-edge sweeps on
  // a VALID convex scalene triangle. The original per-vertex construction had
  // alternating null/non-null intervals; convex half-plane insetting must not.
  const triangle: Ring = [
    [0, 0],
    [-3.2468595976242796, 0.7310335547679159],
    [-3.5130180112319067, -2.1322768602767286],
  ];

  it("is monotonic per inset distance on every edge", () => {
    for (let edge = 0; edge < triangle.length; edge++) {
      let sawNull = false;
      let lastArea = Infinity;
      for (let step = 0; step <= 56; step++) {
        const d = (1.5 * step) / 56;
        const distances = new Array(triangle.length).fill(0);
        distances[edge] = d;
        const out = requireOffset(triangle, distances);
        if (out === null) {
          sawNull = true;
          lastArea = 0;
          continue;
        }
        const outArea = area(out);
        expect(outArea, `edge=${edge} d=${d}`).not.toBeGreaterThan(lastArea + 1e-6);
        if (sawNull) expect.fail(`edge=${edge} d=${d}: non-null revived after null`);
        lastArea = outArea;
      }
    }
  });

  it("returns valid output, preserves all-zero input, and insets a square accurately", () => {
    const revivedDistances = [0.2946, 0, 0];
    const out = requireOffset(triangle, revivedDistances);
    expect(out).not.toBeNull();
    expect(validatePolygon(ensureOpenRing(out!)).valid).toBe(true);

    const unchanged = requireOffset(triangle, [0, 0, 0]);
    expect(area(unchanged)).toBeCloseTo(area(triangle), 8);

    const square: Ring = [[0, 0], [4, 0], [4, 4], [0, 4]];
    const inset = requireOffset(square, [1, 1, 1, 1]);
    expect(area(inset)).toBeCloseTo(4, 9);
  });
});

// Imported separately to keep the sweep above readable while using the real API.
import { offsetPolygonVariableEdges } from "../offset";

function requireOffset(ring: Ring, distances: number[]): Ring | null {
  return offsetPolygonVariableEdges(ring, distances);
}
