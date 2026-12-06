import {
  condoParkingRequired,
  hotelParkingRequired,
  officeParkingRequired,
  retailParkingRequired,
} from "../engine/rules/parking";
import type { ProgramFormState, RoadEdgeUIState } from "./state";

/** The subset of advanced fields that have a computed "smart" default — once the
 * user edits one directly, its value is theirs and is never overwritten again,
 * even as the fields it would otherwise be derived from keep changing. */
export type TouchedField =
  | "usesResidential"
  | "roadWidthM"
  | "providedParkingSpaces"
  | "openSpaceM2"
  | "permeableOpenSpaceM2";

export const TOUCHABLE_FIELDS: ReadonlySet<TouchedField> = new Set([
  "usesResidential",
  "roadWidthM",
  "providedParkingSpaces",
  "openSpaceM2",
  "permeableOpenSpaceM2",
]);

export function isTouchableField(field: string | null): field is TouchedField {
  return field !== null && TOUCHABLE_FIELDS.has(field as TouchedField);
}

/** Condo/hotel are residential uses; office/retail are not — plan cl.20(2) /
 * MR55 cl.33's 30%-vs-10% open-space ratio hinges on exactly this distinction. */
export function usesResidentialDefault(use: ProgramFormState["use"]): boolean {
  return use === "condo" || use === "hotel";
}

/** The widest currently-marked road-facing edge — plan cl.20(8)-(11)'s gate
 * reads off one governing width, and a developer would naturally plan against
 * their widest frontage. Returns null if no edge is marked yet. */
export function widestRoadFacingWidthM(roadEdges: RoadEdgeUIState[]): number | null {
  const widths = roadEdges.filter((e) => e.isRoadFacing).map((e) => e.roadWidthM);
  return widths.length ? Math.max(...widths) : null;
}

/** Mirrors engine/rules/parking.ts's own per-use formula exactly (bma84 cl.84/85)
 * — "roughly matching what the rule requires" means evaluating the rule itself
 * against the form's current units/rooms/GFA, not a separate flat guess. */
export function parkingSpacesDefault(
  form: Pick<ProgramFormState, "use" | "units" | "rooms" | "declaredGfaM2">,
): number {
  switch (form.use) {
    case "condo":
      return condoParkingRequired(form.units);
    case "hotel":
      return hotelParkingRequired(form.rooms);
    case "office":
      return officeParkingRequired(form.declaredGfaM2);
    case "retail":
      return retailParkingRequired(form.declaredGfaM2);
  }
}

/** plan cl.20(2) only requires open space >= 4.5% of total floor area — 10% gives
 * a default-accepting user a comfortable margin above the boundary rather than
 * sitting right on it. */
export function openSpaceDefaultM2(declaredGfaM2: number): number {
  return Math.round(declaredGfaM2 * 0.1);
}

/** plan cl.20(2)'s own permeable-share requirement is exactly 50% of the open
 * space provided, so defaulting to that ratio is the rule itself, not a guess. */
export function permeableOpenSpaceDefaultM2(openSpaceM2: number): number {
  return Math.round(openSpaceM2 * 0.5);
}

/** Recomputes every TouchedField NOT in `touched` from the form's current other
 * values, leaving anything the user has actually edited exactly as they left it.
 * Call this after any change that could move a default: building type, units,
 * rooms, declared GFA, or road-edge marking/widths. */
export function applySmartDefaults(
  form: ProgramFormState,
  roadEdges: RoadEdgeUIState[],
  touched: ReadonlySet<TouchedField>,
): ProgramFormState {
  const next: ProgramFormState = { ...form };

  if (!touched.has("usesResidential")) {
    next.usesResidential = usesResidentialDefault(next.use);
  }

  if (!touched.has("roadWidthM")) {
    const widest = widestRoadFacingWidthM(roadEdges);
    if (widest !== null) next.roadWidthM = widest;
  }

  if (!touched.has("providedParkingSpaces")) {
    next.providedParkingSpaces = parkingSpacesDefault(next);
  }

  if (!touched.has("openSpaceM2")) {
    next.openSpaceM2 = openSpaceDefaultM2(next.declaredGfaM2);
  }
  if (!touched.has("permeableOpenSpaceM2")) {
    next.permeableOpenSpaceM2 = permeableOpenSpaceDefaultM2(next.openSpaceM2);
  }

  return next;
}
