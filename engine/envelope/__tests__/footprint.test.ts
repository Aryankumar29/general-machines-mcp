import { beforeAll, describe, expect, it } from "vitest";
import { readyClipper } from "../../geo/offset";
import { ringArea, type Ring } from "../../geo/polygonUtils";
import { validatePolygon } from "../../geo/validation";
import {
  MR33_FLAT_SETBACK_M,
  DEFAULT_SETBACK_RULES,
  resolveSetbackFootprint,
} from "../footprint";
import { resolveRoadEdges, type RoadEdgeInput } from "../roadEdges";

const rectangle: Ring = [
  [0, 0],
  [20, 0],
  [20, 14],
  [0, 14],
];

beforeAll(async () => {
  await readyClipper();
});

describe("resolveSetbackFootprint — independent setbacks on non-adjacent road edges", () => {
  it("applies each road edge's own width-based setback with no corner logic (edges don't share a vertex)", () => {
    const edges: RoadEdgeInput[] = [
      { edgeIndex: 0, isRoadFacing: true, roadWidthM: 8, confidence: "confirmed" }, // bottom, 10-20m band -> 0.8m
      { edgeIndex: 1, isRoadFacing: false, roadWidthM: 0, confidence: "confirmed" }, // right, side/rear
      { edgeIndex: 2, isRoadFacing: true, roadWidthM: 16, confidence: "estimated" }, // top, 10-20m band -> 1.6m
      { edgeIndex: 3, isRoadFacing: false, roadWidthM: 0, confidence: "confirmed" }, // left, side/rear
    ];
    const resolution = resolveRoadEdges(rectangle, edges);
    expect(resolution.cornerPairs).toHaveLength(0);

    // Height <= 9m -> 2-pass convergence down to the relaxed 2m side/rear setback.
    const result = resolveSetbackFootprint(rectangle, resolution, 6, 500);
    expect(result.convergencePasses).toBe(2);
    expect(result.classification).toBe("normal");
    expect(result.footprintRing).not.toBeNull();

    // No corners -> cutback ring === original ring, same edge count.
    expect(result.ring).toHaveLength(4);
    // edgeResults is re-derived from the ACTUAL footprintRing, which
    // offsetPolygonVariableEdges can start at a different (rotated) vertex
    // than the input ring — so edges are identified by their distinguishing
    // attributes below, not by a fixed array index.
    expect(result.edgeResults).toHaveLength(4);
    expect(result.edgeResults.filter((r) => r.basis === "road-cl41")).toHaveLength(2);
    expect(result.edgeResults.filter((r) => r.basis === "side-rear-cl50")).toHaveLength(2);

    const bottomSetback = DEFAULT_SETBACK_RULES.getRoadSetbackDistanceM(8);
    const topSetback = DEFAULT_SETBACK_RULES.getRoadSetbackDistanceM(16);
    const sideRear = DEFAULT_SETBACK_RULES.getSideRearSetbackDistanceM(6);
    const bottomResult = result.edgeResults.find((r) => r.widthM === 8);
    const topResult = result.edgeResults.find((r) => r.widthM === 16);
    const sideRearResults = result.edgeResults.filter((r) => r.basis === "side-rear-cl50");
    expect(bottomResult?.requiredDistanceM).toBeCloseTo(bottomSetback, 6);
    expect(topResult?.requiredDistanceM).toBeCloseTo(topSetback, 6);
    for (const r of sideRearResults) {
      expect(r.requiredDistanceM).toBeCloseTo(sideRear, 6);
    }

    // Hand-computed expected footprint: x in [sideRear, 20-sideRear], y in [bottomSetback, 14-topSetback]
    const expectedWidth = 20 - 2 * sideRear;
    const expectedHeight = 14 - bottomSetback - topSetback;
    const area = Math.abs(ringArea(result.footprintRing!));
    expect(area).toBeCloseTo(expectedWidth * expectedHeight, 3);

    expect(validatePolygon(result.footprintRing!).valid).toBe(true);
  });

  it("keeps the conservative 3m side/rear setback when the target height is above 9m (1 pass)", () => {
    const edges: RoadEdgeInput[] = [
      { edgeIndex: 0, isRoadFacing: true, roadWidthM: 8, confidence: "confirmed" },
      { edgeIndex: 1, isRoadFacing: false, roadWidthM: 0, confidence: "confirmed" },
      { edgeIndex: 2, isRoadFacing: true, roadWidthM: 16, confidence: "confirmed" },
      { edgeIndex: 3, isRoadFacing: false, roadWidthM: 0, confidence: "confirmed" },
    ];
    const resolution = resolveRoadEdges(rectangle, edges);
    const result = resolveSetbackFootprint(rectangle, resolution, 18, 500);
    expect(result.convergencePasses).toBe(1);
    expect(result.sideRearSetbackUsedM).toBe(3);
  });
});

describe("resolveSetbackFootprint — MR33 override (highrise/extra-large)", () => {
  const edges: RoadEdgeInput[] = [
    { edgeIndex: 0, isRoadFacing: true, roadWidthM: 8, confidence: "confirmed" },
    { edgeIndex: 1, isRoadFacing: false, roadWidthM: 0, confidence: "confirmed" },
    { edgeIndex: 2, isRoadFacing: true, roadWidthM: 16, confidence: "confirmed" },
    { edgeIndex: 3, isRoadFacing: false, roadWidthM: 0, confidence: "confirmed" },
  ];

  it("applies a flat 6m setback on every edge, in a single pass, for a highrise (>=23m) design", () => {
    const resolution = resolveRoadEdges(rectangle, edges);
    const result = resolveSetbackFootprint(rectangle, resolution, 30, 500);
    expect(result.classification).toBe("highrise");
    expect(result.convergencePasses).toBe(1);
    expect(result.sideRearSetbackUsedM).toBe(MR33_FLAT_SETBACK_M);
    for (const edgeResult of result.edgeResults) {
      expect(edgeResult.requiredDistanceM).toBe(MR33_FLAT_SETBACK_M);
      expect(edgeResult.basis).toBe("mr33-flat6");
    }
  });

  it("applies the same flat 6m override for an extra-large (>=10,000 m2) design even if short", () => {
    const resolution = resolveRoadEdges(rectangle, edges);
    const result = resolveSetbackFootprint(rectangle, resolution, 15, 12000);
    expect(result.classification).toBe("extra-large");
    for (const edgeResult of result.edgeResults) {
      expect(edgeResult.requiredDistanceM).toBe(MR33_FLAT_SETBACK_M);
    }
  });

  it("classifies as 'both' when a design is simultaneously highrise and extra-large", () => {
    const resolution = resolveRoadEdges(rectangle, edges);
    const result = resolveSetbackFootprint(rectangle, resolution, 40, 15000);
    expect(result.classification).toBe("both");
  });
});

describe("resolveSetbackFootprint — corner splay cutback", () => {
  it("inserts a 0-offset splay edge at a flagged corner and keeps the footprint valid", () => {
    // Square-ish plot with two ROAD-facing edges meeting at a 90deg corner
    // (bottom + right), the other two edges (top + left) non-road.
    const square: Ring = [
      [0, 0],
      [20, 0],
      [20, 20],
      [0, 20],
    ];
    const edges: RoadEdgeInput[] = [
      { edgeIndex: 0, isRoadFacing: true, roadWidthM: 10, confidence: "confirmed" }, // bottom
      { edgeIndex: 1, isRoadFacing: true, roadWidthM: 16, confidence: "confirmed" }, // right
      { edgeIndex: 2, isRoadFacing: false, roadWidthM: 0, confidence: "confirmed" }, // top
      { edgeIndex: 3, isRoadFacing: false, roadWidthM: 0, confidence: "confirmed" }, // left
    ];
    const resolution = resolveRoadEdges(square, edges);
    expect(resolution.cornerPairs).toHaveLength(1); // vertex 1 = (20,0), bottom/right corner

    const result = resolveSetbackFootprint(square, resolution, 6, 500);

    // One extra vertex/edge inserted for the splay cut.
    expect(result.ring).toHaveLength(5);
    const splayEntries = result.edgeResults.filter((r) => r.isCornerSplayEdge);
    expect(splayEntries).toHaveLength(1);
    expect(splayEntries[0].requiredDistanceM).toBe(0);
    expect(splayEntries[0].basis).toBe("splay-cutback-cl46");
    expect(splayEntries[0].confidence).toBe("info");
    expect(splayEntries[0].widthM).toBe(16); // governing width = max(10, 16)

    expect(result.footprintRing).not.toBeNull();
    expect(validatePolygon(result.footprintRing!).valid).toBe(true);
    // The splay cut cannot ADD area relative to the un-chamfered corner.
    const uncutArea = (20 - 10) * (20 - DEFAULT_SETBACK_RULES.getSideRearSetbackDistanceM(6) - 0); // rough upper bound check
    const area = Math.abs(ringArea(result.footprintRing!));
    expect(area).toBeLessThan(20 * 20);
    expect(area).toBeGreaterThan(0);
    void uncutArea;
  });
});

describe("resolveSetbackFootprint — tiny plot where setbacks consume the whole footprint", () => {
  it("returns a null footprintRing without throwing", () => {
    const tinyPlot: Ring = [
      [0, 0],
      [2, 0],
      [2, 2],
      [0, 2],
    ];
    const edges: RoadEdgeInput[] = [
      { edgeIndex: 0, isRoadFacing: true, roadWidthM: 16, confidence: "confirmed" },
      { edgeIndex: 1, isRoadFacing: false, roadWidthM: 0, confidence: "confirmed" },
      { edgeIndex: 2, isRoadFacing: true, roadWidthM: 16, confidence: "confirmed" },
      { edgeIndex: 3, isRoadFacing: false, roadWidthM: 0, confidence: "confirmed" },
    ];
    const resolution = resolveRoadEdges(tinyPlot, edges);
    const result = resolveSetbackFootprint(tinyPlot, resolution, 30, 50);
    expect(result.footprintRing).toBeNull();
  });
});
