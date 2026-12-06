import { intersect, polygon as turfPolygon } from "@turf/turf";
import { offsetPolygonVariableEdges } from "../geo/offset";
import {
  ensureCCW,
  ensureClosedRing,
  ensureOpenRing,
  ringArea,
  type Ring,
} from "../geo/polygonUtils";
import { validatePolygonOrThrow } from "../geo/validation";
import type { Confidence } from "./roadEdges";
import { DEFAULT_STEP_HEIGHT_M, terraceCount, type Terrace } from "./terraceConfig";

// NOTE: callers must have already called `readyClipper()` once (see
// engine/geo/offset.ts) before invoking buildHeightEnvelope.

/**
 * Per-edge info needed for the sky-exposure terrace formula, aligned 1:1
 * with `footprintRing`'s edges (i.e. SetbackFootprintResult.edgeResults).
 */
export interface TerraceEdgeInfo {
  edgeIndex: number;
  roadFacing: boolean;
  /** W: own road width for a normal road edge, or the corner's governing
   * (wider) width for a corner/splay edge (MR55 cl.45/46 substitution). */
  widthM: number;
  /** s0: setback distance already applied to this edge in the footprint stage. */
  baseSetbackM: number;
  confidence: Confidence | "info";
}

export interface HeightEnvelopeInput {
  footprintRing: Ring;
  edgeInfos: TerraceEdgeInfo[];
  maxHeightM: number;
  stepHeightM?: number;
}

export interface HeightEnvelopeResult {
  terraces: Terrace[];
  /**
   * null if the full maxHeightM was reached. Otherwise the elevation (meters)
   * at which the sky-exposure constraint consumed the remaining footprint
   * before maxHeightM was reached — 0 means even the first terrace band is
   * infeasible under cl.44 for this footprint/road-width combination.
   */
  cappedAtElevationM: number | null;
}

function ringToTurfPolygon(ring: Ring) {
  return turfPolygon([ensureClosedRing(ensureOpenRing(ring)) as [number, number][]]);
}

/**
 * Monotonicity safety net: terrace k must be fully contained within terrace
 * (k-1) (or the footprint, for k=0). The per-edge formula below is
 * constructed so extraInset_k is non-decreasing in k, which already implies
 * containment mathematically — but clipper2-js's boolean ops are exactly the
 * kind of thing that can locally violate that under float/winding glitches
 * (see engine/geo/offset.ts's own notes on this). Rather than trust the
 * math silently, this clips `inner` to `outer ∩ inner` via an independent
 * geometry library (@turf/turf — a different tool from the offset
 * primitive's clipper2-js, used here only as a cross-check, not as a second
 * offset implementation) and reports how much area, if any, that removed.
 * The returned ring is always safe (under-approximating) by construction.
 */
function clampToContainment(
  outer: Ring,
  inner: Ring,
): { ring: Ring | null; violationAreaM2: number } {
  const innerArea = Math.abs(ringArea(inner));
  const clipped = intersect({
    type: "FeatureCollection",
    features: [ringToTurfPolygon(outer), ringToTurfPolygon(inner)],
  });

  if (!clipped || clipped.geometry.type !== "Polygon") {
    return { ring: null, violationAreaM2: innerArea };
  }

  const clippedRing = ensureOpenRing(clipped.geometry.coordinates[0] as Ring);
  const clippedArea = Math.abs(ringArea(clippedRing));
  const violationAreaM2 = Math.max(0, innerArea - clippedArea);
  if (clippedArea <= Math.max(1e-6, innerArea * 1e-9)) {
    return { ring: null, violationAreaM2: innerArea };
  }
  return { ring: ensureCCW(clippedRing), violationAreaM2 };
}

/**
 * Stepped-terrace height envelope (MR55 cl.44 sky-exposure approximation).
 * HIGHEST-RISK stage: terraces must UNDER-approximate the true sloped plane.
 *
 * --- cl.44 derivation ------------------------------------------------------
 * Clause text: "height at any point <= 2x the horizontal distance to the far
 * edge of the nearest road." For a road-facing property edge fronting a road
 * of width W, the road occupies the strip from the property line (x=0) out
 * to the far edge at x=-W (away from the plot); a building point set back by
 * horizontal distance x from the property line therefore has horizontal
 * distance (x + W) to that far edge. The setback footprint already sits at
 * x = s0 (baseSetbackM) from the property line, so within terrace k's band
 * the closest any occupied point can be to the road is s0 + extraInset_k
 * (extraInset_k being the ADDITIONAL inset this stage adds on top of s0).
 * The binding case — least horizontal distance, so the tightest constraint —
 * is exactly that closest point, at the terrace's own top elevation h_k:
 *
 *   h_k <= 2 * ((s0 + extraInset_k) + W)
 *   extraInset_k >= h_k / 2 - W - s0
 *
 * Clamped to >= 0 (never a relaxation of the ground-floor setback):
 *
 *   extraInset_k = max(0, h_k / 2 - W - s0)
 *
 * This is applied once per road-facing edge, independently, each terrace
 * computed directly from `footprintRing` (not chained from the previous
 * terrace) — extraInset_k is non-decreasing in k since h_k is, so each
 * terrace's distances are >= the previous terrace's on every edge, which by
 * construction can only shrink or hold the region, giving monotonicity
 * without needing the per-edge arrays to track a changing vertex count
 * across iterations.
 *
 * Corner-zone edges (the splay edge from footprint.ts's cl.45/46 cutback)
 * substitute the governing (wider) road width and a baseSetbackM of 0 in
 * place of an individually-measured width/setback — a documented
 * simplification (confidence "info" on those edges), and conservative: a
 * smaller effective s0 only increases the required extraInset_k, never
 * decreases it, so it biases toward the safe (under-approximating) side.
 * Non-road edges get extraInset_k = 0 always — cl.44 has no "nearest road"
 * relationship for them in this per-edge model (they stay governed by
 * cl.50's footprint setback only); this is the plan's own stated scope
 * ("extra per-edge inset ... for a road-facing edge"), not an addition.
 *
 * CORRECTION vs. the brief's suggested formula: an earlier draft of this
 * formula was `max(0, (h_k - h_0)/2 - baseSetbackAlreadyApplied)`, i.e.
 * without a `- W` term. That is wrong whenever W > 0 (every real road) —
 * it drops the clause's "to the FAR EDGE of the road" and measures only to
 * the property line, which makes the terrace narrower than the clause
 * actually requires (over-constraining, not the dangerous direction here,
 * but still a real correctness bug: e.g. next to a 30m road it would start
 * requiring extra inset ~15m earlier in elevation than cl.44 actually
 * demands). The formula implemented above restores the `- W` term.
 */
export function buildHeightEnvelope(input: HeightEnvelopeInput): HeightEnvelopeResult {
  const { footprintRing, edgeInfos, maxHeightM } = input;
  const stepHeightM = input.stepHeightM ?? DEFAULT_STEP_HEIGHT_M;

  const n = terraceCount(maxHeightM, stepHeightM);
  const terraces: Terrace[] = [];
  const baseRing = ensureCCW(footprintRing);
  let previousRing: Ring = baseRing;
  let cappedAtElevationM: number | null = null;

  for (let k = 0; k < n; k++) {
    const elevationTop = Math.min((k + 1) * stepHeightM, maxHeightM);

    const edgeDistances = edgeInfos.map((info) =>
      info.roadFacing ? Math.max(0, elevationTop / 2 - info.widthM - info.baseSetbackM) : 0,
    );

    // offsetPolygonVariableEdges requires the result to actually shrink the
    // ring (it returns null otherwise, by design — see its own "a true
    // inward offset must shrink the area" guard). At low elevations every
    // edge's extraInset_k is often exactly 0 (the sky-exposure constraint
    // isn't binding yet), which is a legitimate "no narrowing at this level"
    // outcome, not a failure — so skip the offset call entirely and reuse
    // the base ring unchanged rather than treating it as infeasible.
    const noNarrowingNeeded = edgeDistances.every((d) => d <= 1e-9);
    const rawTerraceRing = noNarrowingNeeded
      ? baseRing
      : offsetPolygonVariableEdges(baseRing, edgeDistances);
    if (!rawTerraceRing) {
      cappedAtElevationM = k === 0 ? 0 : Math.min(k * stepHeightM, maxHeightM);
      break;
    }

    // Guard against a verified failure mode in offsetPolygonVariableEdges's
    // underlying per-vertex construction: once a requested inset exceeds
    // roughly half of the ring's narrower dimension, it can "flip" past the
    // true collapse point and return a bogus, non-null, LARGER-than-the-
    // previous-terrace ring instead of null (numerically confirmed: a 4x4
    // square correctly collapses to null at a uniform 2m inset, but at 3m
    // it comes back with its full original 4m^2 area, before returning null
    // again at 5m+). Containment-checking alone cannot be trusted to catch
    // this, since the bogus ring can still happen to sit inside the
    // previous terrace by coincidence of position. An area INCREASE
    // relative to the previous (correctly shrinking) terrace is conclusive
    // evidence of this failure mode regardless of position, so it is
    // treated the same as a null result — under-approximating rather than
    // trusting a geometrically invalid shape, per this module's own "never
    // over-approximate" mandate.
    const rawArea = Math.abs(ringArea(rawTerraceRing));
    const previousArea = Math.abs(ringArea(previousRing));
    if (rawArea > previousArea + Math.max(1e-6, previousArea * 1e-9)) {
      cappedAtElevationM = k === 0 ? 0 : Math.min(k * stepHeightM, maxHeightM);
      break;
    }

    validatePolygonOrThrow(rawTerraceRing);

    const { ring: containedRing } = clampToContainment(previousRing, rawTerraceRing);
    if (!containedRing) {
      cappedAtElevationM = k === 0 ? 0 : Math.min(k * stepHeightM, maxHeightM);
      break;
    }
    validatePolygonOrThrow(containedRing);

    terraces.push({ level: k, elevationTop, ring: containedRing });
    previousRing = containedRing;
  }

  return { terraces, cappedAtElevationM };
}
