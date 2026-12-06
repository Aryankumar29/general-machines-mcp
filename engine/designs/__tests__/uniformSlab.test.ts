import { beforeAll, describe, expect, it } from "vitest";
import { readyClipper } from "../../geo/offset";
import { podiumTower } from "../generators/podiumTower";
import { uniformSlab } from "../generators/uniformSlab";
import { RECTANGLE_PLOT, RECTANGLE_ROAD_EDGES, buildEnvelopeFixture, makeProgram } from "./testFixtures";

beforeAll(async () => {
  await readyClipper();
});

describe("uniformSlab — one restrictive ring applied uniformly, a genuinely different massing strategy", () => {
  it("every floor shares exactly the same plate area", () => {
    const { footprintRing, terraces } = buildEnvelopeFixture(RECTANGLE_PLOT, RECTANGLE_ROAD_EDGES, 18);
    const program = makeProgram({ use: "office" });
    const design = uniformSlab(footprintRing, terraces, program, 100000);

    expect(design.floors.length).toBeGreaterThan(1);
    const firstArea = design.floors[0].areaM2;
    for (const floor of design.floors) {
      expect(floor.areaM2).toBeCloseTo(firstArea, 6);
    }
  });

  it("uses the narrowest (top) terrace ring, never wider than podiumTower's narrowest floor", () => {
    const { footprintRing, terraces } = buildEnvelopeFixture(RECTANGLE_PLOT, RECTANGLE_ROAD_EDGES, 18);
    const program = makeProgram({ use: "office" });
    const slab = uniformSlab(footprintRing, terraces, program, 100000);
    const podium = podiumTower(footprintRing, terraces, program, 100000);

    expect(slab.floors[0].areaM2).toBeLessThanOrEqual(podium.floors.at(-1)!.areaM2 + 1e-6);
  });

  it("needs more floors than podiumTower to reach a comparable GFA — taller, not wider", () => {
    const { footprintRing, terraces } = buildEnvelopeFixture(RECTANGLE_PLOT, RECTANGLE_ROAD_EDGES, 18);
    const program = makeProgram({ use: "office" });
    const farCapGfaM2 = 1200;

    const slab = uniformSlab(footprintRing, terraces, program, farCapGfaM2);
    const podium = podiumTower(footprintRing, terraces, program, farCapGfaM2);

    expect(slab.floors.length).toBeGreaterThanOrEqual(podium.floors.length);
  });

  it("never throws and stays internally consistent even with no FAR headroom at all", () => {
    // farCapGfaM2=0 exercises the other end of the stopping condition: zero
    // floors, zero GFA, no division-by-zero or NaN anywhere in the loop.
    const { footprintRing, terraces } = buildEnvelopeFixture(RECTANGLE_PLOT, RECTANGLE_ROAD_EDGES, 18);
    const program = makeProgram({ use: "office" });
    const design = uniformSlab(footprintRing, terraces, program, 0);
    expect(design.floors).toHaveLength(0);
    expect(design.totalGfaM2).toBe(0);
  });
});
