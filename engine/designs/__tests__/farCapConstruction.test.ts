import { beforeAll, describe, expect, it } from "vitest";
import { readyClipper } from "../../geo/offset";
import { podiumTower } from "../generators/podiumTower";
import { uniformSlab } from "../generators/uniformSlab";
import {
  L_SHAPE_PLOT,
  L_SHAPE_ROAD_EDGES,
  RECTANGLE_PLOT,
  RECTANGLE_ROAD_EDGES,
  buildEnvelopeFixture,
  makeProgram,
} from "./testFixtures";

beforeAll(async () => {
  await readyClipper();
});

interface Fixture {
  name: string;
  plot: typeof RECTANGLE_PLOT;
  edges: typeof RECTANGLE_ROAD_EDGES;
  heightM: number;
}

const FIXTURES: Fixture[] = [
  { name: "rectangle, 18m tall", plot: RECTANGLE_PLOT, edges: RECTANGLE_ROAD_EDGES, heightM: 18 },
  { name: "rectangle, 9m tall", plot: RECTANGLE_PLOT, edges: RECTANGLE_ROAD_EDGES, heightM: 9 },
  { name: "L-shape, 18m tall", plot: L_SHAPE_PLOT, edges: L_SHAPE_ROAD_EDGES, heightM: 18 },
];

const CAP_FRACTIONS = [
  { label: "near-zero (smaller than any floor)", capM2: 1 },
  { label: "half a typical floor", capM2: 200 },
  { label: "several floors' worth", capM2: 1000 },
  { label: "far beyond what the envelope could ever fill", capM2: 20000 },
];

describe("podiumTower / uniformSlab — never exceed the FAR cap, by construction", () => {
  for (const fixture of FIXTURES) {
    for (const use of ["office", "condo"] as const) {
      for (const cap of CAP_FRACTIONS) {
        it(`${fixture.name}, ${use}, cap=${cap.label} — podiumTower stays <= cap`, async () => {
          await readyClipper();
          const { footprintRing, terraces } = buildEnvelopeFixture(fixture.plot, fixture.edges, fixture.heightM);
          const program = makeProgram({ use });
          const design = podiumTower(footprintRing, terraces, program, cap.capM2);
          expect(design.totalGfaM2).toBeLessThanOrEqual(cap.capM2 + 1e-6);
          const summedArea = design.floors.reduce((sum, f) => sum + f.areaM2, 0);
          expect(summedArea).toBeCloseTo(design.totalGfaM2, 6);
        });

        it(`${fixture.name}, ${use}, cap=${cap.label} — uniformSlab stays <= cap`, async () => {
          await readyClipper();
          const { footprintRing, terraces } = buildEnvelopeFixture(fixture.plot, fixture.edges, fixture.heightM);
          const program = makeProgram({ use });
          const design = uniformSlab(footprintRing, terraces, program, cap.capM2);
          expect(design.totalGfaM2).toBeLessThanOrEqual(cap.capM2 + 1e-6);
          const summedArea = design.floors.reduce((sum, f) => sum + f.areaM2, 0);
          expect(summedArea).toBeCloseTo(design.totalGfaM2, 6);
        });
      }
    }
  }

  it("is deterministic: same inputs produce the same output on repeated calls", async () => {
    await readyClipper();
    const { footprintRing, terraces } = buildEnvelopeFixture(RECTANGLE_PLOT, RECTANGLE_ROAD_EDGES, 18);
    const program = makeProgram({ use: "office" });
    const a = podiumTower(footprintRing, terraces, program, 5000);
    const b = podiumTower(footprintRing, terraces, program, 5000);
    expect(a.totalGfaM2).toBe(b.totalGfaM2);
    expect(a.floors.length).toBe(b.floors.length);

    const slabA = uniformSlab(footprintRing, terraces, program, 5000);
    const slabB = uniformSlab(footprintRing, terraces, program, 5000);
    expect(slabA.totalGfaM2).toBe(slabB.totalGfaM2);
    expect(slabA.floors.length).toBe(slabB.floors.length);
  });
});
