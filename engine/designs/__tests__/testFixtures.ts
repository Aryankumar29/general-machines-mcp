import { resolveSetbackFootprint } from "../../envelope/footprint";
import { buildHeightEnvelope, type TerraceEdgeInfo } from "../../envelope/heightEnvelope";
import { resolveRoadEdges, type RoadEdgeInput } from "../../envelope/roadEdges";
import type { Terrace } from "../../envelope/terraceConfig";
import type { Ring } from "../../geo/polygonUtils";
import type { BuildingProgram } from "../designTypes";

/**
 * 40m x 30m rectangle, all 4 edges road-facing at 4m width (deliberately
 * narrow: wide enough is fine for the footprint/cl.41 setback stage, but a
 * narrow road is what actually makes the cl.44 sky-exposure terrace stage
 * bind and narrow the footprint at realistic, non-MR33 heights — see
 * buildEnvelopeFixture's own doc comment on staying under 23m/10,000m^2 to
 * avoid tripping MR33's flat-6m-everywhere override, which combined with
 * this plot's corner splay cutbacks (every corner here is <135 degrees)
 * collapses the footprint entirely at typical highrise heights).
 */
export const RECTANGLE_PLOT: Ring = [
  [0, 0],
  [40, 0],
  [40, 30],
  [0, 30],
];

export const RECTANGLE_ROAD_EDGES: RoadEdgeInput[] = [0, 1, 2, 3].map((edgeIndex) => ({
  edgeIndex,
  isRoadFacing: true,
  roadWidthM: 4,
  confidence: "confirmed" as const,
}));

/** L-shaped plot, mixed road-facing/non-road edges, one reflex corner. */
export const L_SHAPE_PLOT: Ring = [
  [0, 0],
  [30, 0],
  [30, 16],
  [16, 16],
  [16, 30],
  [0, 30],
];

export const L_SHAPE_ROAD_EDGES: RoadEdgeInput[] = [
  { edgeIndex: 0, isRoadFacing: true, roadWidthM: 5, confidence: "confirmed" },
  { edgeIndex: 1, isRoadFacing: true, roadWidthM: 5, confidence: "confirmed" },
  { edgeIndex: 2, isRoadFacing: false, roadWidthM: 0, confidence: "confirmed" },
  { edgeIndex: 3, isRoadFacing: false, roadWidthM: 0, confidence: "confirmed" },
  { edgeIndex: 4, isRoadFacing: false, roadWidthM: 0, confidence: "confirmed" },
  { edgeIndex: 5, isRoadFacing: true, roadWidthM: 5, confidence: "confirmed" },
];

export function makeProgram(overrides: Partial<BuildingProgram> = {}): BuildingProgram {
  return {
    id: "test-program",
    use: "office",
    usesResidential: false,
    roadWidthM: 16,
    transitDistanceM: null,
    roadWidthConfidence: "confirmed",
    providedParkingSpaces: 1000,
    openSpaceM2: 1000,
    permeableOpenSpaceM2: 1000,
    farBonuses: {},
    roomLevel: {
      typicalRoomFloorAreaM2: 20,
      typicalOpeningAreaM2: 4,
      usesMechanicalVentilation: false,
    },
    ...overrides,
  };
}

export interface EnvelopeFixture {
  footprintRing: Ring;
  terraces: Terrace[];
}

/**
 * Runs the real engine stages (resolveRoadEdges -> resolveSetbackFootprint ->
 * buildHeightEnvelope) to produce a genuine footprint+terrace fixture, rather
 * than hand-rolling one — the generator tests exercise real integration
 * behavior, not a mocked envelope. Caller must have already awaited
 * readyClipper().
 */
export function buildEnvelopeFixture(
  plotRing: Ring,
  roadEdges: RoadEdgeInput[],
  buildingHeightM: number,
  gfaM2 = 1000,
): EnvelopeFixture {
  const resolution = resolveRoadEdges(plotRing, roadEdges);
  const footprint = resolveSetbackFootprint(plotRing, resolution, buildingHeightM, gfaM2);
  if (!footprint.footprintRing) {
    throw new Error("buildEnvelopeFixture: footprint came back null — fixture inputs must yield a feasible footprint");
  }
  const edgeInfos: TerraceEdgeInfo[] = footprint.edgeResults.map((r) => ({
    edgeIndex: r.edgeIndex,
    roadFacing: r.roadFacing,
    widthM: r.widthM,
    baseSetbackM: r.requiredDistanceM,
    confidence: r.confidence,
  }));
  const envelope = buildHeightEnvelope({ footprintRing: footprint.footprintRing, edgeInfos, maxHeightM: buildingHeightM });
  return { footprintRing: footprint.footprintRing, terraces: envelope.terraces };
}
