import { ringArea, type Ring } from "../../geo/polygonUtils";
import type { Terrace } from "../../envelope/terraceConfig";
import { FLOOR_TO_CEILING_MIN_M } from "../../rules/zones/por3";
import type { BuildingProgram, ConceptDesign, FloorPlan } from "../designTypes";
import { roomUseForBuildingType } from "../designTypes";

/**
 * "Uniform setback slab": a deliberately less space-efficient alternative to
 * podiumTower, applying ONE single setback for the entire height instead of
 * following the terrace steps.
 *
 * Design-interpretation decision (the plan leaves this underspecified): the one
 * ring used for every floor is the MOST RESTRICTIVE ring anywhere in the full
 * height envelope — the last (narrowest) terrace if any terraces exist, else the
 * ground-level setback footprint itself. Terraces are monotonically
 * non-increasing in size with height (buildHeightEnvelope's own containment
 * invariant), so the last terrace is always the narrowest one reachable at all
 * within maxHeightM. Picking it up front, rather than "whichever terrace this
 * particular stack happens to reach before its own GFA cap stops it", avoids a
 * circular definition (the final floor count depends on floor area, which would
 * depend on which terraces get "reached", which depends on floor count) and is
 * strictly safe: no floor plate in this design can ever exceed what the envelope
 * allows at any elevation it actually occupies.
 *
 * The real-world consequence is the intended one: a uniform slab has a smaller
 * floor plate than podiumTower's lower floors, so reaching the same GFA cap
 * needs MORE floors (greater height) — straight-up and taller, not wider and
 * stepped. That is what makes it a genuinely different massing strategy rather
 * than the same shape under a different label.
 *
 * Stops adding floors before the next one would push totalGfaM2 past
 * `farCapGfaM2`, and before a floor's top elevation would rise above the
 * envelope's own known extent (the last terrace's elevationTop).
 */
export function uniformSlab(
  footprintRing: Ring,
  terraces: Terrace[],
  program: BuildingProgram,
  farCapGfaM2: number,
): ConceptDesign {
  const floorToFloorM = FLOOR_TO_CEILING_MIN_M[roomUseForBuildingType(program.use)];
  const uniformRing = terraces.length > 0 ? terraces[terraces.length - 1].ring : footprintRing;
  const uniformAreaM2 = Math.abs(ringArea(uniformRing));
  const maxElevationM = terraces.length > 0 ? terraces[terraces.length - 1].elevationTop : 0;

  const floors: FloorPlan[] = [];
  let totalGfaM2 = 0;
  let elevation = 0;

  if (uniformAreaM2 > 1e-9) {
    while (true) {
      const elevationTop = elevation + floorToFloorM;
      if (elevationTop > maxElevationM + 1e-6) break;
      if (totalGfaM2 + uniformAreaM2 > farCapGfaM2 + 1e-9) break;

      floors.push({ index: floors.length, elevationTop, ring: uniformRing, areaM2: uniformAreaM2 });
      totalGfaM2 += uniformAreaM2;
      elevation = elevationTop;
    }
  }

  return {
    id: `${program.id}-uniform-slab`,
    name: "Uniform Setback Slab",
    floors,
    totalGfaM2,
    program,
  };
}
