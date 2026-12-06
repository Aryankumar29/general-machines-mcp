import { describe, expect, it } from "vitest";
import type { Ring } from "../../geo/polygonUtils";
import {
  CORNER_ANGLE_THRESHOLD_DEG,
  GENERAL_FRONTAGE_CAP_M,
  SHOPHOUSE_FRONTAGE_CAP_M,
  SPLAY_CUTBACK_DISTANCE_M,
  resolveRoadEdges,
  type RoadEdgeInput,
} from "../roadEdges";

/**
 * Builds a triangle A-B-C where B sits at the origin and the INTERIOR angle
 * at B is exactly `thetaDeg`. Calibrated against polygonUtils's own
 * interiorAngleAtVertex convention using the square fixture from
 * offset.test.ts: for CCW vertex B with prev A and next C, placing BA at
 * direction 180 deg and BC at direction (180 - theta) deg reproduces a
 * square's verified 90 deg corner, so the same construction is used here
 * for arbitrary theta.
 */
function cornerTriangle(thetaDeg: number, armLength = 10): Ring {
  const toRad = (d: number) => (d * Math.PI) / 180;
  const b: [number, number] = [0, 0];
  const a: [number, number] = [b[0] + armLength * Math.cos(toRad(180)), b[1] + armLength * Math.sin(toRad(180))];
  const phiBC = 180 - thetaDeg;
  const c: [number, number] = [
    b[0] + armLength * Math.cos(toRad(phiBC)),
    b[1] + armLength * Math.sin(toRad(phiBC)),
  ];
  return [a, b, c];
}

function roadEdgesFor(ring: Ring, widths: { ab: number; bc: number; ca: number }): RoadEdgeInput[] {
  // ring = [A, B, C]; edge 0 = A->B, edge 1 = B->C, edge 2 = C->A.
  return [
    { edgeIndex: 0, isRoadFacing: true, roadWidthM: widths.ab, confidence: "confirmed" },
    { edgeIndex: 1, isRoadFacing: true, roadWidthM: widths.bc, confidence: "confirmed" },
    { edgeIndex: 2, isRoadFacing: false, roadWidthM: 0, confidence: "confirmed" },
  ];
}

describe("resolveRoadEdges — corner angle threshold (<135deg)", () => {
  it("detects a corner pair at a 90deg vertex", () => {
    const ring = cornerTriangle(90);
    const resolution = resolveRoadEdges(ring, roadEdgesFor(ring, { ab: 10, bc: 14, ca: 0 }));
    expect(resolution.cornerPairs).toHaveLength(1);
    expect(resolution.cornerPairs[0].interiorAngleDeg).toBeCloseTo(90, 3);
  });

  it("detects a corner pair just under the 135deg threshold (134deg)", () => {
    const ring = cornerTriangle(134);
    const resolution = resolveRoadEdges(ring, roadEdgesFor(ring, { ab: 10, bc: 14, ca: 0 }));
    expect(resolution.cornerPairs).toHaveLength(1);
    expect(resolution.cornerPairs[0].interiorAngleDeg).toBeCloseTo(134, 2);
  });

  it("does NOT detect a corner pair at exactly 135deg (boundary is exclusive)", () => {
    const ring = cornerTriangle(CORNER_ANGLE_THRESHOLD_DEG);
    const resolution = resolveRoadEdges(ring, roadEdgesFor(ring, { ab: 10, bc: 14, ca: 0 }));
    expect(resolution.cornerPairs).toHaveLength(0);
  });

  it("does NOT detect a corner pair at 160deg", () => {
    const ring = cornerTriangle(160);
    const resolution = resolveRoadEdges(ring, roadEdgesFor(ring, { ab: 10, bc: 14, ca: 0 }));
    expect(resolution.cornerPairs).toHaveLength(0);
  });

  it("computes governing width as the max of the pair, and flags the narrower edge", () => {
    const ring = cornerTriangle(90);
    const resolution = resolveRoadEdges(ring, roadEdgesFor(ring, { ab: 10, bc: 16, ca: 0 }));
    const pair = resolution.cornerPairs[0];
    expect(pair.governingWidthM).toBe(16);
    expect(pair.narrowerWidthM).toBe(10);
    expect(pair.narrowerEdgeIndex).toBe(0);
  });

  it("flags the general 60m frontage cap and 4m splay cutback by default", () => {
    const ring = cornerTriangle(90);
    const resolution = resolveRoadEdges(ring, roadEdgesFor(ring, { ab: 10, bc: 16, ca: 0 }));
    const pair = resolution.cornerPairs[0];
    expect(pair.frontageCapM).toBe(GENERAL_FRONTAGE_CAP_M);
    expect(pair.splayCutbackRequired).toBe(true);
    expect(pair.splayDistanceM).toBe(SPLAY_CUTBACK_DISTANCE_M);
  });

  it("uses the 15m shophouse frontage cap when requested", () => {
    const ring = cornerTriangle(90);
    const resolution = resolveRoadEdges(
      ring,
      roadEdgesFor(ring, { ab: 10, bc: 16, ca: 0 }),
      { isShophouse: true },
    );
    expect(resolution.cornerPairs[0].frontageCapM).toBe(SHOPHOUSE_FRONTAGE_CAP_M);
  });

  it("does not pair two road-facing edges that do not share a vertex", () => {
    const rectangle: Ring = [
      [0, 0],
      [20, 0],
      [20, 14],
      [0, 14],
    ];
    const edges: RoadEdgeInput[] = [
      { edgeIndex: 0, isRoadFacing: true, roadWidthM: 8, confidence: "confirmed" },
      { edgeIndex: 1, isRoadFacing: false, roadWidthM: 0, confidence: "confirmed" },
      { edgeIndex: 2, isRoadFacing: true, roadWidthM: 16, confidence: "estimated" },
      { edgeIndex: 3, isRoadFacing: false, roadWidthM: 0, confidence: "confirmed" },
    ];
    const resolution = resolveRoadEdges(rectangle, edges);
    expect(resolution.cornerPairs).toHaveLength(0);
  });

  it("throws on a length mismatch between the ring and edges array", () => {
    const rectangle: Ring = [
      [0, 0],
      [20, 0],
      [20, 14],
      [0, 14],
    ];
    expect(() =>
      resolveRoadEdges(rectangle, [
        { edgeIndex: 0, isRoadFacing: true, roadWidthM: 8, confidence: "confirmed" },
      ]),
    ).toThrow();
  });
});
