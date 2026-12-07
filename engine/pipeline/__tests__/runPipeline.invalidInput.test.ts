import { beforeAll, describe, expect, it } from "vitest";
import { readyClipper } from "../../geo/offset";
import type { BuildingProgram } from "../../designs/designTypes";
import type { RoadEdgeInput } from "../../envelope/roadEdges";
import type { Ring } from "../../geo/polygonUtils";
import { runPipeline } from "../../pipeline/runPipeline";
import type { PipelineInputs } from "../../pipeline/types";

const SQUARE: Ring = [[0, 0], [30, 0], [30, 30], [0, 30]];

function squareRoads(): RoadEdgeInput[] {
  return SQUARE.map((_, edgeIndex) => ({
    edgeIndex,
    isRoadFacing: true,
    roadWidthM: 8,
    confidence: "confirmed",
  }));
}

function makeProgram(): BuildingProgram {
  return {
    id: "invalid-input-test",
    use: "office",
    usesResidential: false,
    roadWidthM: 8,
    transitDistanceM: null,
    roadWidthConfidence: "confirmed",
    providedParkingSpaces: 100,
    openSpaceM2: 100,
    permeableOpenSpaceM2: 50,
    farBonuses: {},
    roomLevel: {
      typicalRoomFloorAreaM2: 20,
      typicalOpeningAreaM2: 4,
      usesMechanicalVentilation: false,
    },
  };
}

function inputs(): PipelineInputs {
  return {
    plotRing: SQUARE.map(([x, y]) => [x, y]),
    roadEdgeInputs: squareRoads(),
    buildingHeightM: 12,
    declaredGfaM2: 1000,
    program: makeProgram(),
  };
}

async function run(setup: (value: PipelineInputs) => void): Promise<unknown> {
  const value = inputs();
  setup(value);
  return runPipeline(value);
}

async function expectInvalidInput(setup: (value: PipelineInputs) => void): Promise<void> {
  const result = await run(setup);
  expect(result).toMatchObject({ type: "invalid-input" });
}

beforeAll(async () => {
  await readyClipper();
});

describe("runPipeline — conservative invalid-input rejection", () => {
  it("still returns two positive concepts for valid input", async () => {
    const result = await run(() => {});
    expect(result).not.toMatchObject({ type: "invalid-input" });
    if (result && typeof result === "object" && "designs" in result) {
      const designs = (result as { designs: Array<{ floors: Array<{ areaM2: number }>; totalGfaM2: number }> }).designs;
      expect(designs).toHaveLength(2);
      expect(designs.every((d) => d.floors.length > 0 && d.totalGfaM2 > 0)).toBe(true);
    } else {
      expect.fail("valid baseline did not produce concepts");
    }
  });

  it.each([-1, 0, NaN, Infinity, -Infinity])("rejects non-positive/non-finite height %s", async (height) => {
    await expectInvalidInput((value) => { value.buildingHeightM = height; });
  });

  it.each([-1, NaN, Infinity, -Infinity])("rejects negative/non-finite GFA %s", async (gfa) => {
    await expectInvalidInput((value) => { value.declaredGfaM2 = gfa; });
  });

  it("rejects malformed plot coordinates", async () => {
    await expectInvalidInput((value) => { value.plotRing[0][0] = NaN; });
    await expectInvalidInput((value) => { value.plotRing[0][0] = Infinity; });
  });

  it("rejects road-edge count mismatch when a road is marked", async () => {
    await expectInvalidInput((value) => { value.roadEdgeInputs = value.roadEdgeInputs.slice(0, 1); });
  });

  it("rejects invalid road width on a road-facing edge", async () => {
    await expectInvalidInput((value) => { value.roadEdgeInputs[0].roadWidthM = -1; });
    await expectInvalidInput((value) => { value.roadEdgeInputs[0].roadWidthM = NaN; });
    await expectInvalidInput((value) => { value.roadEdgeInputs[0].roadWidthM = Infinity; });
  });

  it("rejects invalid condo counts", async () => {
    await expectInvalidInput((value) => { value.program.use = "condo"; value.program.units = -1; });
    await expectInvalidInput((value) => { value.program.use = "condo"; value.program.units = NaN; });
    await expectInvalidInput((value) => { value.program.use = "condo"; value.program.units = Infinity; });
    await expectInvalidInput((value) => { value.program.use = "condo"; value.program.units = 1.5; });
  });

  it("rejects invalid hotel room counts", async () => {
    await expectInvalidInput((value) => { value.program.use = "hotel"; value.program.rooms = -1; });
    await expectInvalidInput((value) => { value.program.use = "hotel"; value.program.rooms = NaN; });
    await expectInvalidInput((value) => { value.program.use = "hotel"; value.program.rooms = 1.5; });
  });

  it("rejects invalid optional numeric program fields instead of leaking NaN checks", async () => {
    await expectInvalidInput((value) => { value.program.providedParkingSpaces = NaN; });
    await expectInvalidInput((value) => { value.program.openSpaceM2 = -1; });
    await expectInvalidInput((value) => { value.program.permeableOpenSpaceM2 = NaN; });
    await expectInvalidInput((value) => { value.program.roadWidthM = -1; });
    await expectInvalidInput((value) => { value.program.roomLevel.typicalOpeningAreaM2 = NaN; });
  });
});
