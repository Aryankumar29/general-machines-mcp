import type { RuleCheck } from "./types";
import {
  GATE_COMMERCIAL_TIER1_GFA_M2,
  GATE_COMMERCIAL_TIER1_ROAD_M,
  GATE_COMMERCIAL_TIER2_GFA_M2,
  GATE_COMMERCIAL_TIER2_ROAD_M,
  GATE_CONDO_TIER1_GFA_M2,
  GATE_CONDO_TIER1_ROAD_M,
  GATE_CONDO_TIER2_GFA_M2,
  GATE_CONDO_TIER2_ROAD_M,
  GATE_HOTEL_ROAD_M,
  GATE_HOTEL_ROOMS_THRESHOLD,
  GATE_OFFICE_TIER1_GFA_M2,
  GATE_OFFICE_TIER1_ROAD_M,
  GATE_OFFICE_TIER2_GFA_M2,
  GATE_OFFICE_TIER2_ROAD_M,
  GATE_TRANSIT_PROXIMITY_M,
} from "./zones/por3";

function nearTransit(transitDistanceM: number | null): boolean {
  return transitDistanceM !== null && transitDistanceM <= GATE_TRANSIT_PROXIMITY_M;
}

function mkGateCheck(
  id: string,
  clauseRef: string,
  triggered: boolean,
  roadWidthM: number,
  requiredRoadM: number,
  isNearTransit: boolean,
): RuleCheck {
  if (!triggered) {
    return { id, clauseRef, status: "N/A", confidence: "confirmed", actual: roadWidthM, required: null };
  }
  const pass = roadWidthM >= requiredRoadM || isNearTransit;
  return {
    id,
    clauseRef,
    status: pass ? "PASS" : "FAIL",
    confidence: "confirmed",
    actual: roadWidthM,
    required: requiredRoadM,
  };
}

export interface SizeRoadGateInput {
  roadWidthM: number;
  transitDistanceM: number | null;
}

/** plan cl.20(9): condo (อาคารอยู่อาศัยรวม) size/road gate, two tiers. */
export function condoGate(input: SizeRoadGateInput & { gfaM2: number }): RuleCheck {
  const transit = nearTransit(input.transitDistanceM);
  if (input.gfaM2 > GATE_CONDO_TIER2_GFA_M2) {
    return mkGateCheck(
      "gate-condo-tier2",
      "Comprehensive Plan 2556 cl.20(9)(ข)",
      true,
      input.roadWidthM,
      GATE_CONDO_TIER2_ROAD_M,
      transit,
    );
  }
  if (input.gfaM2 > GATE_CONDO_TIER1_GFA_M2) {
    return mkGateCheck(
      "gate-condo-tier1",
      "Comprehensive Plan 2556 cl.20(9)(ก)",
      true,
      input.roadWidthM,
      GATE_CONDO_TIER1_ROAD_M,
      transit,
    );
  }
  return mkGateCheck("gate-condo", "Comprehensive Plan 2556 cl.20(9)", false, input.roadWidthM, 0, transit);
}

/** plan cl.20(10): commercial (พาณิชยกรรม) size/road gate, two tiers. */
export function commercialGate(input: SizeRoadGateInput & { gfaM2: number }): RuleCheck {
  const transit = nearTransit(input.transitDistanceM);
  if (input.gfaM2 > GATE_COMMERCIAL_TIER2_GFA_M2) {
    return mkGateCheck(
      "gate-commercial-tier2",
      "Comprehensive Plan 2556 cl.20(10)(ข)",
      true,
      input.roadWidthM,
      GATE_COMMERCIAL_TIER2_ROAD_M,
      transit,
    );
  }
  if (input.gfaM2 > GATE_COMMERCIAL_TIER1_GFA_M2) {
    return mkGateCheck(
      "gate-commercial-tier1",
      "Comprehensive Plan 2556 cl.20(10)(ก)",
      true,
      input.roadWidthM,
      GATE_COMMERCIAL_TIER1_ROAD_M,
      transit,
    );
  }
  return mkGateCheck("gate-commercial", "Comprehensive Plan 2556 cl.20(10)", false, input.roadWidthM, 0, transit);
}

/** plan cl.20(11): office (สำนักงาน) size/road gate, two tiers. */
export function officeGate(input: SizeRoadGateInput & { gfaM2: number }): RuleCheck {
  const transit = nearTransit(input.transitDistanceM);
  if (input.gfaM2 > GATE_OFFICE_TIER2_GFA_M2) {
    return mkGateCheck(
      "gate-office-tier2",
      "Comprehensive Plan 2556 cl.20(11)(ข)",
      true,
      input.roadWidthM,
      GATE_OFFICE_TIER2_ROAD_M,
      transit,
    );
  }
  if (input.gfaM2 > GATE_OFFICE_TIER1_GFA_M2) {
    return mkGateCheck(
      "gate-office-tier1",
      "Comprehensive Plan 2556 cl.20(11)(ก)",
      true,
      input.roadWidthM,
      GATE_OFFICE_TIER1_ROAD_M,
      transit,
    );
  }
  return mkGateCheck("gate-office", "Comprehensive Plan 2556 cl.20(11)", false, input.roadWidthM, 0, transit);
}

/** plan cl.20(8): hotel >80 rooms gate, single tier. */
export function hotelGate(input: SizeRoadGateInput & { roomCount: number }): RuleCheck {
  const transit = nearTransit(input.transitDistanceM);
  const triggered = input.roomCount > GATE_HOTEL_ROOMS_THRESHOLD;
  return mkGateCheck(
    "gate-hotel",
    "Comprehensive Plan 2556 cl.20(8)",
    triggered,
    input.roadWidthM,
    GATE_HOTEL_ROAD_M,
    transit,
  );
}
