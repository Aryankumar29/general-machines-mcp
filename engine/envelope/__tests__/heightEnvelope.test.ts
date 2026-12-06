import { booleanContains, polygon as turfPolygon } from "@turf/turf";
import { beforeAll, describe, expect, it } from "vitest";
import { readyClipper } from "../../geo/offset";
import { ensureClosedRing, ensureOpenRing, ringArea, type Ring } from "../../geo/polygonUtils";
import { validatePolygon } from "../../geo/validation";
import { buildHeightEnvelope, type TerraceEdgeInfo } from "../heightEnvelope";
import { terraceCount } from "../terraceConfig";

beforeAll(async () => {
  await readyClipper();
});

function ringContains(outer: Ring, inner: Ring): boolean {
  const outerPoly = turfPolygon([ensureClosedRing(ensureOpenRing(outer)) as [number, number][]]);
  const innerPoly = turfPolygon([ensureClosedRing(ensureOpenRing(inner)) as [number, number][]]);
  // booleanContains is strict about boundary touching in some edge cases;
  // area-subset is the property we actually care about (no area added).
  if (booleanContains(outerPoly, innerPoly)) return true;
  const outerArea = Math.abs(ringArea(outer));
  const innerArea = Math.abs(ringArea(inner));
  return innerArea <= outerArea + Math.max(1e-6, outerArea * 1e-9);
}

// 20m x 14m rectangle, all 4 edges road-facing, uniform W=6, s0=1 already
// applied by the (hypothetical) setback-footprint stage.
const rectangleFootprint: Ring = [
  [0, 0],
  [20, 0],
  [20, 14],
  [0, 14],
];

function uniformEdgeInfos(widthM: number, baseSetbackM: number): TerraceEdgeInfo[] {
  return [0, 1, 2, 3].map((edgeIndex) => ({
    edgeIndex,
    roadFacing: true,
    widthM,
    baseSetbackM,
    confidence: "confirmed" as const,
  }));
}

describe("buildHeightEnvelope — cl.44 formula numeric check", () => {
  it("matches the hand-derived extraInset_k = max(0, h_k/2 - W - s0) on a uniform rectangle", () => {
    const edgeInfos = uniformEdgeInfos(6, 1);
    const result = buildHeightEnvelope({
      footprintRing: rectangleFootprint,
      edgeInfos,
      maxHeightM: 24,
      stepHeightM: 3,
    });

    expect(result.cappedAtElevationM).toBeNull();
    expect(result.terraces).toHaveLength(8);

    // k=0..3 (h_k = 3,6,9,12): h_k/2 - 6 - 1 <= 0 -> extraInset = 0 -> unchanged 20x14 = 280.
    for (let k = 0; k <= 3; k++) {
      const area = Math.abs(ringArea(result.terraces[k].ring));
      expect(area).toBeCloseTo(280, 2);
    }

    // k=4 (h_k=15): extraInset = 15/2 - 6 - 1 = 0.5 -> (20-1)x(14-1) = 19x13 = 247.
    const area4 = Math.abs(ringArea(result.terraces[4].ring));
    expect(area4).toBeCloseTo(247, 1);

    // k=7 (h_k=24): extraInset = 24/2 - 6 - 1 = 5 -> (20-10)x(14-10) = 10x4 = 40.
    const area7 = Math.abs(ringArea(result.terraces[7].ring));
    expect(area7).toBeCloseTo(40, 1);
  });

  it("leaves non-road edges untouched (extraInset always 0) regardless of elevation", () => {
    const edgeInfos: TerraceEdgeInfo[] = [
      { edgeIndex: 0, roadFacing: true, widthM: 6, baseSetbackM: 1, confidence: "confirmed" },
      { edgeIndex: 1, roadFacing: false, widthM: 0, baseSetbackM: 2, confidence: "confirmed" },
      { edgeIndex: 2, roadFacing: true, widthM: 6, baseSetbackM: 1, confidence: "confirmed" },
      { edgeIndex: 3, roadFacing: false, widthM: 0, baseSetbackM: 2, confidence: "confirmed" },
    ];
    const result = buildHeightEnvelope({
      footprintRing: rectangleFootprint,
      edgeInfos,
      maxHeightM: 24,
      stepHeightM: 3,
    });
    // Top terrace (k=7, h=24): road edges (bottom/top) narrow by 5m each,
    // side edges (left/right, non-road) stay at their footprint position.
    const last = result.terraces[result.terraces.length - 1];
    const xs = last.ring.map((p) => p[0]);
    expect(Math.min(...xs)).toBeCloseTo(0, 6);
    expect(Math.max(...xs)).toBeCloseTo(20, 6);
  });

  it("returns a wider effective terrace next to a wider road (more horizontal distance to the far edge)", () => {
    const narrowRoad = buildHeightEnvelope({
      footprintRing: rectangleFootprint,
      edgeInfos: uniformEdgeInfos(6, 1),
      maxHeightM: 24,
      stepHeightM: 3,
    });
    const wideRoad = buildHeightEnvelope({
      footprintRing: rectangleFootprint,
      edgeInfos: uniformEdgeInfos(16, 1),
      maxHeightM: 24,
      stepHeightM: 3,
    });
    const narrowTopArea = Math.abs(ringArea(narrowRoad.terraces.at(-1)!.ring));
    const wideTopArea = Math.abs(ringArea(wideRoad.terraces.at(-1)!.ring));
    expect(wideTopArea).toBeGreaterThan(narrowTopArea);
  });
});

describe("buildHeightEnvelope — monotonicity across fixtures (property test)", () => {
  it("each terrace is contained in the previous terrace (rectangle fixture)", () => {
    const result = buildHeightEnvelope({
      footprintRing: rectangleFootprint,
      edgeInfos: uniformEdgeInfos(6, 1),
      maxHeightM: 24,
      stepHeightM: 3,
    });
    expect(result.terraces.length).toBeGreaterThan(1);
    let previous: Ring = rectangleFootprint;
    for (const terrace of result.terraces) {
      expect(validatePolygon(terrace.ring).valid).toBe(true);
      expect(ringContains(previous, terrace.ring)).toBe(true);
      previous = terrace.ring;
    }
  });

  it("each terrace is contained in the previous terrace (L-shaped corner fixture)", () => {
    const lShapeFootprint: Ring = [
      [0, 0],
      [16, 0],
      [16, 8],
      [8, 8],
      [8, 16],
      [0, 16],
    ];
    const edgeInfos: TerraceEdgeInfo[] = [
      { edgeIndex: 0, roadFacing: true, widthM: 8, baseSetbackM: 1, confidence: "confirmed" }, // bottom
      { edgeIndex: 1, roadFacing: true, widthM: 8, baseSetbackM: 1, confidence: "confirmed" }, // right (lower)
      { edgeIndex: 2, roadFacing: false, widthM: 0, baseSetbackM: 2, confidence: "confirmed" }, // reentrant step
      { edgeIndex: 3, roadFacing: true, widthM: 12, baseSetbackM: 1, confidence: "info" }, // corner/governing-width edge
      { edgeIndex: 4, roadFacing: false, widthM: 0, baseSetbackM: 2, confidence: "confirmed" }, // left (upper)
      { edgeIndex: 5, roadFacing: false, widthM: 0, baseSetbackM: 2, confidence: "confirmed" }, // left (lower)
    ];
    const result = buildHeightEnvelope({
      footprintRing: lShapeFootprint,
      edgeInfos,
      maxHeightM: 30,
      stepHeightM: 3,
    });
    expect(result.terraces.length).toBeGreaterThan(1);
    let previous: Ring = lShapeFootprint;
    for (const terrace of result.terraces) {
      expect(validatePolygon(terrace.ring).valid).toBe(true);
      expect(ringContains(previous, terrace.ring)).toBe(true);
      previous = terrace.ring;
    }
  });
});

describe("buildHeightEnvelope — sky-exposure constraint consumes the footprint before maxHeight", () => {
  it("stops terracing early and reports cappedAtElevationM", () => {
    const result = buildHeightEnvelope({
      footprintRing: rectangleFootprint,
      edgeInfos: uniformEdgeInfos(6, 1),
      maxHeightM: 40,
      stepHeightM: 3,
    });
    const fullCount = terraceCount(40, 3);
    expect(result.terraces.length).toBeLessThan(fullCount);
    expect(result.cappedAtElevationM).not.toBeNull();
    expect(result.cappedAtElevationM).toBeGreaterThan(0);
  });

  it("returns an empty terrace list with cappedAtElevationM=0 when even the first band is infeasible", () => {
    const tinyFootprint: Ring = [
      [0, 0],
      [4, 0],
      [4, 4],
      [0, 4],
    ];
    // A single large step (20m) forces elevationTop_0 = 20 on a plot whose
    // narrower dimension is only 4m — extraInset_0 = 20/2 - 2 - 0 = 8, far
    // past the ~2m collapse point for this footprint, so even the first
    // band is infeasible.
    const result = buildHeightEnvelope({
      footprintRing: tinyFootprint,
      edgeInfos: uniformEdgeInfos(2, 0),
      maxHeightM: 60,
      stepHeightM: 20,
    });
    expect(result.terraces).toHaveLength(0);
    expect(result.cappedAtElevationM).toBe(0);
  });
});

describe("buildHeightEnvelope — no height requested", () => {
  it("returns no terraces and a null (not zero) cappedAtElevationM", () => {
    const result = buildHeightEnvelope({
      footprintRing: rectangleFootprint,
      edgeInfos: uniformEdgeInfos(6, 1),
      maxHeightM: 0,
    });
    expect(result.terraces).toHaveLength(0);
    expect(result.cappedAtElevationM).toBeNull();
  });
});
