import { EPS, type RuleCheck } from "./types";
import {
  OPEN_SPACE_ORDINANCE_COMMERCIAL_RATIO,
  OPEN_SPACE_ORDINANCE_RESIDENTIAL_RATIO,
  OPEN_SPACE_PLAN_MIN_RATIO,
  OPEN_SPACE_PLAN_PERMEABLE_MIN_RATIO,
} from "./zones/por3";

/**
 * plan cl.20(2): open space vs TOTAL FLOOR AREA (denominator = GFA across all floors),
 * plus a permeability sub-requirement on that open space. Independent of
 * evaluateOrdinanceLevelOpenSpace — never merge the two, they use different
 * denominators (total floor area vs largest single floor) and different thresholds.
 */
export function evaluatePlanLevelOpenSpace(input: {
  openSpaceM2: number;
  permeableOpenSpaceM2: number;
  totalFloorAreaM2: number;
}): RuleCheck[] {
  const ratio = input.totalFloorAreaM2 > 0 ? input.openSpaceM2 / input.totalFloorAreaM2 : 0;
  const permeableRatio = input.openSpaceM2 > 0 ? input.permeableOpenSpaceM2 / input.openSpaceM2 : 0;

  return [
    {
      id: "open-space-plan-ratio",
      clauseRef: "Comprehensive Plan 2556 cl.20(2)",
      status: ratio >= OPEN_SPACE_PLAN_MIN_RATIO - EPS ? "PASS" : "FAIL",
      confidence: "confirmed",
      actual: ratio,
      required: OPEN_SPACE_PLAN_MIN_RATIO,
    },
    {
      id: "open-space-plan-permeable",
      clauseRef: "Comprehensive Plan 2556 cl.20(2)",
      status: permeableRatio >= OPEN_SPACE_PLAN_PERMEABLE_MIN_RATIO - EPS ? "PASS" : "FAIL",
      confidence: "confirmed",
      actual: permeableRatio,
      required: OPEN_SPACE_PLAN_PERMEABLE_MIN_RATIO,
    },
  ];
}

/**
 * mr55 cl.33: open space vs the LARGEST SINGLE FLOOR's area (never the plot, never total
 * floor area) — 10% for commercial/other non-residential use, 30% if residential (a
 * residential use mixed into the same building reverts to the 30% rule). Independent of
 * evaluatePlanLevelOpenSpace.
 */
export function evaluateOrdinanceLevelOpenSpace(input: {
  openSpaceM2: number;
  largestFloorAreaM2: number;
  usesResidential: boolean;
}): RuleCheck {
  const requiredRatio = input.usesResidential
    ? OPEN_SPACE_ORDINANCE_RESIDENTIAL_RATIO
    : OPEN_SPACE_ORDINANCE_COMMERCIAL_RATIO;
  const ratio = input.largestFloorAreaM2 > 0 ? input.openSpaceM2 / input.largestFloorAreaM2 : 0;

  return {
    id: "open-space-ordinance",
    clauseRef: "MR55 (B.E. 2543) cl.33",
    status: ratio >= requiredRatio - EPS ? "PASS" : "FAIL",
    confidence: "confirmed",
    actual: ratio,
    required: requiredRatio,
  };
}
