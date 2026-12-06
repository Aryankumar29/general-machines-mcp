import { beforeAll, describe, expect, it } from "vitest";
import { offsetPolygonVariableEdges, readyClipper } from "../../geo/offset";
import { ringArea } from "../../geo/polygonUtils";
import { validatePolygon } from "../../geo/validation";
import { resolveRoadEdges, type RoadEdgeInput } from "../roadEdges";
import { resolveSetbackFootprint } from "../footprint";

// Regression test for a real-world bug found via browser testing: a large, simple
// convex plot with roads on all sides and <135 degree corners (triggering a splay
// cutback at every corner, per MR55 cl.46) was wrongly reported as having no
// buildable footprint. Root cause was in offsetPolygonVariableEdges itself (see
// engine/geo/__tests__/offset.test.ts's "alternating zero/positive distances"
// suite) — this test covers the full real pipeline (resolveRoadEdges ->
// resolveSetbackFootprint -> offsetPolygonVariableEdges) end to end, since the
// splay-cutback topology (short zero-distance chamfer edges alternating with long
// positive-distance road edges) is the normal case for any plot with multiple
// road-facing edges meeting at a <135 degree corner, not a rare edge case.
describe("resolveSetbackFootprint — splay-cutback corners on a large convex plot", () => {
  beforeAll(async () => {
    await readyClipper();
  });

  it("a ~400m-sided convex quad with 8m roads on all sides and 12m height has a non-null footprint", () => {
    const plotRing: [number, number][] = [
      [669446.2775575353, 1518681.4140316707],
      [669617.8874827038, 1518279.3816474217],
      [669908.37775717, 1518369.7003579957],
      [669818.8293921208, 1518797.2459277268],
    ];

    const edges: RoadEdgeInput[] = [0, 1, 2, 3].map((edgeIndex) => ({
      edgeIndex,
      isRoadFacing: true,
      roadWidthM: 8,
      confidence: "confirmed" as const,
    }));

    const resolution = resolveRoadEdges(plotRing, edges);
    const footprint = resolveSetbackFootprint(plotRing, resolution, 12, 3000);

    // Sanity: the post-splay 8-point ring itself must be a valid simple polygon —
    // if this fails, the bug is in the splay-cutback construction, not in offsetting.
    expect(validatePolygon(footprint.ring).valid).toBe(true);

    expect(footprint.footprintRing).not.toBeNull();
    expect(Math.abs(ringArea(footprint.footprintRing!))).toBeCloseTo(147849.9976196289, 0);

    // Should match offsetting the original (pre-splay) quad uniformly by the 2m
    // road setback directly — the splay edges (0 required distance) should
    // contribute nothing once they collapse out of the topology.
    const rawQuadOffset = offsetPolygonVariableEdges(plotRing, [2, 2, 2, 2]);
    expect(rawQuadOffset).not.toBeNull();
    expect(Math.abs(ringArea(footprint.footprintRing!))).toBeCloseTo(
      Math.abs(ringArea(rawQuadOffset!)),
      3,
    );
  });
});
