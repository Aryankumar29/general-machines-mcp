import {
  SETBACK_TIER1_DIST_M,
  SETBACK_TIER1_ROAD_MAX_M,
  SETBACK_TIER2_DIST_M,
  SETBACK_TIER2_ROAD_MAX_M,
  SETBACK_TIER3_FRACTION,
  SETBACK_TIER3_ROAD_MAX_M,
  SETBACK_TIER4_DIST_M,
  WALL_OPENING_SETBACK_HIGH_DIST_M,
  WALL_OPENING_SETBACK_HIGH_HEIGHT_MAX_M,
  WALL_OPENING_SETBACK_LOW_DIST_M,
  WALL_OPENING_SETBACK_LOW_HEIGHT_MAX_M,
} from "./zones/por3";

export type SetbackMeasuredFrom = "centerline" | "boundary";

export interface FrontSetbackResult {
  requiredDistanceM: number;
  measuredFrom: SetbackMeasuredFrom;
  clauseRef: string;
}

/**
 * mr55 cl.41: required front setback distance for a road-facing edge, given that
 * road's width. This does NOT call offsetPolygonVariableEdges — it only supplies
 * the per-edge distance the envelope module will use.
 */
export function frontSetbackDistance(roadWidthM: number): FrontSetbackResult {
  if (roadWidthM < SETBACK_TIER1_ROAD_MAX_M) {
    return { requiredDistanceM: SETBACK_TIER1_DIST_M, measuredFrom: "centerline", clauseRef: "MR55 cl.41(1)" };
  }
  if (roadWidthM < SETBACK_TIER2_ROAD_MAX_M) {
    return { requiredDistanceM: SETBACK_TIER2_DIST_M, measuredFrom: "centerline", clauseRef: "MR55 cl.41(2)" };
  }
  if (roadWidthM <= SETBACK_TIER3_ROAD_MAX_M) {
    return {
      requiredDistanceM: roadWidthM * SETBACK_TIER3_FRACTION,
      measuredFrom: "boundary",
      clauseRef: "MR55 cl.41(3)",
    };
  }
  return { requiredDistanceM: SETBACK_TIER4_DIST_M, measuredFrom: "boundary", clauseRef: "MR55 cl.41(4)" };
}

export type SideRearSetbackResult =
  | { applicable: true; requiredDistanceM: number; clauseRef: string }
  | { applicable: false; clauseRef: string; reason: string };

/**
 * mr55 cl.50: required side/rear wall-opening setback from the boundary, given
 * building height. Returns applicable: false above 23m — cl.50 has no tier there;
 * MR33 cl.4's flat 6m setback governs instead (see classification.ts /
 * MR33_FLAT_SETBACK_M in zones/por3.ts). Callers must not silently apply this
 * function's result above 23m.
 */
export function sideRearWallOpeningSetback(buildingHeightM: number): SideRearSetbackResult {
  if (buildingHeightM <= WALL_OPENING_SETBACK_LOW_HEIGHT_MAX_M) {
    return { applicable: true, requiredDistanceM: WALL_OPENING_SETBACK_LOW_DIST_M, clauseRef: "MR55 cl.50(1)" };
  }
  if (buildingHeightM < WALL_OPENING_SETBACK_HIGH_HEIGHT_MAX_M) {
    return { applicable: true, requiredDistanceM: WALL_OPENING_SETBACK_HIGH_DIST_M, clauseRef: "MR55 cl.50(2)" };
  }
  return {
    applicable: false,
    clauseRef: "MR55 cl.50",
    reason:
      "cl.50 has no tier at/above 23m tall; MR33 cl.4's flat 6m setback from all boundaries applies " +
      "instead once classification.ts reports highrise/extra-large/both — not this function's job.",
  };
}
