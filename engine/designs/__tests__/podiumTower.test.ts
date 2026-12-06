import { beforeAll, describe, expect, it } from "vitest";
import { ringArea } from "../../geo/polygonUtils";
import { readyClipper } from "../../geo/offset";
import { podiumTower } from "../generators/podiumTower";
import { RECTANGLE_PLOT, RECTANGLE_ROAD_EDGES, buildEnvelopeFixture, makeProgram } from "./testFixtures";

beforeAll(async () => {
  await readyClipper();
});

describe("podiumTower — follows the terrace stepping directly", () => {
  it("lower floors share the full setback footprint area; floor areas are non-increasing with height", () => {
    const { footprintRing, terraces } = buildEnvelopeFixture(RECTANGLE_PLOT, RECTANGLE_ROAD_EDGES, 18);
    const program = makeProgram({ use: "office" });
    const design = podiumTower(footprintRing, terraces, program, 100000);

    expect(design.floors.length).toBeGreaterThan(1);

    const footprintAreaM2 = Math.abs(ringArea(footprintRing));
    expect(design.floors[0].areaM2).toBeCloseTo(footprintAreaM2, 1);

    for (let i = 1; i < design.floors.length; i++) {
      expect(design.floors[i].areaM2).toBeLessThanOrEqual(design.floors[i - 1].areaM2 + 1e-6);
    }
    // At least one floor must actually narrow relative to the podium for this
    // fixture (30m tall, 12m-wide roads) — otherwise the "stepped tower" half
    // of the name would be untested.
    expect(design.floors.at(-1)!.areaM2).toBeLessThan(design.floors[0].areaM2);
  });

  it("returns zero floors when even the first floor's area exceeds the FAR cap", () => {
    const { footprintRing, terraces } = buildEnvelopeFixture(RECTANGLE_PLOT, RECTANGLE_ROAD_EDGES, 18);
    const program = makeProgram({ use: "office" });
    const design = podiumTower(footprintRing, terraces, program, 1);
    expect(design.floors).toHaveLength(0);
    expect(design.totalGfaM2).toBe(0);
  });
});
