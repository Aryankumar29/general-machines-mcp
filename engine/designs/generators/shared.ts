import type { Ring } from "../../geo/polygonUtils";
import type { Terrace } from "../../envelope/terraceConfig";

/**
 * Finds the terrace band whose elevation range covers `elevationM` and returns
 * its ring. `elevationM` should be a floor's TOP elevation (not its bottom):
 * terraces are monotonically non-increasing in size as elevation increases
 * (buildHeightEnvelope's own containment invariant — terrace k+1 is always
 * contained in terrace k), so the ring that applies at a floor's top elevation
 * is also safely contained within the envelope at every lower elevation within
 * that same floor. Using the top elevation, not the bottom, is what keeps a
 * floor plate from ever poking outside the legal envelope partway up its own
 * height — the under-approximating direction this whole engine is built around.
 *
 * Returns null if `elevationM` exceeds every terrace's band (the floor's top
 * would rise above what the height envelope permits at all, including when no
 * terrace exists at all because even the first band was infeasible).
 */
export function terraceRingForElevation(terraces: Terrace[], elevationM: number, eps = 1e-6): Ring | null {
  for (const terrace of terraces) {
    if (elevationM <= terrace.elevationTop + eps) return terrace.ring;
  }
  return null;
}
