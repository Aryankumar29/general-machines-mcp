import type { RuleConfidence } from "../rules/types";

/**
 * Confidence propagation: a SEPARATE axis from PASS/FAIL/INFO/N/A status. When a
 * RuleCheck is assembled from inputs of mixed confidence (e.g. an
 * Overpass-estimated road width combined with a confirmed building height), the
 * resulting check can never be more confident than its least-confident input —
 * confirmed AND estimated => estimated. Call this with every confidence value
 * that fed the check being assembled; it is estimated if ANY of them is.
 */
export function combineConfidence(...confidences: RuleConfidence[]): RuleConfidence {
  return confidences.some((c) => c === "estimated") ? "estimated" : "confirmed";
}
