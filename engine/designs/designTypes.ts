import type { Ring } from "../geo/polygonUtils";
import type { GreenBuildingTier } from "../rules/far";
import type { RoomUse } from "../rules/roomLevel";

export type BuildingUse = "condo" | "office" | "retail" | "hotel";

/**
 * roomLevel.ts's RoomUse union ("residential"|"office"|"retail") has no "condo"
 * or "hotel" key, so every call site that needs a RoomUse for one of those two
 * programs goes through this one mapping function instead of inlining it:
 * condo units are themselves residential units, and MR55 cl.22 groups hotel
 * bedrooms with residential for the floor-to-ceiling minimum (verified against
 * mr55_clauses_from_lawplayer.md cl.22).
 */
export function roomUseForBuildingType(use: BuildingUse): RoomUse {
  if (use === "condo" || use === "hotel") return "residential";
  return use;
}

/**
 * Inputs for each FAR bonus pathway (plan cl.51-57) a program opts into. A pathway
 * left undefined contributes 0 to the bonus stack, the same as explicitly
 * declining it. There is deliberately NO field for cl.53's public-open-space
 * bonus: that pathway is scoped to the Building-Control-Act "public building"
 * (อาคารสาธารณะ) use category, which none of condo/office/retail/hotel clearly
 * satisfies — see engine/rules/far.ts and zones/por3.ts for the full citation.
 * It is excluded from this tool by design, not merely unimplemented, and is never
 * offered as a selectable pathway anywhere above this type.
 */
export interface FarBonusInputs {
  lowIncome?: { designatedAreaM2: number };
  transitParking?: { additionalSpaces: number; withinTransitArea: boolean };
  waterRetention?: { retentionM3: number };
  greenBuildingTier?: GreenBuildingTier;
}

export interface RoomLevelProgramInputs {
  typicalRoomFloorAreaM2: number;
  typicalOpeningAreaM2: number;
  usesMechanicalVentilation: boolean;
}

/**
 * A building program: the applicant's declared building type and everything the
 * rule modules need as input to evaluate it, besides the geometry itself (which
 * lives on the ConceptDesign/pipeline). Shaped directly from what
 * engine/rules/{far,openSpace,gates,parking,roomLevel}.ts actually take — the plan
 * never specified this struct.
 */
export interface BuildingProgram {
  /** Stable identity for this program, used to build ConceptDesign ids and the
   * checklist memoization key. Changing it (or any other field here) is what a
   * "building-type switch" means for cache-invalidation purposes. */
  id: string;
  use: BuildingUse;
  /** Condo unit count — drives condoParkingRequired. Ignored for other uses. */
  units?: number;
  /** Hotel room count — drives hotelGate/hotelParkingRequired. Ignored otherwise. */
  rooms?: number;
  /** Ordinance-level open space (MR55 cl.33) denominator rule: 30% if residential
   * use (or residential-in-mixed), else 10%. */
  usesResidential: boolean;
  /** Governing road width (m) fed to the size/road gate check (plan cl.20(8)-(11)).
   * Independent of any individual edge's width used in the footprint/envelope
   * stages — this is the gate's own input, per clause 20's own wording. */
  roadWidthM: number;
  transitDistanceM: number | null;
  /** "estimated" = Overpass-derived guess; "confirmed" = user entered/confirmed.
   * Propagates (confirmed AND estimated => estimated) into the gate check's own
   * confidence via engine/checklist/confidence.ts — see evaluate.ts. */
  roadWidthConfidence: "confirmed" | "estimated";
  providedParkingSpaces: number;
  openSpaceM2: number;
  permeableOpenSpaceM2: number;
  farBonuses: FarBonusInputs;
  roomLevel: RoomLevelProgramInputs;
}

/** One floor of a generated concept design. */
export interface FloorPlan {
  index: number;
  /** Elevation (m above grade) at the top of this floor. */
  elevationTop: number;
  ring: Ring;
  areaM2: number;
}

export interface ConceptDesign {
  id: string;
  name: string;
  floors: FloorPlan[];
  totalGfaM2: number;
  program: BuildingProgram;
}
