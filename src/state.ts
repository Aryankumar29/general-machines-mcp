import type { BuildingUse } from "../engine/designs/designTypes";
import type { GreenBuildingTier } from "../engine/rules/far";
import {
  openSpaceDefaultM2,
  parkingSpacesDefault,
  permeableOpenSpaceDefaultM2,
  usesResidentialDefault,
  type TouchedField,
} from "./smartDefaults";

export interface RoadEdgeUIState {
  isRoadFacing: boolean;
  roadWidthM: number;
}

/** Everything the program form collects, in UI-friendly (flat, checkbox-driven) shape.
 * toBuildingProgram() in programForm.ts converts this into the engine's BuildingProgram. */
export interface ProgramFormState {
  use: BuildingUse;
  units: number;
  rooms: number;
  usesResidential: boolean;
  roadWidthM: number;
  nearTransit: boolean;
  transitDistanceM: number;
  providedParkingSpaces: number;
  openSpaceM2: number;
  permeableOpenSpaceM2: number;
  lowIncomeEnabled: boolean;
  lowIncomeDesignatedAreaM2: number;
  transitParkingEnabled: boolean;
  transitParkingAdditionalSpaces: number;
  transitParkingWithinArea: boolean;
  waterRetentionEnabled: boolean;
  waterRetentionM3: number;
  greenBuildingTier: GreenBuildingTier;
  typicalRoomFloorAreaM2: number;
  typicalOpeningAreaM2: number;
  usesMechanicalVentilation: boolean;
  buildingHeightM: number;
  declaredGfaM2: number;
}

export interface AppState {
  /** Open, CCW-normalized, lng/lat. null until a plot has been drawn. */
  plotRingLngLat: [number, number][] | null;
  /** Index-aligned with plotRingLngLat's edges (edge i: ring[i] -> ring[i+1]). */
  roadEdges: RoadEdgeUIState[];
  program: ProgramFormState;
  /** Advanced fields the user has edited directly — smartDefaults.ts never
   * recomputes these again, even as the inputs they'd derive from keep changing. */
  touchedAdvancedFields: Set<TouchedField>;
  /** Whether the "Advanced" disclosure is open — tracked here (not re-derived
   * from the DOM) so a programForm re-render doesn't silently snap it shut. */
  advancedExpanded: boolean;
  activeDesignIndex: 0 | 1;
  showEnvelope: boolean;
  showDesign: boolean;
}

/** use=condo, units=50, declaredGfaM2=3000 — the default parking/open-space
 * figures below are computed from those via smartDefaults.ts, the same formulas
 * applied live once a plot exists, so this starting state is self-consistent. */
export function defaultProgram(): ProgramFormState {
  const use: BuildingUse = "condo";
  const units = 50;
  const declaredGfaM2 = 3000;
  const openSpaceM2 = openSpaceDefaultM2(declaredGfaM2);
  return {
    use,
    units,
    rooms: 0,
    usesResidential: usesResidentialDefault(use),
    roadWidthM: 10,
    nearTransit: false,
    transitDistanceM: 600,
    providedParkingSpaces: parkingSpacesDefault({ use, units, rooms: 0, declaredGfaM2 }),
    openSpaceM2,
    permeableOpenSpaceM2: permeableOpenSpaceDefaultM2(openSpaceM2),
    lowIncomeEnabled: false,
    lowIncomeDesignatedAreaM2: 0,
    transitParkingEnabled: false,
    transitParkingAdditionalSpaces: 0,
    transitParkingWithinArea: false,
    waterRetentionEnabled: false,
    waterRetentionM3: 0,
    greenBuildingTier: null,
    // 20m^2 room / 2m^2 opening = exactly MR39 cl.13's 10% ratio, so a user who
    // never touches room-level ventilation still gets a passing design.
    typicalRoomFloorAreaM2: 20,
    typicalOpeningAreaM2: 2,
    usesMechanicalVentilation: false,
    buildingHeightM: 23,
    declaredGfaM2,
  };
}

export function initialState(): AppState {
  return {
    plotRingLngLat: null,
    roadEdges: [],
    program: defaultProgram(),
    touchedAdvancedFields: new Set(),
    advancedExpanded: false,
    activeDesignIndex: 0,
    showEnvelope: true,
    showDesign: true,
  };
}
