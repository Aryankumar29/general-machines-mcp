import type { ConceptDesign, BuildingProgram } from "../designs/designTypes";
import type { ScaleClassification, SetbackFootprintResult } from "../envelope/footprint";
import type { HeightEnvelopeResult } from "../envelope/heightEnvelope";
import type { ResolveRoadEdgesOptions, RoadEdgeInput } from "../envelope/roadEdges";
import type { Ring } from "../geo/polygonUtils";
import type { RuleCheck } from "../rules/types";

export interface PipelineInputs {
  /**
   * Already projected to meters (e.g. UTM47N via engine/geo/projection.ts) —
   * projection happens upstream of this pure engine pipeline, in the map/UI
   * layer. The plan's own pipeline stage order starts at "Validate", not
   * "Project", so this module never touches lng/lat.
   */
  plotRing: Ring;
  /** One per plotRing edge, in the same CCW order resolveRoadEdges expects. */
  roadEdgeInputs: RoadEdgeInput[];
  roadEdgeOptions?: ResolveRoadEdgesOptions;
  /** Target building height (m). Bounds both the setback footprint's
   * height-dependent side/rear tier (cl.50) and buildHeightEnvelope's maxHeightM. */
  buildingHeightM: number;
  /**
   * Applicant-declared total GFA (m^2) — feeds classification (MR33
   * highrise/XL) and resolveSetbackFootprint's own gfaM2 parameter. A
   * generated design's ACTUAL gfa is checked for real FAR legality afterward
   * by the checklist (evaluateFar), independently of this declared value.
   */
  declaredGfaM2: number;
  /** Overrides buildHeightEnvelope's default step height (3m) if set. */
  stepHeightM?: number;
  program: BuildingProgram;
}

export interface DesignChecklist {
  designId: string;
  checks: RuleCheck[];
}

export interface PipelineResult {
  footprint: SetbackFootprintResult;
  envelope: HeightEnvelopeResult;
  classification: ScaleClassification;
  landAreaM2: number;
  /** plan cl.20(1) base x (1 + bonus stack), clamped to MR33's hard cap for
   * highrise/XL/both — the cap both concept-design generators stop under. */
  farFinal: number;
  /** >=2 deterministic concept designs (podium-tower, uniform-slab). */
  designs: ConceptDesign[];
  checklists: DesignChecklist[];
  /** Honest caveats and documented known limitations surfaced to the UI —
   * e.g. a capped height envelope, an active MR33 override, or a standing
   * scope exclusion — never buried, per the plan's UI/UX section. */
  warnings: string[];
}

/**
 * Expected "bad input" outcomes the UI needs to render nicely, not crashes —
 * runPipeline returns one of these instead of throwing.
 */
export type PipelineError =
  | { type: "invalid-plot-polygon"; selfIntersections: [number, number][] }
  | { type: "invalid-input"; message: string }
  | { type: "zero-road-facing-edges" }
  | { type: "footprint-infeasible"; classification: ScaleClassification }
  | { type: "envelope-infeasible-at-grade" };
