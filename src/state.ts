import type { BuildingUse } from "../engine/designs/designTypes";
import type { GreenBuildingTier } from "../engine/rules/far";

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
  activeDesignIndex: 0 | 1;
  showEnvelope: boolean;
  showDesign: boolean;
}

export function defaultProgram(): ProgramFormState {
  return {
    use: "condo",
    units: 50,
    rooms: 0,
    usesResidential: true,
    roadWidthM: 10,
    nearTransit: false,
    transitDistanceM: 600,
    providedParkingSpaces: 50,
    openSpaceM2: 200,
    permeableOpenSpaceM2: 100,
    lowIncomeEnabled: false,
    lowIncomeDesignatedAreaM2: 0,
    transitParkingEnabled: false,
    transitParkingAdditionalSpaces: 0,
    transitParkingWithinArea: false,
    waterRetentionEnabled: false,
    waterRetentionM3: 0,
    greenBuildingTier: null,
    typicalRoomFloorAreaM2: 30,
    typicalOpeningAreaM2: 3,
    usesMechanicalVentilation: false,
    buildingHeightM: 23,
    declaredGfaM2: 3000,
  };
}

export function initialState(): AppState {
  return {
    plotRingLngLat: null,
    roadEdges: [],
    program: defaultProgram(),
    activeDesignIndex: 0,
    showEnvelope: true,
    showDesign: true,
  };
}
