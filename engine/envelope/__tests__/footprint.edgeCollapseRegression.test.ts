import { describe, it, expect, beforeAll } from "vitest";
import { readyClipper } from "../../geo/offset";
import { resolveRoadEdges, type RoadEdgeInput } from "../roadEdges";
import { resolveSetbackFootprint } from "../footprint";
import { buildHeightEnvelope, type TerraceEdgeInfo } from "../heightEnvelope";

/**
 * Regression test for a real bug found via the UI presets work (2026-12-06):
 * a concave plot with a road-facing corner pair at a convex corner crashed
 * buildHeightEnvelope with "edgeDistances.length (N) must equal the number of
 * edges (M)". Root cause: resolveSetbackFootprint's own internal
 * offsetPolygonVariableEdges call can legitimately collapse a corner's tiny
 * splay-chamfer edge when the adjacent road setbacks dwarf its 4m depth,
 * shrinking footprintRing's vertex count below the pre-offset `ring`'s — but
 * the old `edgeResults` (aligned to the pre-offset ring) didn't reflect that
 * collapse, so zipping it against footprintRing went out of sync.
 *
 * Fixed by making `edgeResults` itself always re-derived from whatever
 * footprintRing actually came back as (matchEdgesToFootprint, by direction +
 * offset-line matching) — one canonical field, aligned by construction, no
 * second array to accidentally reach for instead.
 *
 * For THIS fixture, the collapse is driven entirely by the footprint stage's
 * own road-edge setbacks (the corner's two adjacent edges are both
 * road-facing, so their required distance comes from cl.41's road-width
 * table, which does not depend on buildingHeightM at all within the 9-23m
 * bracket) — so the chamfer collapses identically at h=16 and h=18; what
 * differs between them is only whether buildHeightEnvelope's own terrace
 * loop ever needs to re-run offsetPolygonVariableEdges on the (correctly
 * 6-edge) footprint at all. Both must now succeed without throwing.
 */
describe("footprint edge-collapse regression (corner pair + narrowing height)", () => {
  beforeAll(async () => {
    await readyClipper();
  });

  const plotRing: [number, number][] = [[0, 0], [16, 0], [16, 8], [8, 8], [8, 16], [0, 16]];
  const edges: RoadEdgeInput[] = [
    { edgeIndex: 0, isRoadFacing: true, roadWidthM: 8, confidence: "confirmed" },
    { edgeIndex: 1, isRoadFacing: true, roadWidthM: 8, confidence: "confirmed" },
    { edgeIndex: 2, isRoadFacing: false, roadWidthM: 0, confidence: "confirmed" },
    { edgeIndex: 3, isRoadFacing: false, roadWidthM: 0, confidence: "confirmed" },
    { edgeIndex: 4, isRoadFacing: false, roadWidthM: 0, confidence: "confirmed" },
    { edgeIndex: 5, isRoadFacing: false, roadWidthM: 0, confidence: "confirmed" },
  ];

  function runAt(heightM: number) {
    const resolution = resolveRoadEdges(plotRing, edges);
    const footprint = resolveSetbackFootprint(plotRing, resolution, heightM, 1000);
    return { footprint };
  }

  it("the corner's splay chamfer collapses at the footprint stage: edgeResults has fewer edges than the pre-offset ring, at both h=16 and h=18", () => {
    for (const heightM of [16, 18]) {
      const { footprint } = runAt(heightM);
      expect(footprint.footprintRing).not.toBeNull();
      // `ring` (pre-offset, post-splay-cutback topology) has one extra vertex
      // for the chamfer; the ACTUAL footprintRing's edgeResults must reflect
      // that it did not survive the offset — this is the regression itself:
      // edgeResults must track the real collapse, not just repeat `ring`'s count.
      expect(footprint.edgeResults.length).toBeLessThan(footprint.ring.length);
      expect(footprint.edgeResults.length).toBe(6);
    }
  });

  it("h=16 and h=18 both run buildHeightEnvelope without throwing (the actual regression)", () => {
    for (const heightM of [16, 18]) {
      const { footprint } = runAt(heightM);
      expect(footprint.footprintRing).not.toBeNull();

      // edgeResults is now always the right length/order for footprintRing —
      // no separate array, nothing to go out of sync.
      const edgeInfos: TerraceEdgeInfo[] = footprint.edgeResults.map((r) => ({
        edgeIndex: r.edgeIndex,
        roadFacing: r.roadFacing,
        widthM: r.widthM,
        baseSetbackM: r.requiredDistanceM,
        confidence: r.confidence,
      }));

      expect(() =>
        buildHeightEnvelope({ footprintRing: footprint.footprintRing!, edgeInfos, maxHeightM: heightM }),
      ).not.toThrow();

      const envelope = buildHeightEnvelope({
        footprintRing: footprint.footprintRing!,
        edgeInfos,
        maxHeightM: heightM,
      });
      expect(envelope.terraces.length).toBeGreaterThan(0);
    }
  });

  it("h=24 (MR33 highrise override): goes footprint-infeasible for unrelated reasons, not a crash", () => {
    const { footprint } = runAt(24);
    expect(footprint.classification).not.toBe("normal");
    expect(footprint.footprintRing).toBeNull();
    expect(footprint.edgeResults).toEqual([]);
  });
});
