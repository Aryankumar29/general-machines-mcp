import type { ScaleClassification } from "../envelope/footprint";

/** Context shared by every check in one evaluateChecklist call — everything a
 * RuleCheck needs that isn't already on the ConceptDesign/BuildingProgram. */
export interface ChecklistContext {
  landAreaM2: number;
  classification: ScaleClassification;
}
