import { evaluateChecklist, computeFarFinal } from "../checklist/evaluate";
import type { ChecklistContext } from "../checklist/types";
import { podiumTower } from "../designs/generators/podiumTower";
import { uniformSlab } from "../designs/generators/uniformSlab";
import { resolveSetbackFootprint } from "../envelope/footprint";
import { buildHeightEnvelope, type TerraceEdgeInfo } from "../envelope/heightEnvelope";
import { resolveRoadEdges } from "../envelope/roadEdges";
import { DEFAULT_STEP_HEIGHT_M } from "../envelope/terraceConfig";
import { readyClipper } from "../geo/offset";
import { ensureOpenRing, ringArea } from "../geo/polygonUtils";
import { validatePolygon } from "../geo/validation";
import type { BuildingProgram } from "../designs/designTypes";
import type { DesignChecklist, PipelineError, PipelineInputs, PipelineResult } from "./types";

function invalidInput(message: string): PipelineError {
  return { type: "invalid-input", message };
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function isNonNegativeFinite(value: unknown): value is number {
  return isFiniteNumber(value) && value >= 0;
}

function validateProgram(program: BuildingProgram): PipelineError | null {
  if (!program) return invalidInput("Building program is required.");
  if (!isNonNegativeFinite(program.roadWidthM)) return invalidInput("Governing road width must be a finite number ≥ 0.");
  if (program.transitDistanceM !== null && !isNonNegativeFinite(program.transitDistanceM)) {
    return invalidInput("Transit distance must be null or a finite number ≥ 0.");
  }
  if (!isNonNegativeFinite(program.providedParkingSpaces)) return invalidInput("Provided parking spaces must be a finite number ≥ 0.");
  if (!isNonNegativeFinite(program.openSpaceM2)) return invalidInput("Open space must be a finite number ≥ 0.");
  if (!isNonNegativeFinite(program.permeableOpenSpaceM2)) return invalidInput("Permeable open space must be a finite number ≥ 0.");
  if (!program.roomLevel || !isNonNegativeFinite(program.roomLevel.typicalRoomFloorAreaM2) || !isNonNegativeFinite(program.roomLevel.typicalOpeningAreaM2)) {
    return invalidInput("Room-level floor and opening areas must be finite numbers ≥ 0.");
  }
  if (program.use === "condo") {
    const units = program.units ?? 0;
    if (!isNonNegativeFinite(units) || !Number.isInteger(units)) return invalidInput("Condo units must be an integer ≥ 0.");
  }
  if (program.use === "hotel") {
    const rooms = program.rooms ?? 0;
    if (!isNonNegativeFinite(rooms) || !Number.isInteger(rooms)) return invalidInput("Hotel rooms must be an integer ≥ 0.");
  }

  const farBonuses = program.farBonuses ?? {};
  if (farBonuses.lowIncome && !isNonNegativeFinite(farBonuses.lowIncome.designatedAreaM2)) {
    return invalidInput("Low-income designated area must be a finite number ≥ 0.");
  }
  if (farBonuses.transitParking && !isNonNegativeFinite(farBonuses.transitParking.additionalSpaces)) {
    return invalidInput("Transit-parking additional spaces must be a finite number ≥ 0.");
  }
  if (farBonuses.waterRetention && !isNonNegativeFinite(farBonuses.waterRetention.retentionM3)) {
    return invalidInput("Water-retention volume must be a finite number ≥ 0.");
  }
  return null;
}

/**
 * The single seam between the engine and the UI. Pure: same inputs always
 * produce the same output, no hidden state, no I/O beyond the idempotent
 * readyClipper() gate — safe to call on every input change (debounced during
 * drag), per the plan's "live, recompute on every change" requirement.
 *
 * Stage order (per the plan): validate plot ring -> resolveRoadEdges ->
 * resolveSetbackFootprint -> (classification, returned by that stage) ->
 * buildHeightEnvelope -> generate both concept designs -> evaluateChecklist
 * per design. Returns a PipelineError (never throws) for the expected "bad
 * input" outcomes a UI needs to render nicely: a self-intersecting ring, zero
 * road-facing edges, or the setback/envelope stages consuming the whole plot.
 */
export async function runPipeline(inputs: PipelineInputs): Promise<PipelineResult | PipelineError> {
  if (!Array.isArray(inputs.plotRing)) return invalidInput("Plot outline must be an array of coordinate pairs.");
  if (inputs.plotRing.some((pt) => !pt || pt.length < 2 || !isFiniteNumber(pt[0]) || !isFiniteNumber(pt[1]))) {
    return invalidInput("Every plot coordinate must contain finite longitude/latitude or projected x/y numbers.");
  }
  if (!isFiniteNumber(inputs.buildingHeightM) || inputs.buildingHeightM <= 0) {
    return invalidInput("Target building height must be a finite number greater than 0.");
  }
  if (!isFiniteNumber(inputs.declaredGfaM2) || inputs.declaredGfaM2 < 0) {
    return invalidInput("Declared GFA must be a finite number ≥ 0.");
  }
  const programProblem = validateProgram(inputs.program);
  if (programProblem) return programProblem;

  const validation = validatePolygon(inputs.plotRing);
  if (!validation.valid) {
    return { type: "invalid-plot-polygon", selfIntersections: validation.selfIntersections };
  }

  if (!Array.isArray(inputs.roadEdgeInputs)) return invalidInput("Road-edge inputs must be an array.");
  if (!inputs.roadEdgeInputs.some((e) => e.isRoadFacing)) {
    return { type: "zero-road-facing-edges" };
  }

  const plotEdgeCount = ensureOpenRing(inputs.plotRing).length;
  if (inputs.roadEdgeInputs.length !== plotEdgeCount) {
    return invalidInput(
      `Road-edge count (${inputs.roadEdgeInputs.length}) must match plot edge count (${plotEdgeCount}).`,
    );
  }
  for (const [index, edge] of inputs.roadEdgeInputs.entries()) {
    if (edge.isRoadFacing && !isNonNegativeFinite(edge.roadWidthM)) {
      return invalidInput(`Road width on road-facing edge ${index} must be a finite number ≥ 0.`);
    }
  }

  // Idempotent — safe even if the caller already awaited it elsewhere; this
  // module never assumes that and always gates its own geometry calls on it.
  await readyClipper();

  const resolution = resolveRoadEdges(inputs.plotRing, inputs.roadEdgeInputs, inputs.roadEdgeOptions);

  const footprint = resolveSetbackFootprint(
    inputs.plotRing,
    resolution,
    inputs.buildingHeightM,
    inputs.declaredGfaM2,
  );

  if (!footprint.footprintRing) {
    return { type: "footprint-infeasible", classification: footprint.classification };
  }

  // footprint.edgeResults is re-derived from the ACTUAL footprintRing (see
  // footprint.ts's SetbackFootprintResult docs / matchEdgesToFootprint) —
  // always the right length and order to zip with footprintRing's edges.
  const edgeInfos: TerraceEdgeInfo[] = footprint.edgeResults.map((r) => ({
    edgeIndex: r.edgeIndex,
    roadFacing: r.roadFacing,
    widthM: r.widthM,
    baseSetbackM: r.requiredDistanceM,
    confidence: r.confidence,
  }));

  const stepHeightM = inputs.stepHeightM ?? DEFAULT_STEP_HEIGHT_M;
  const envelope = buildHeightEnvelope({
    footprintRing: footprint.footprintRing,
    edgeInfos,
    maxHeightM: inputs.buildingHeightM,
    stepHeightM,
  });

  if (envelope.terraces.length === 0 && envelope.cappedAtElevationM === 0) {
    return { type: "envelope-infeasible-at-grade" };
  }

  const landAreaM2 = Math.abs(ringArea(inputs.plotRing));
  const classification = footprint.classification;
  const context: ChecklistContext = { landAreaM2, classification };
  const farFinal = computeFarFinal(inputs.program, context);
  const farCapGfaM2 = farFinal * landAreaM2;

  const designs = [
    podiumTower(footprint.footprintRing, envelope.terraces, inputs.program, farCapGfaM2),
    uniformSlab(footprint.footprintRing, envelope.terraces, inputs.program, farCapGfaM2),
  ];

  // A PipelineResult promises concept designs, not two empty shells. Conservatively
  // reject invalid generated output instead of letting a zero-floor checklist say
  // FAR/Parking PASS on a design that contains no building.
  if (
    designs.length < 2 ||
    designs.some(
      (design) =>
        design.floors.length === 0 ||
        !isNonNegativeFinite(design.totalGfaM2) ||
        design.totalGfaM2 <= 0 ||
        design.floors.some((floor) => !isNonNegativeFinite(floor.areaM2) || floor.areaM2 <= 0),
    )
  ) {
    return invalidInput("No valid positive-floor concept designs could be generated; check height, road widths, road-facing edges, and program.");
  }

  const checklists: DesignChecklist[] = designs.map((design) => ({
    designId: design.id,
    checks: evaluateChecklist(design, context),
  }));

  const warnings: string[] = [
    "FAR bonus pathway 'public open space' (Comprehensive Plan cl.53) is intentionally excluded from every " +
      "available pathway in this tool — the clause is scoped to the Building-Control-Act 'public building' " +
      "(อาคารสาธารณะ) use category, which none of condo/office/retail/hotel clearly satisfies.",
    "MR33 cl.6's separate open-space minimum (% of site area, highrise/extra-large only) is not implemented — " +
      "a documented known limitation for v1, not merely unimplemented.",
  ];
  if (classification !== "normal") {
    warnings.push(
      `Scale classification: ${classification} — MR33 overrides applied (flat 6m setback from all boundaries, ` +
        "10:1 hard FAR cap, frontage/road gate).",
    );
    warnings.push(
      "Fire-lane clearance (MR33 cl.3, 6m) is an INFO check, not verified here — a 2D footprint cannot certify " +
        "real truck access; confirm manually.",
    );
  }
  if (envelope.cappedAtElevationM !== null) {
    warnings.push(
      `Height envelope could not narrow feasibly above ${envelope.cappedAtElevationM}m — the sky-exposure ` +
        `constraint (MR55 cl.44) consumed the remaining footprint before reaching the requested ` +
        `${inputs.buildingHeightM}m.`,
    );
  }

  return { footprint, envelope, classification, landAreaM2, farFinal, designs, checklists, warnings };
}
