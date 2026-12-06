import { beforeAll, describe, expect, it } from "vitest";
import { CLIPPER_SCALE, offsetPolygonVariableEdges, readyClipper } from "../offset";
import { ringArea } from "../polygonUtils";
import { validatePolygon } from "../validation";

const rectangle: [number, number][] = [
  [0, 0],
  [10, 0],
  [10, 6],
  [0, 6],
];

const lShape: [number, number][] = [
  [0, 0],
  [4, 0],
  [4, 2],
  [2, 2],
  [2, 4],
  [0, 4],
];

const bowtie: [number, number][] = [
  [0, 0],
  [1, 1],
  [1, 0],
  [0, 1],
];

describe("offset module constants", () => {
  it("exports a positive integer clipper scale", () => {
    expect(Number.isInteger(CLIPPER_SCALE)).toBe(true);
    expect(CLIPPER_SCALE).toBeGreaterThan(0);
  });
});

describe("offsetPolygonVariableEdges — readiness gate", () => {
  it("throws a clear error when called before readyClipper() has resolved", () => {
    expect(() => offsetPolygonVariableEdges(rectangle, [1, 1, 1, 1])).toThrow(/readyClipper/);
  });

  it("does not itself perform self-intersection validation (that is validation.ts's job) — " +
    "calling it directly on a bowtie does not throw PolygonValidationError", () => {
    // Proves ordering: offsetPolygonVariableEdges is not where rejection of bad
    // input happens, so callers must run validatePolygon() first (structurally,
    // the readiness-gate error above is the only thing thrown here, not a
    // validation error — offset.ts has no import of validation.ts at all).
    expect(() => offsetPolygonVariableEdges(bowtie, [0.1, 0.1, 0.1, 0.1])).toThrow(/readyClipper/);
  });
});

describe("offsetPolygonVariableEdges", () => {
  beforeAll(async () => {
    await readyClipper();
  });

  it("shrinks a rectangle uniformly inset on all 4 edges by the expected amount", () => {
    const result = offsetPolygonVariableEdges(rectangle, [1, 1, 1, 1]);
    expect(result).not.toBeNull();
    const area = Math.abs(ringArea(result!));
    // 10x6 inset by 1m on all sides -> 8x4 = 32
    expect(area).toBeCloseTo(32, 3);
  });

  it("supports non-uniform (variable) per-edge distances", () => {
    // bottom inset 1, right inset 3, top inset 2, left inset 0
    const result = offsetPolygonVariableEdges(rectangle, [1, 3, 2, 0]);
    expect(result).not.toBeNull();
    // x range: [0, 10-3]=[0,7], y range: [1, 6-2]=[1,4] -> 7 x 3 = 21
    const area = Math.abs(ringArea(result!));
    expect(area).toBeCloseTo(21, 3);
  });

  it("offsets a concave L-shaped polygon inward and the result re-passes the self-intersection check", () => {
    const result = offsetPolygonVariableEdges(lShape, [0.5, 0.5, 0.5, 0.5, 0.5, 0.5]);
    expect(result).not.toBeNull();

    const validation = validatePolygon(result!);
    expect(validation.valid).toBe(true);

    // Hand-computed expected inset: (0.5,0.5),(3.5,0.5),(3.5,1.5),(1.5,1.5),(1.5,3.5),(0.5,3.5)
    const area = Math.abs(ringArea(result!));
    expect(area).toBeCloseTo(5, 2);
    expect(area).toBeLessThan(Math.abs(ringArea(lShape)));
  });

  it("returns null when the requested offsets exceed what a tiny plot can fit", () => {
    const tinyPlot: [number, number][] = [
      [0, 0],
      [2, 0],
      [2, 2],
      [0, 2],
    ];
    const result = offsetPolygonVariableEdges(tinyPlot, [3, 3, 3, 3]);
    expect(result).toBeNull();
  });

  it("throws on a length mismatch between the ring and edgeDistances", () => {
    expect(() => offsetPolygonVariableEdges(rectangle, [1, 1, 1])).toThrow();
  });

  it("returns the footprint unchanged when all edge distances are zero", () => {
    const result = offsetPolygonVariableEdges(rectangle, [0, 0, 0, 0]);
    expect(result).not.toBeNull();
    expect(Math.abs(ringArea(result!))).toBeCloseTo(Math.abs(ringArea(rectangle)), 6);
  });
});

describe("offsetPolygonVariableEdges — edge-collapse regression (reported by envelope/pipeline)", () => {
  beforeAll(async () => {
    await readyClipper();
  });

  // A 4x4 square's edges collapse (shrink to zero length) once the uniform inset
  // reaches half its side (2m). Before the edge-collapse fix, insets just past
  // that point ("flipped" past where adjacent offset lines cross) produced
  // plausible-but-wrong non-null results instead of null.
  it("4x4 square: null at and beyond the exact collapse distance (2m)", () => {
    expect(offsetPolygonVariableEdges([[0,0],[4,0],[4,4],[0,4]], [1.9, 1.9, 1.9, 1.9])).not.toBeNull();
    for (const d of [2, 2.1, 2.5, 3, 3.5, 4, 5]) {
      expect(
        offsetPolygonVariableEdges([[0,0],[4,0],[4,4],[0,4]], [d, d, d, d]),
        `expected null at d=${d}`,
      ).toBeNull();
    }
  });

  // A 20x14 rectangle: the short (14m) edges collapse at d=7, the long (20m)
  // edges collapse at d=10. Before the fix, d in (7,10) incorrectly returned
  // non-null (sometimes larger-area) results because only the long edges were
  // still "valid" per the old area-based checks, while the short edges had
  // already flipped.
  it("20x14 rectangle: null for every distance at or beyond the short edge's collapse (7m)", () => {
    const rect20x14: [number, number][] = [[0,0],[20,0],[20,14],[0,14]];
    expect(offsetPolygonVariableEdges(rect20x14, [6.9, 6.9, 6.9, 6.9])).not.toBeNull();
    for (const d of [7, 7.1, 7.5, 8, 9, 9.9, 10, 10.1, 13]) {
      expect(offsetPolygonVariableEdges(rect20x14, [d, d, d, d]), `expected null at d=${d}`).toBeNull();
    }
  });

  it("area is monotonically non-increasing as the uniform inset grows on a rectangle, " +
    "and once null, stays null for every larger distance", () => {
    const rect20x14: [number, number][] = [[0,0],[20,0],[20,14],[0,14]];
    let lastArea = Infinity;
    let sawNull = false;
    for (let d = 0; d <= 15; d += 0.1) {
      const result = offsetPolygonVariableEdges(rect20x14, [d, d, d, d]);
      if (result === null) {
        sawNull = true;
        continue;
      }
      expect(sawNull, `d=${d} was non-null after an earlier null`).toBe(false);
      const area = Math.abs(ringArea(result));
      expect(area, `area increased at d=${d}`).toBeLessThanOrEqual(lastArea + 1e-6);
      lastArea = area;
    }
    expect(sawNull).toBe(true);
  });

  it("area is monotonically non-increasing as the uniform inset grows on the concave L-shape, " +
    "and once null, stays null for every larger distance", () => {
    let lastArea = Infinity;
    let sawNull = false;
    for (let d = 0; d <= 3; d += 0.05) {
      const result = offsetPolygonVariableEdges(lShape, [d, d, d, d, d, d]);
      if (result === null) {
        sawNull = true;
        continue;
      }
      expect(sawNull, `d=${d} was non-null after an earlier null`).toBe(false);
      const area = Math.abs(ringArea(result));
      expect(area, `area increased at d=${d}`).toBeLessThanOrEqual(lastArea + 1e-6);
      lastArea = area;
    }
    expect(sawNull).toBe(true);
  });
});

describe("offsetPolygonVariableEdges — alternating zero/positive distances " +
  "(reported via real-world corner-splay footprints)", () => {
  beforeAll(async () => {
    await readyClipper();
  });

  // Octagon = a rectangle with a corner chamfer/splay inserted at each corner.
  // chamferedRectangle(c)'s point order puts the 4 MAIN (long) edges at indices
  // 0,2,4,6 and the 4 chamfer (short, diagonal) edges at indices 1,3,5,7 (verified
  // directly against ringEdges() — a mismatched distances array here would
  // silently test the wrong thing). This is the exact topology footprint.ts
  // produces for a <135 degree road-corner splay cutback
  // (MR55 cl.46): a short, zero-required-distance edge immediately adjacent to
  // much longer, positive-distance road edges. Before the fix, ANY edge collapsing
  // (including this short, harmless one) made buildStableInsetRing reject the
  // WHOLE polygon, when the correct behaviour is for the two long edges to just
  // meet directly once the short splay edge between them disappears.
  function chamferedRectangle(c: number): [number, number][] {
    return [
      [c, 0], [100 - c, 0],
      [100, c], [100, 80 - c],
      [100 - c, 80], [c, 80],
      [0, 80 - c], [0, c],
    ];
  }

  it("a chamfered rectangle with alternating [road=2, splay=0] distances is not wrongly infeasible", () => {
    const ring = chamferedRectangle(4);
    const distances = [2, 0, 2, 0, 2, 0, 2, 0]; // main edges (0,2,4,6)=2, chamfer edges (1,3,5,7)=0
    const result = offsetPolygonVariableEdges(ring, distances);
    expect(result).not.toBeNull();

    // Should match offsetting the plain (unchamfered) rectangle uniformly by 2m,
    // since the 0-distance chamfer edges contribute nothing once they collapse.
    const plainRectangle: [number, number][] = [[0, 0], [100, 0], [100, 80], [0, 80]];
    const plainResult = offsetPolygonVariableEdges(plainRectangle, [2, 2, 2, 2]);
    expect(plainResult).not.toBeNull();
    expect(Math.abs(ringArea(result!))).toBeCloseTo(Math.abs(ringArea(plainResult!)), 3);
  });

  it("matches at large (UTM-scale) coordinates too, ruling out a coordinate-magnitude precision issue", () => {
    const ox = 669000;
    const oy = 1518000;
    const ring = chamferedRectangle(4).map(([x, y]): [number, number] => [x + ox, y + oy]);
    const result = offsetPolygonVariableEdges(ring, [2, 0, 2, 0, 2, 0, 2, 0]);
    expect(result).not.toBeNull();
    expect(Math.abs(ringArea(result!))).toBeCloseTo(7296, 1);
  });

  it("real-world repro: a ~400m convex quad's post-splay-cutback 8-edge footprint " +
    "(8m roads, splay distances 0 alternating with 2m road setbacks) is feasible", () => {
    // Exact post-splay ring and distances captured from resolveSetbackFootprint()
    // on a real plot during UI testing, which was wrongly returning null.
    const ring: [number, number][] = [
      [669450.0971972262, 1518682.6016143546],
      [669447.8479014357, 1518677.735170429],
      [669616.3171388034, 1518283.0605086633],
      [669621.707118772, 1518280.5692417575],
      [669904.5581211018, 1518368.51276366],
      [669907.5577599244, 1518373.615406465],
      [669819.6493893664, 1518793.3308792575],
      [669815.0097524299, 1518796.0583450429],
    ];
    const distances = [0, 2, 0, 2, 0, 2, 0, 2];
    const result = offsetPolygonVariableEdges(ring, distances);
    expect(result).not.toBeNull();
    // Matches offsetting the original (pre-splay) quad uniformly by 2m.
    expect(Math.abs(ringArea(result!))).toBeCloseTo(147849.9976196289, 0);
  });
});

describe("offsetPolygonVariableEdges — multi-edge collapse cascade validation", () => {
  beforeAll(async () => {
    await readyClipper();
  });

  // On a symmetric concave hexagon, several edges can collapse in sequence as the
  // uniform distance grows. buildStableInsetRing's edge-removal re-intersects only
  // the two (infinite) lines still active at each step, which can satisfy those
  // two lines while actually drifting closer than required to a *different*,
  // already-removed edge's true (clamped-segment) distance — producing a
  // candidate whose area impossibly INCREASES as the distance grows further.
  // violatesOriginalEdgeConstraints exists specifically to catch this; this test
  // reproduces the exact distances where, without that check, area rose from
  // 0.3 (d=1.1) to 3.0 (d=2.0) before an unrelated check happened to catch d=2.5.
  it("every distance past the point where several edges collapse in sequence is null, not an increasing-area result", () => {
    for (const d of [1.1, 1.3, 1.5, 1.7, 2.0, 2.5, 3.0]) {
      expect(offsetPolygonVariableEdges(lShape, [d, d, d, d, d, d]), `expected null at d=${d}`).toBeNull();
    }
  });
});
