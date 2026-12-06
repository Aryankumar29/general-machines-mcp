import type { RuleCheck } from "./types";
import { FLOOR_TO_CEILING_MIN_M, VENTILATION_MIN_OPENING_RATIO } from "./zones/por3";

export type RoomUse = "residential" | "office" | "retail";

/**
 * MR39 cl.12-13: natural ventilation openings must total >=10% of the room's floor
 * area, or a mechanical-fan alternative may be used instead. Orchestrator note
 * (2026-12-06): upgraded from the module's original "estimated" to "confirmed" —
 * both numbers are directly sourced from mr55_clauses_from_lawplayer.md, the same
 * primary-source file treated as "confirmed" for every MR55 setback/height citation
 * elsewhere in this engine (cl.41, cl.44, cl.45-46, cl.50); there is no principled
 * reason to treat its MR39 clauses differently just because they share the file.
 */
export function ventilationCheck(input: {
  openingAreaM2: number;
  roomFloorAreaM2: number;
  usesMechanicalVentilation: boolean;
}): RuleCheck {
  if (input.usesMechanicalVentilation) {
    return {
      id: "ventilation",
      clauseRef: "MR39 cl.12",
      status: "PASS",
      confidence: "confirmed",
      actual: "mechanical",
      required: "mechanical or >=10% natural opening",
    };
  }
  const ratio = input.roomFloorAreaM2 > 0 ? input.openingAreaM2 / input.roomFloorAreaM2 : 0;
  return {
    id: "ventilation",
    clauseRef: "MR39 cl.13",
    status: ratio >= VENTILATION_MIN_OPENING_RATIO ? "PASS" : "FAIL",
    confidence: "confirmed",
    actual: ratio,
    required: VENTILATION_MIN_OPENING_RATIO,
  };
}

/** MR55 cl.22: floor-to-ceiling height by use. See ventilationCheck's note on confidence. */
export function floorToCeilingCheck(input: { heightM: number; use: RoomUse }): RuleCheck {
  const required = FLOOR_TO_CEILING_MIN_M[input.use];
  return {
    id: "floor-to-ceiling",
    clauseRef: "MR55 cl.22",
    status: input.heightM >= required ? "PASS" : "FAIL",
    confidence: "confirmed",
    actual: input.heightM,
    required,
  };
}
