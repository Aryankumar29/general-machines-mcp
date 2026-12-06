import { MR33_HIGHRISE_HEIGHT_M, MR33_XL_GFA_M2 } from "./zones/por3";

export type ScaleClassification = "normal" | "highrise" | "extra-large" | "both";

export interface ClassificationInput {
  /** Building height in meters, measured ground level to roof deck per mr33 cl.1. */
  heightM: number;
  /**
   * mr33 cl.1 defines "อาคารขนาดใหญ่พิเศษ" by total floor area across all floors
   * OR any single floor, whichever is larger — pass the larger of the two here.
   */
  gfaOrLargestFloorM2: number;
}

/** scale classification per MR33's own trigger thresholds (cl.1). */
export function classifyScale(input: ClassificationInput): ScaleClassification {
  const isHighrise = input.heightM >= MR33_HIGHRISE_HEIGHT_M;
  const isExtraLarge = input.gfaOrLargestFloorM2 >= MR33_XL_GFA_M2;

  if (isHighrise && isExtraLarge) return "both";
  if (isHighrise) return "highrise";
  if (isExtraLarge) return "extra-large";
  return "normal";
}

/** true when MR33's overrides (flat 6m setback, 10:1 FAR cap, frontage gate) apply. */
export function mr33OverridesApply(classification: ScaleClassification): boolean {
  return classification !== "normal";
}
