import { ringArea, type Ring } from "../../geo/polygonUtils";
import type { Terrace } from "../../envelope/terraceConfig";
import { FLOOR_TO_CEILING_MIN_M } from "../../rules/zones/por3";
import type { BuildingProgram, ConceptDesign, FloorPlan } from "../designTypes";
import { roomUseForBuildingType } from "../designTypes";
import { terraceRingForElevation } from "./shared";

/**
 * "Podium + setback-stepped tower": each floor's plate is whichever terrace band
 * covers that floor's top elevation, followed literally up the stepped height
 * envelope. In practice this means early floors (near grade, where the
 * sky-exposure constraint usually isn't binding yet) share the full setback
 * footprint — the "podium" — and floors get progressively narrower only once a
 * terrace band actually requires it, producing the classic podium-then-stepped-
 * setback massing. Deterministic: same footprint/terraces/program/cap always
 * produce the same floors.
 *
 * Floor-to-floor height is the MR55 cl.22 minimum ceiling height for the
 * program's use (hotel mapped to residential, see roomUseForBuildingType) — a
 * documented simplification: real floor-to-floor height also includes slab
 * thickness, which this model ignores.
 *
 * Stops BEFORE the next floor would push totalGfaM2 past `farCapGfaM2` — by
 * construction, not generate-then-reject — and before a floor's top elevation
 * would rise above what the height envelope (terraces) permits at all.
 */
export function podiumTower(
  footprintRing: Ring,
  terraces: Terrace[],
  program: BuildingProgram,
  farCapGfaM2: number,
): ConceptDesign {
  const floorToFloorM = FLOOR_TO_CEILING_MIN_M[roomUseForBuildingType(program.use)];
  const floors: FloorPlan[] = [];
  let totalGfaM2 = 0;
  let elevation = 0;

  while (true) {
    const elevationTop = elevation + floorToFloorM;
    const ring = terraceRingForElevation(terraces, elevationTop);
    if (!ring) break;
    const areaM2 = Math.abs(ringArea(ring));
    if (areaM2 <= 1e-9) break;
    if (totalGfaM2 + areaM2 > farCapGfaM2 + 1e-9) break;

    floors.push({ index: floors.length, elevationTop, ring, areaM2 });
    totalGfaM2 += areaM2;
    elevation = elevationTop;
  }

  return {
    id: `${program.id}-podium-tower`,
    name: "Podium + Setback-Stepped Tower",
    floors,
    totalGfaM2,
    program,
  };
}
