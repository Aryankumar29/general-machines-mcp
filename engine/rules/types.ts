export type RuleStatus = "PASS" | "FAIL" | "INFO" | "N/A";
export type RuleConfidence = "confirmed" | "estimated";

export interface RuleCheck {
  id: string;
  clauseRef: string;
  status: RuleStatus;
  confidence: RuleConfidence;
  actual: number | string | null;
  required: number | string | null;
}

/** Floating-point slack for ratio/percentage comparisons derived from division. */
export const EPS = 1e-9;
