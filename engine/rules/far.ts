import type { ScaleClassification } from "./classification";
import { EPS, type RuleCheck } from "./types";
import {
  FAR_BASE,
  FAR_BONUS_CAP_TOTAL,
  FAR_BONUS_GREEN_BUILDING_TIERS,
  FAR_BONUS_LOW_INCOME_AREA_MULTIPLIER,
  FAR_BONUS_LOW_INCOME_CAP,
  FAR_BONUS_PUBLIC_OPEN_SPACE_AREA_MULTIPLIER,
  FAR_BONUS_PUBLIC_OPEN_SPACE_CAP,
  FAR_BONUS_TRANSIT_PARKING_CAP,
  FAR_BONUS_TRANSIT_PARKING_M2_PER_SPACE,
  FAR_BONUS_WATER_RETENTION_BASE_PCT,
  FAR_BONUS_WATER_RETENTION_CAP,
  FAR_BONUS_WATER_RETENTION_LAND_M2_PER_M3,
  MR33_FAR_HARD_CAP,
} from "./zones/por3";

/** plan cl.52: low-income/existing-resident housing bonus, as a FAR fraction (e.g. 0.20 = +20%). */
export function lowIncomeHousingBonus(input: { designatedAreaM2: number; landAreaM2: number }): number {
  if (input.landAreaM2 <= 0 || input.designatedAreaM2 <= 0) return 0;
  const maxIncreaseAreaM2 = FAR_BONUS_LOW_INCOME_AREA_MULTIPLIER * input.designatedAreaM2;
  const impliedPct = maxIncreaseAreaM2 / input.landAreaM2;
  return Math.min(impliedPct, FAR_BONUS_LOW_INCOME_CAP);
}

/**
 * plan cl.53: public open space/park bonus. Scoped by the clause to land uses in the
 * "public building" (อาคารสาธารณะ) category — not every building type; callers should
 * only invoke this when that use-type condition holds (see zones/por3.ts note).
 */
export function publicOpenSpaceBonus(input: { providedOpenSpaceM2: number; landAreaM2: number }): number {
  if (input.landAreaM2 <= 0 || input.providedOpenSpaceM2 <= 0) return 0;
  const maxIncreaseAreaM2 = FAR_BONUS_PUBLIC_OPEN_SPACE_AREA_MULTIPLIER * input.providedOpenSpaceM2;
  return Math.min(maxIncreaseAreaM2 / input.landAreaM2, FAR_BONUS_PUBLIC_OPEN_SPACE_CAP);
}

/** plan cl.54: transit-area parking bonus, only within 500m of one of the 8 named stations. */
export function transitParkingBonus(input: {
  additionalSpaces: number;
  landAreaM2: number;
  withinTransitArea: boolean;
}): number {
  if (!input.withinTransitArea || input.landAreaM2 <= 0 || input.additionalSpaces <= 0) return 0;
  const maxIncreaseAreaM2 = FAR_BONUS_TRANSIT_PARKING_M2_PER_SPACE * input.additionalSpaces;
  return Math.min(maxIncreaseAreaM2 / input.landAreaM2, FAR_BONUS_TRANSIT_PARKING_CAP);
}

/** plan cl.55: water retention bonus, scaling proportionally above the 1m^3/50m^2 baseline. */
export function waterRetentionBonus(input: { retentionM3: number; landAreaM2: number }): number {
  if (input.landAreaM2 <= 0 || input.retentionM3 <= 0) return 0;
  const baselineM3 = input.landAreaM2 / FAR_BONUS_WATER_RETENTION_LAND_M2_PER_M3;
  if (input.retentionM3 < baselineM3) return 0;
  const scale = input.retentionM3 / baselineM3;
  return Math.min(FAR_BONUS_WATER_RETENTION_BASE_PCT * scale, FAR_BONUS_WATER_RETENTION_CAP);
}

export type GreenBuildingTier = 1 | 2 | 3 | 4 | null;

/** plan cl.56: green building certification, 4 flat tiers. */
export function greenBuildingBonus(tier: GreenBuildingTier): number {
  if (tier === null) return 0;
  return FAR_BONUS_GREEN_BUILDING_TIERS[tier];
}

/** plan cl.57: all pathway bonuses combined, clamped to +20% total (NOT a naive sum past that). */
export function totalFarBonus(bonuses: number[]): number {
  const sum = bonuses.reduce((a, b) => a + b, 0);
  return Math.min(sum, FAR_BONUS_CAP_TOTAL);
}

/** plan cl.20(1) base x (1+bonus), clamped to mr33's 10:1 hard cap for highrise/XL/both. */
export function finalFar(input: { totalBonus: number; classification: ScaleClassification }): number {
  const raw = FAR_BASE * (1 + input.totalBonus);
  const hardCapApplies =
    input.classification === "highrise" || input.classification === "extra-large" || input.classification === "both";
  return hardCapApplies ? Math.min(raw, MR33_FAR_HARD_CAP) : raw;
}

export function evaluateFar(input: { actualGfaM2: number; landAreaM2: number; farFinal: number }): RuleCheck {
  const actualFar = input.landAreaM2 > 0 ? input.actualGfaM2 / input.landAreaM2 : 0;
  return {
    id: "far",
    clauseRef: "Comprehensive Plan 2556 cl.20(1), cl.51-57",
    status: actualFar <= input.farFinal + EPS ? "PASS" : "FAIL",
    confidence: "confirmed",
    actual: actualFar,
    required: input.farFinal,
  };
}
