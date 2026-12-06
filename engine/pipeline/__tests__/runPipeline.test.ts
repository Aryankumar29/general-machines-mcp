import { describe, expect, it } from "vitest";
import { makeProgram } from "../../designs/__tests__/testFixtures";
import type { RoadEdgeInput } from "../../envelope/roadEdges";
import type { Ring } from "../../geo/polygonUtils";
import { runPipeline } from "../runPipeline";
import type { PipelineInputs, PipelineResult } from "../types";

const RECTANGLE: Ring = [
  [0, 0],
  [40, 0],
  [40, 30],
  [0, 30],
];

const RECTANGLE_EDGES: RoadEdgeInput[] = [0, 1, 2, 3].map((edgeIndex) => ({
  edgeIndex,
  isRoadFacing: true,
  roadWidthM: 16,
  confidence: "confirmed" as const,
}));

function baseInputs(overrides: Partial<PipelineInputs> = {}): PipelineInputs {
  return {
    plotRing: RECTANGLE,
    roadEdgeInputs: RECTANGLE_EDGES,
    // Deliberately under MR33's 23m highrise threshold: a 24m request on this
    // plot's corner geometry (every corner is <135 degrees, so every corner
    // gets a 4m splay cutback) combines with MR33's flat 6m override to
    // collapse the footprint entirely — a real, legitimate infeasibility, but
    // not what this fixture is for. See testFixtures.ts's RECTANGLE_PLOT note.
    buildingHeightM: 18,
    declaredGfaM2: 2000,
    program: makeProgram({ id: "pipeline-test", use: "office" }),
    ...overrides,
  };
}

function isResult(x: Awaited<ReturnType<typeof runPipeline>>): x is PipelineResult {
  return "designs" in x;
}

describe("runPipeline — happy path", () => {
  it("produces >=2 designs with checklists and no throws", async () => {
    const result = await runPipeline(baseInputs());
    expect(isResult(result)).toBe(true);
    if (!isResult(result)) return;

    expect(result.designs.length).toBeGreaterThanOrEqual(2);
    expect(result.checklists.length).toBe(result.designs.length);
    for (const checklist of result.checklists) {
      expect(checklist.checks.length).toBeGreaterThan(0);
    }
    expect(result.warnings.length).toBeGreaterThan(0);
    expect(result.landAreaM2).toBeCloseTo(1200, 1);
  });

  it("is deterministic across repeated calls with identical inputs", async () => {
    const a = await runPipeline(baseInputs());
    const b = await runPipeline(baseInputs());
    expect(isResult(a) && isResult(b)).toBe(true);
    if (!isResult(a) || !isResult(b)) return;
    expect(a.farFinal).toBe(b.farFinal);
    expect(a.designs.map((d) => d.totalGfaM2)).toEqual(b.designs.map((d) => d.totalGfaM2));
  });
});

describe("runPipeline — error cases", () => {
  it("rejects a self-intersecting plot ring", async () => {
    const bowtie: Ring = [
      [0, 0],
      [10, 10],
      [10, 0],
      [0, 10],
    ];
    const result = await runPipeline(
      baseInputs({
        plotRing: bowtie,
        roadEdgeInputs: [0, 1, 2, 3].map((edgeIndex) => ({
          edgeIndex,
          isRoadFacing: true,
          roadWidthM: 10,
          confidence: "confirmed" as const,
        })),
      }),
    );
    expect(result).toMatchObject({ type: "invalid-plot-polygon" });
  });

  it("rejects a plot with zero road-facing edges", async () => {
    const result = await runPipeline(
      baseInputs({
        roadEdgeInputs: [0, 1, 2, 3].map((edgeIndex) => ({
          edgeIndex,
          isRoadFacing: false,
          roadWidthM: 0,
          confidence: "confirmed" as const,
        })),
      }),
    );
    expect(result).toEqual({ type: "zero-road-facing-edges" });
  });

  it("reports footprint-infeasible when a tiny plot is pushed into MR33's flat 6m setback", async () => {
    const tiny: Ring = [
      [0, 0],
      [4, 0],
      [4, 4],
      [0, 4],
    ];
    const result = await runPipeline(
      baseInputs({
        plotRing: tiny,
        roadEdgeInputs: [
          { edgeIndex: 0, isRoadFacing: true, roadWidthM: 10, confidence: "confirmed" },
          { edgeIndex: 1, isRoadFacing: false, roadWidthM: 0, confidence: "confirmed" },
          { edgeIndex: 2, isRoadFacing: false, roadWidthM: 0, confidence: "confirmed" },
          { edgeIndex: 3, isRoadFacing: false, roadWidthM: 0, confidence: "confirmed" },
        ],
        buildingHeightM: 10,
        declaredGfaM2: 20000, // >= MR33_XL_GFA_M2 (10000) -> extra-large -> flat 6m override
      }),
    );
    expect(result).toEqual({ type: "footprint-infeasible", classification: "extra-large" });
  });

  it("reports envelope-infeasible-at-grade when the sky-exposure constraint collapses the first terrace", async () => {
    // A long, narrow plot with only its two short ends road-facing (width 1m
    // each) and a single giant step (stepHeightM=buildingHeightM=22, kept
    // under MR33's 23m highrise threshold so the FOOTPRINT stage itself stays
    // feasible): elevationTop_0=22 forces extraInset_0 = 22/2 - 1 - s0, large
    // enough relative to the plot's 10m depth to collapse the very first
    // terrace band, while resolveSetbackFootprint's own gentler, per-edge
    // cl.41/cl.50 setback already succeeded beforehand.
    const plot: Ring = [
      [0, 0],
      [20, 0],
      [20, 10],
      [0, 10],
    ];
    const result = await runPipeline(
      baseInputs({
        plotRing: plot,
        roadEdgeInputs: [
          { edgeIndex: 0, isRoadFacing: false, roadWidthM: 0, confidence: "confirmed" },
          { edgeIndex: 1, isRoadFacing: true, roadWidthM: 1, confidence: "confirmed" },
          { edgeIndex: 2, isRoadFacing: false, roadWidthM: 0, confidence: "confirmed" },
          { edgeIndex: 3, isRoadFacing: true, roadWidthM: 1, confidence: "confirmed" },
        ],
        buildingHeightM: 22,
        declaredGfaM2: 500,
        stepHeightM: 22,
      }),
    );
    expect(result).toEqual({ type: "envelope-infeasible-at-grade" });
  });
});

describe("runPipeline — performance budget", () => {
  it("completes a moderately complex fixture well under 50ms", async () => {
    const moderatePlot: Ring = [
      [0, 0],
      [25, 0],
      [25, 10],
      [40, 10],
      [40, 30],
      [20, 30],
      [20, 22],
      [0, 22],
    ];
    const moderateEdges: RoadEdgeInput[] = [0, 1, 2, 3, 4, 5, 6, 7].map((edgeIndex) => ({
      edgeIndex,
      isRoadFacing: edgeIndex % 2 === 0,
      roadWidthM: 16,
      confidence: "confirmed" as const,
    }));
    const inputs = baseInputs({
      plotRing: moderatePlot,
      roadEdgeInputs: moderateEdges,
      buildingHeightM: 30,
      declaredGfaM2: 3000,
    });

    // Warm-up call (not timed) to avoid JIT-warmup noise unfairly failing the budget.
    await runPipeline(inputs);

    const start = performance.now();
    const result = await runPipeline(inputs);
    const elapsedMs = performance.now() - start;

    expect(isResult(result)).toBe(true);
    expect(elapsedMs).toBeLessThan(50);
  });
});
