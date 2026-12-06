import type { ConceptDesign } from "../designs/designTypes";
import { roomUseForBuildingType, type BuildingProgram } from "../designs/designTypes";
import {
  evaluateFar,
  finalFar,
  greenBuildingBonus,
  lowIncomeHousingBonus,
  totalFarBonus,
  transitParkingBonus,
  waterRetentionBonus,
} from "../rules/far";
import { condoGate, commercialGate, hotelGate, officeGate } from "../rules/gates";
import { evaluateOrdinanceLevelOpenSpace, evaluatePlanLevelOpenSpace } from "../rules/openSpace";
import {
  condoParkingRequired,
  evaluateParking,
  hotelParkingRequired,
  officeParkingRequired,
  retailParkingRequired,
} from "../rules/parking";
import { floorToCeilingCheck, ventilationCheck } from "../rules/roomLevel";
import type { RuleCheck } from "../rules/types";
import { combineConfidence } from "./confidence";
import type { ChecklistContext } from "./types";

// Bumped whenever this module's own evaluation logic changes in a way that
// would make a previously-cached result stale even though neither the design
// nor the program changed (e.g. a rule-wiring fix). Not a regulatory number —
// those all live in engine/rules/zones/por3.ts.
const ZONE_RULES_VERSION = "por3-v1";

const cache = new Map<string, RuleCheck[]>();

/**
 * plan cl.51-57: combines every FAR bonus pathway the program opted into
 * (never cl.53's public-open-space pathway — see designTypes.ts's
 * FarBonusInputs comment) via the same totalFarBonus/finalFar functions
 * engine/rules/far.ts already tests in isolation, then applies MR33's hard
 * FAR cap for highrise/XL/both via `classification`. Exported so
 * engine/pipeline/runPipeline.ts can compute the same farFinal BEFORE any
 * ConceptDesign exists (it needs farCapGfaM2 to bound the generators).
 */
export function computeFarFinal(program: BuildingProgram, context: ChecklistContext): number {
  const b = program.farBonuses;
  const bonuses: number[] = [];
  if (b.lowIncome) {
    bonuses.push(
      lowIncomeHousingBonus({ designatedAreaM2: b.lowIncome.designatedAreaM2, landAreaM2: context.landAreaM2 }),
    );
  }
  if (b.transitParking) {
    bonuses.push(
      transitParkingBonus({
        additionalSpaces: b.transitParking.additionalSpaces,
        landAreaM2: context.landAreaM2,
        withinTransitArea: b.transitParking.withinTransitArea,
      }),
    );
  }
  if (b.waterRetention) {
    bonuses.push(waterRetentionBonus({ retentionM3: b.waterRetention.retentionM3, landAreaM2: context.landAreaM2 }));
  }
  if (b.greenBuildingTier !== undefined) {
    bonuses.push(greenBuildingBonus(b.greenBuildingTier));
  }
  const totalBonus = totalFarBonus(bonuses);
  return finalFar({ totalBonus, classification: context.classification });
}

function gateCheckFor(design: ConceptDesign): RuleCheck {
  const program = design.program;
  const gateInput = { roadWidthM: program.roadWidthM, transitDistanceM: program.transitDistanceM };
  switch (program.use) {
    case "condo":
      return condoGate({ ...gateInput, gfaM2: design.totalGfaM2 });
    case "office":
      return officeGate({ ...gateInput, gfaM2: design.totalGfaM2 });
    case "retail":
      return commercialGate({ ...gateInput, gfaM2: design.totalGfaM2 });
    case "hotel":
      return hotelGate({ ...gateInput, roomCount: program.rooms ?? 0 });
    default: {
      const exhaustive: never = program.use;
      throw new Error(`gateCheckFor: unhandled building use ${exhaustive}`);
    }
  }
}

function parkingCheckFor(design: ConceptDesign): RuleCheck {
  const program = design.program;
  let requiredSpaces: number;
  switch (program.use) {
    case "condo":
      requiredSpaces = condoParkingRequired(program.units ?? 0);
      break;
    case "office":
      requiredSpaces = officeParkingRequired(design.totalGfaM2);
      break;
    case "retail":
      requiredSpaces = retailParkingRequired(design.totalGfaM2);
      break;
    case "hotel":
      requiredSpaces = hotelParkingRequired(program.rooms ?? 0);
      break;
    default: {
      const exhaustive: never = program.use;
      throw new Error(`parkingCheckFor: unhandled building use ${exhaustive}`);
    }
  }
  return evaluateParking({ requiredSpaces, providedSpaces: program.providedParkingSpaces });
}

function hashKey(design: ConceptDesign, context: ChecklistContext): string {
  // JSON.stringify-based hash — a deliberate simplification, not a
  // cryptographic hash. Fine here: the only property this cache key needs is
  // exact-equality detection for in-memory memoization, never collision
  // resistance against adversarial input.
  return JSON.stringify({
    program: design.program,
    totalGfaM2: design.totalGfaM2,
    floorAreas: design.floors.map((f) => f.areaM2),
    context,
  });
}

function evaluateChecklistUncached(design: ConceptDesign, context: ChecklistContext): RuleCheck[] {
  const program = design.program;
  const checks: RuleCheck[] = [];

  const farFinal = computeFarFinal(program, context);
  checks.push(evaluateFar({ actualGfaM2: design.totalGfaM2, landAreaM2: context.landAreaM2, farFinal }));

  checks.push(
    ...evaluatePlanLevelOpenSpace({
      openSpaceM2: program.openSpaceM2,
      permeableOpenSpaceM2: program.permeableOpenSpaceM2,
      totalFloorAreaM2: design.totalGfaM2,
    }),
  );

  const largestFloorAreaM2 = design.floors.reduce((max, f) => Math.max(max, f.areaM2), 0);
  checks.push(
    evaluateOrdinanceLevelOpenSpace({
      openSpaceM2: program.openSpaceM2,
      largestFloorAreaM2,
      usesResidential: program.usesResidential,
    }),
  );

  // The size/road gate is the one check in this orchestrator that depends on
  // program.roadWidthM — its own module always returns confidence:"confirmed"
  // (gates.ts has no notion of an estimated road width), so this is where that
  // combination actually has to happen, not inside gates.ts itself.
  const gateCheck = gateCheckFor(design);
  checks.push({ ...gateCheck, confidence: combineConfidence(gateCheck.confidence, program.roadWidthConfidence) });

  checks.push(parkingCheckFor(design));

  if (design.floors.length > 0) {
    const roomUse = roomUseForBuildingType(program.use);
    checks.push(
      ventilationCheck({
        openingAreaM2: program.roomLevel.typicalOpeningAreaM2,
        roomFloorAreaM2: program.roomLevel.typicalRoomFloorAreaM2,
        usesMechanicalVentilation: program.roomLevel.usesMechanicalVentilation,
      }),
    );
    // Every floor shares the same floor-to-floor height by construction (both
    // generators use the use-type's MR55 cl.22 minimum for every floor), so
    // the first floor's elevationTop is that height directly.
    checks.push(floorToCeilingCheck({ heightM: design.floors[0].elevationTop, use: roomUse }));
  }

  return checks;
}

/**
 * Orchestrates every relevant rule-module check for one ConceptDesign: FAR, both
 * independent open-space checks, the building-type's size/road gate, parking,
 * and (if the design has any floors) the room-level checks. Memoized by
 * (design.id, a hash of the program + design-affecting inputs, ZONE_RULES_VERSION)
 * — a building-type switch changes `design.program` and therefore the hash, so a
 * stale entry for the old program is simply never looked up again rather than
 * explicitly evicted, per the plan's own stated simplification.
 */
export function evaluateChecklist(design: ConceptDesign, context: ChecklistContext): RuleCheck[] {
  const key = `${design.id}::${hashKey(design, context)}::${ZONE_RULES_VERSION}`;
  const cached = cache.get(key);
  if (cached) return cached;
  const result = evaluateChecklistUncached(design, context);
  cache.set(key, result);
  return result;
}
