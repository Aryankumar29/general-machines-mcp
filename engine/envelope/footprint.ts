import { offsetPolygonVariableEdges } from "../geo/offset";
import { ensureCCW, ensureOpenRing, type Ring } from "../geo/polygonUtils";
import { validatePolygonOrThrow } from "../geo/validation";
import { classifyScale as realClassifyScale } from "../rules/classification";
import { frontSetbackDistance, sideRearWallOpeningSetback } from "../rules/setback";
import { MR33_FLAT_SETBACK_M } from "../rules/zones/por3";
import type { Confidence, CornerPair, RoadEdgeInput, RoadEdgeResolution } from "./roadEdges";

// NOTE: callers must have already called `readyClipper()` once (see
// engine/geo/offset.ts) before invoking resolveSetbackFootprint — this
// module does not call it itself.

export { MR33_FLAT_SETBACK_M };

// ---------------------------------------------------------------------------
// This module depends on engine/rules/setback.ts and
// engine/rules/classification.ts (now landed) via the small SetbackRules /
// ClassificationRules interfaces below, so it stays independently testable.
// The DEFAULT_* implementations adapt the two real differences from what
// this file originally assumed before that module existed:
//   1. frontSetbackDistance() returns measuredFrom: "centerline" | "boundary"
//      instead of an already-boundary-relative number — cl.41's table really
//      is specified from the road CENTERLINE for narrow roads (<10m) and from
//      the BOUNDARY for wider roads; offsetPolygonVariableEdges needs a
//      boundary-relative distance, so the centerline case subtracts half the
//      road width here (boundary ~= centerline - W/2), clamped at 0.
//   2. sideRearWallOpeningSetback() returns a discriminated union that is
//      NOT applicable at/above 23m (cl.50 has no tier there) — this module
//      only ever calls it when classification is "normal" (buildingHeightM
//      < 23 and gfaM2 < 10000, the MR33 trigger thresholds), so it should
//      always be applicable in that branch; the fallback below is defensive.
// ---------------------------------------------------------------------------

export interface SetbackRules {
  /** MR55 cl.41, meters, measured from the property BOUNDARY (not centerline). */
  getRoadSetbackDistanceM(roadWidthM: number): number;
  /** MR55 cl.50, meters: 2 if finalHeightM <= 9, else 3. Only called when
   * classification is "normal" — never at/above the 23m MR33 threshold. */
  getSideRearSetbackDistanceM(finalHeightM: number): number;
}

export type ScaleClassification = "normal" | "highrise" | "extra-large" | "both";

export interface ClassificationRules {
  classifyScale(input: { heightM: number; gfaM2: number }): ScaleClassification;
}

export const DEFAULT_SETBACK_RULES: SetbackRules = {
  getRoadSetbackDistanceM(roadWidthM: number): number {
    const result = frontSetbackDistance(roadWidthM);
    if (result.measuredFrom === "centerline") {
      return Math.max(0, result.requiredDistanceM - roadWidthM / 2);
    }
    return result.requiredDistanceM;
  },
  getSideRearSetbackDistanceM(finalHeightM: number): number {
    const result = sideRearWallOpeningSetback(finalHeightM);
    if (!result.applicable) {
      throw new Error(
        `getSideRearSetbackDistanceM: cl.50 not applicable at ${finalHeightM}m (${result.reason}) — ` +
          "caller must not invoke this outside the 'normal' classification branch.",
      );
    }
    return result.requiredDistanceM;
  },
};

export const DEFAULT_CLASSIFICATION_RULES: ClassificationRules = {
  classifyScale({ heightM, gfaM2 }: { heightM: number; gfaM2: number }): ScaleClassification {
    return realClassifyScale({ heightM, gfaOrLargestFloorM2: gfaM2 });
  },
};

// A height just over the cl.50 9m breakpoint, used to force the 3m side/rear
// branch during the footprint stage's conservative first pass regardless of
// the design's actual target height.
const CONSERVATIVE_PROBE_HEIGHT_M = 9.000001;

export type FootprintEdgeBasis =
  | "road-cl41"
  | "side-rear-cl50"
  | "mr33-flat6"
  | "splay-cutback-cl46";

export interface FootprintEdgeResult {
  /** Index into the edges of the RETURNED `ring` (post splay-cutback — may have
   * more edges than the input plotRing, see CornerPair/splay handling below). */
  edgeIndex: number;
  requiredDistanceM: number;
  basis: FootprintEdgeBasis;
  roadFacing: boolean;
  /** Own road width for a normal road edge; governing width for a corner/splay
   * edge; 0 for a non-road edge. */
  widthM: number;
  confidence: Confidence | "info";
  isCornerSplayEdge: boolean;
  sourceCornerVertexIndex?: number;
}

export interface SetbackFootprintResult {
  /** The plot ring actually offset — the input plotRing with each flagged
   * corner (MR55 cl.45/46, interior angle <135°) pre-chamfered by its 4m
   * splay cutback, so offsetPolygonVariableEdges handles the splay line and
   * every other edge's own setback in one combined, correctly-intersected
   * call (reusing the one shared inset primitive, not a second algorithm). */
  ring: Ring;
  /** null if the required setbacks consume the whole footprint. */
  footprintRing: Ring | null;
  /**
   * Aligned 1:1 with the ACTUAL `footprintRing`'s edges — by construction,
   * not by a length check. `ring` (the pre-offset, post-splay-cutback
   * topology) can have MORE edges than `footprintRing` ends up with: when a
   * corner's splay cutback is small relative to the setback applied to its
   * two adjacent road edges, insetting can make that tiny chamfer edge
   * vanish entirely (the building line ends up nowhere near that corner, so
   * one plain vertex suffices there) — correct geometry, not a bug, but it
   * means a naive index zip against the pre-offset topology silently goes
   * out of sync. This array is re-derived from whatever `footprintRing`
   * actually came back as (see matchEdgesToFootprint), so it is always the
   * right length and in the right order for it — there is no separate
   * pre-offset array to accidentally reach for instead. Empty if
   * footprintRing is null (no envelope to describe).
   */
  edgeResults: FootprintEdgeResult[];
  sideRearSetbackUsedM: number;
  classification: ScaleClassification;
  convergencePasses: 1 | 2;
}

interface EdgeMeta {
  roadFacing: boolean;
  widthM: number;
  confidence: Confidence | "info";
  isCornerSplayEdge: boolean;
  sourceCornerVertexIndex?: number;
}

function metaFromInput(input: RoadEdgeInput): EdgeMeta {
  return {
    roadFacing: input.isRoadFacing,
    widthM: input.isRoadFacing ? input.roadWidthM : 0,
    confidence: input.confidence,
    isCornerSplayEdge: false,
  };
}

function splayMeta(corner: CornerPair): EdgeMeta {
  return {
    roadFacing: true,
    widthM: corner.governingWidthM,
    confidence: "info",
    isCornerSplayEdge: true,
    sourceCornerVertexIndex: corner.vertexIndex,
  };
}

/**
 * Pre-chamfers every flagged corner (splayCutbackRequired, MR55 cl.45/46) of
 * `plotRing` by cutting a point `splayDistanceM` back along each of the
 * corner's two road-facing edges and connecting them with a new edge. That
 * new edge is handed to offsetPolygonVariableEdges with distance 0 (the
 * splay line itself IS the required cutback; no further inset is owed on
 * top of it there), while every other edge keeps its own required setback
 * distance — one combined offsetPolygonVariableEdges call then produces the
 * correctly-intersected result, since that primitive already does a
 * correct per-vertex variable-distance inset across the whole polygon.
 *
 * If a corner's adjacent edge is shorter than 2x the splay distance, the cut
 * is clamped to half that edge's length (producing a smaller, still-valid,
 * non-crossing chamfer) rather than producing degenerate/overlapping points.
 * A plot this small at a regulated road corner is an edge case the plan does
 * not address; flagged in the report rather than silently mishandled.
 */
function applySplayCutbacks(
  plotRing: Ring,
  resolution: RoadEdgeResolution,
): { ring: Ring; edgeMeta: EdgeMeta[] } {
  const open = ensureOpenRing(ensureCCW(plotRing));
  const n = open.length;

  const edgeByIndex = new Map(resolution.edges.map((e) => [e.edgeIndex, e]));
  const cornerByVertex = new Map(resolution.cornerPairs.map((c) => [c.vertexIndex, c]));

  const outPoints: Ring = [];
  const outEdgeMeta: EdgeMeta[] = [];

  for (let i = 0; i < n; i++) {
    const corner = cornerByVertex.get(i);
    const edgeStartingHere = edgeByIndex.get(i);
    if (!edgeStartingHere) {
      throw new Error(`applySplayCutbacks: missing RoadEdgeInput for edgeIndex ${i}`);
    }
    const originalEdgeMeta = metaFromInput(edgeStartingHere);

    if (!corner) {
      outPoints.push(open[i]);
      outEdgeMeta.push(originalEdgeMeta);
      continue;
    }

    const prev = open[(i - 1 + n) % n];
    const curr = open[i];
    const next = open[(i + 1) % n];

    const d1 = Math.hypot(prev[0] - curr[0], prev[1] - curr[1]);
    const d2 = Math.hypot(next[0] - curr[0], next[1] - curr[1]);
    const cut1 = Math.min(corner.splayDistanceM, d1 / 2);
    const cut2 = Math.min(corner.splayDistanceM, d2 / 2);
    const t1 = d1 > 0 ? cut1 / d1 : 0;
    const t2 = d2 > 0 ? cut2 / d2 : 0;

    const v1: [number, number] = [
      curr[0] + (prev[0] - curr[0]) * t1,
      curr[1] + (prev[1] - curr[1]) * t1,
    ];
    const v2: [number, number] = [
      curr[0] + (next[0] - curr[0]) * t2,
      curr[1] + (next[1] - curr[1]) * t2,
    ];

    outPoints.push(v1);
    outEdgeMeta.push(splayMeta(corner));
    outPoints.push(v2);
    outEdgeMeta.push(originalEdgeMeta);
  }

  return { ring: outPoints, edgeMeta: outEdgeMeta };
}

/**
 * Re-attributes each edge of the ACTUAL offset output (`footprintRing`) back
 * to whichever `sourceRing` edge it came from, so per-edge metadata
 * (road-facing, width, basis, confidence) stays correct even when
 * offsetPolygonVariableEdges's vertex count doesn't match the input's (see
 * footprintEdgeResults' docs — most commonly a vanishing splay chamfer).
 *
 * Every edge offsetPolygonVariableEdges produces is, by construction of its
 * per-vertex method, a straight translation of some source edge's own line
 * (never a newly synthesized direction) — EITHER that edge's own inset line
 * (source point shifted by its own requiredDistanceM along its inward
 * normal) OR, when the containment-clamp against the original polygon
 * kicks in, the ORIGINAL (un-inset, distance-0) line itself. A target edge
 * is matched to the source edge whose line (checked at both of those
 * offsets) it is parallel to AND coincident with (perpendicular distance
 * ~0), using the edge's midpoint as the representative test point.
 */
function matchEdgesToFootprint(
  sourceRing: Ring,
  distances: number[],
  sourceResults: FootprintEdgeResult[],
  footprintRing: Ring,
): FootprintEdgeResult[] {
  const source = ensureOpenRing(ensureCCW(sourceRing));
  const n = source.length;
  const target = ensureOpenRing(ensureCCW(footprintRing));
  const m = target.length;
  const TOLERANCE_M = 1e-2;

  interface Candidate {
    sourceIndex: number;
    ux: number;
    uy: number;
    nx: number;
    ny: number;
    point: [number, number];
  }
  const candidates: Candidate[] = [];
  for (let i = 0; i < n; i++) {
    const a = source[i];
    const b = source[(i + 1) % n];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (len < 1e-9) continue;
    const ux = (b[0] - a[0]) / len;
    const uy = (b[1] - a[1]) / len;
    const nx = -uy; // inward normal, CCW convention (matches offset.ts's own construction)
    const ny = ux;
    const insetDistances = distances[i] === 0 ? [0] : [distances[i], 0];
    for (const d of insetDistances) {
      candidates.push({ sourceIndex: i, ux, uy, nx, ny, point: [a[0] + nx * d, a[1] + ny * d] });
    }
  }

  const out: FootprintEdgeResult[] = [];
  for (let j = 0; j < m; j++) {
    const a = target[j];
    const b = target[(j + 1) % m];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (len < 1e-9) {
      throw new Error(`matchEdgesToFootprint: degenerate zero-length edge ${j} in footprintRing`);
    }
    const dirX = (b[0] - a[0]) / len;
    const dirY = (b[1] - a[1]) / len;
    const mid: [number, number] = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];

    let bestIndex: number | null = null;
    let bestPerp = Infinity;
    for (const c of candidates) {
      const aligned = c.ux * dirX + c.uy * dirY;
      if (aligned < 1 - 1e-6) continue; // must be parallel, same orientation (no reversal)
      const perp = Math.abs((mid[0] - c.point[0]) * c.nx + (mid[1] - c.point[1]) * c.ny);
      if (perp < bestPerp) {
        bestPerp = perp;
        bestIndex = c.sourceIndex;
      }
    }
    if (bestIndex === null || bestPerp > TOLERANCE_M) {
      throw new Error(
        `matchEdgesToFootprint: could not attribute footprintRing edge ${j} to any source edge ` +
          "(offsetPolygonVariableEdges produced geometry this module's edge-tracking heuristic " +
          "doesn't recognize) — this ring/distances combination needs investigation.",
      );
    }
    out.push({ ...sourceResults[bestIndex], edgeIndex: j });
  }
  return out;
}

/**
 * Setback-footprint stage. Calls engine/rules' setback/classification
 * functions (via the injectable SetbackRules/ClassificationRules above) per
 * edge based on `resolution`, pre-chamfers flagged corners (splay cutback),
 * then offsets via the one shared `offsetPolygonVariableEdges` primitive.
 *
 * Side/rear setback is height-dependent (cl.50: 2m if finalHeight<=9m, else
 * 3m), so this runs the conservative 3m pass first; if the design's target
 * height is already known to be <=9m, it retries with the looser 2m —
 * converging in at most 2 passes. MR33 (highrise/extra-large) bypasses this
 * entirely with a flat 6m on every edge (1 pass).
 */
export function resolveSetbackFootprint(
  plotRing: Ring,
  resolution: RoadEdgeResolution,
  buildingHeightM: number,
  gfaM2: number,
  rules: { setback?: SetbackRules; classification?: ClassificationRules } = {},
): SetbackFootprintResult {
  const setbackRules = rules.setback ?? DEFAULT_SETBACK_RULES;
  const classificationRules = rules.classification ?? DEFAULT_CLASSIFICATION_RULES;

  const classification = classificationRules.classifyScale({ heightM: buildingHeightM, gfaM2 });
  const mr33Override = classification !== "normal";

  const { ring: cutbackRing, edgeMeta } = applySplayCutbacks(plotRing, resolution);

  function buildDistances(
    sideRearM: number,
  ): { distances: number[]; results: FootprintEdgeResult[] } {
    const distances: number[] = [];
    const results: FootprintEdgeResult[] = [];
    edgeMeta.forEach((meta, i) => {
      let distanceM: number;
      let basis: FootprintEdgeBasis;
      if (meta.isCornerSplayEdge) {
        distanceM = 0;
        basis = "splay-cutback-cl46";
      } else if (mr33Override) {
        distanceM = MR33_FLAT_SETBACK_M;
        basis = "mr33-flat6";
      } else if (meta.roadFacing) {
        distanceM = setbackRules.getRoadSetbackDistanceM(meta.widthM);
        basis = "road-cl41";
      } else {
        distanceM = sideRearM;
        basis = "side-rear-cl50";
      }
      distances.push(distanceM);
      results.push({
        edgeIndex: i,
        requiredDistanceM: distanceM,
        basis,
        roadFacing: meta.roadFacing,
        widthM: meta.widthM,
        confidence: meta.confidence,
        isCornerSplayEdge: meta.isCornerSplayEdge,
        sourceCornerVertexIndex: meta.sourceCornerVertexIndex,
      });
    });
    return { distances, results };
  }

  let sideRearSetbackUsedM: number;
  let convergencePasses: 1 | 2;
  let distances: number[];
  let results: FootprintEdgeResult[];

  if (mr33Override) {
    sideRearSetbackUsedM = MR33_FLAT_SETBACK_M;
    convergencePasses = 1;
    ({ distances, results } = buildDistances(MR33_FLAT_SETBACK_M));
  } else {
    const conservative = setbackRules.getSideRearSetbackDistanceM(
      buildingHeightM <= 9 ? CONSERVATIVE_PROBE_HEIGHT_M : buildingHeightM,
    );
    ({ distances, results } = buildDistances(conservative));
    sideRearSetbackUsedM = conservative;
    convergencePasses = 1;

    if (buildingHeightM <= 9) {
      const relaxed = setbackRules.getSideRearSetbackDistanceM(buildingHeightM);
      ({ distances, results } = buildDistances(relaxed));
      sideRearSetbackUsedM = relaxed;
      convergencePasses = 2;
    }
  }

  const footprintRing = offsetPolygonVariableEdges(cutbackRing, distances);
  let footprintEdgeResults: FootprintEdgeResult[] | null = null;
  if (footprintRing) {
    validatePolygonOrThrow(footprintRing);
    footprintEdgeResults = matchEdgesToFootprint(cutbackRing, distances, results, footprintRing);
  }

  return {
    ring: cutbackRing,
    footprintRing,
    edgeResults: footprintEdgeResults ?? [],
    sideRearSetbackUsedM,
    classification,
    convergencePasses,
  };
}
