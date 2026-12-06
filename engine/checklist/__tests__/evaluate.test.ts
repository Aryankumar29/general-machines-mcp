import { describe, expect, it } from "vitest";
import type { ConceptDesign } from "../../designs/designTypes";
import { FAR_BASE } from "../../rules/zones/por3";
import { evaluateChecklist } from "../evaluate";
import type { ChecklistContext } from "../types";
import { makeProgram } from "../../designs/__tests__/testFixtures";

const DUMMY_RING: [number, number][] = [
  [0, 0],
  [1, 0],
  [1, 1],
  [0, 1],
];

function makeDesign(overrides: Partial<ConceptDesign> = {}): ConceptDesign {
  const program = overrides.program ?? makeProgram();
  const floors = overrides.floors ?? [
    { index: 0, elevationTop: 3, ring: DUMMY_RING, areaM2: 500 },
  ];
  const totalGfaM2 = overrides.totalGfaM2 ?? floors.reduce((sum, f) => sum + f.areaM2, 0);
  return {
    id: overrides.id ?? `${program.id}-design`,
    name: overrides.name ?? "Test Design",
    floors,
    totalGfaM2,
    program,
  };
}

const BASE_CONTEXT: ChecklistContext = { landAreaM2: 1000, classification: "normal" };

describe("evaluateChecklist — FAR bonus stacking flows correctly through the checklist", () => {
  it("clamps 3 pathways at 15% each to a combined +20%, not +45%", () => {
    // landAreaM2 = 1000. Each pathway tuned to contribute exactly 0.15:
    //   lowIncome:      4 * designatedAreaM2 / landAreaM2 = 0.15 => designatedAreaM2 = 37.5
    //   transitParking: 30 * additionalSpaces / landAreaM2 = 0.15 => additionalSpaces = 5
    //   waterRetention: baseline = landAreaM2/50 = 20; scale=3 => retentionM3 = 60; 0.05*3 = 0.15
    const program = makeProgram({
      farBonuses: {
        lowIncome: { designatedAreaM2: 37.5 },
        transitParking: { additionalSpaces: 5, withinTransitArea: true },
        waterRetention: { retentionM3: 60 },
      },
    });
    const design = makeDesign({ program, totalGfaM2: 1000 });
    const checks = evaluateChecklist(design, BASE_CONTEXT);
    const farCheck = checks.find((c) => c.id === "far")!;

    const expectedFarFinal = FAR_BASE * 1.2; // clamped to +20%, not +45%
    expect(farCheck.required).toBeCloseTo(expectedFarFinal, 6);
    expect(farCheck.required).not.toBeCloseTo(FAR_BASE * 1.45, 6);
  });
});

describe("evaluateChecklist — dual open-space divergence", () => {
  it("a design can pass the plan-level ratio while failing the ordinance-level ratio, both reported independently", () => {
    // largestFloorAreaM2 = 4000 (one dominant floor), totalGfaM2 = 5000.
    // Required plan-level open space: 4.5% of 5000 = 225.
    // Required ordinance-level (non-residential) open space: 10% of 4000 = 400.
    // openSpaceM2 = 300 sits strictly between: passes plan-level, fails ordinance-level.
    const program = makeProgram({
      usesResidential: false,
      openSpaceM2: 300,
      permeableOpenSpaceM2: 200, // 200/300 = 66.7% >= 50% permeable requirement
    });
    const design = makeDesign({
      program,
      floors: [
        { index: 0, elevationTop: 3, ring: DUMMY_RING, areaM2: 4000 },
        { index: 1, elevationTop: 6, ring: DUMMY_RING, areaM2: 1000 },
      ],
      totalGfaM2: 5000,
    });

    const checks = evaluateChecklist(design, BASE_CONTEXT);
    const planRatio = checks.find((c) => c.id === "open-space-plan-ratio")!;
    const ordinance = checks.find((c) => c.id === "open-space-ordinance")!;

    expect(planRatio.status).toBe("PASS");
    expect(ordinance.status).toBe("FAIL");
    // Both appear independently, not merged into a single check.
    expect(checks.filter((c) => c.id === "open-space-plan-ratio" || c.id === "open-space-ordinance")).toHaveLength(2);
  });
});

describe("evaluateChecklist — confidence propagation", () => {
  it("an estimated road width taints only the gate check, not FAR/open-space/parking", () => {
    const confirmedProgram = makeProgram({ roadWidthConfidence: "confirmed" });
    const estimatedProgram = makeProgram({ roadWidthConfidence: "estimated", id: "estimated-program" });

    const confirmedDesign = makeDesign({ program: confirmedProgram });
    const estimatedDesign = makeDesign({ program: estimatedProgram });

    const confirmedChecks = evaluateChecklist(confirmedDesign, BASE_CONTEXT);
    const estimatedChecks = evaluateChecklist(estimatedDesign, BASE_CONTEXT);

    const gateIds = new Set(["gate-condo", "gate-condo-tier1", "gate-condo-tier2", "gate-office", "gate-office-tier1", "gate-office-tier2", "gate-commercial", "gate-commercial-tier1", "gate-commercial-tier2", "gate-hotel"]);

    for (const check of confirmedChecks) {
      expect(check.confidence).toBe("confirmed");
    }
    for (const check of estimatedChecks) {
      if (gateIds.has(check.id)) {
        expect(check.confidence).toBe("estimated");
      } else {
        expect(check.confidence).toBe("confirmed");
      }
    }
  });
});

describe("evaluateChecklist — building-type switch and memoization", () => {
  it("switching building type produces new, correct checks and leaves the old cache entry untouched", () => {
    const condoProgram = makeProgram({ id: "switch-test", use: "condo", units: 50 });
    const condoDesign = makeDesign({ id: "design-switch-test", program: condoProgram });

    const condoChecksFirst = evaluateChecklist(condoDesign, BASE_CONTEXT);
    const condoSnapshot = JSON.parse(JSON.stringify(condoChecksFirst));

    // Switch to office with the same design id, different program (-> different hash).
    const officeProgram = makeProgram({ id: "switch-test", use: "office" });
    const officeDesign = makeDesign({ id: "design-switch-test", program: officeProgram });
    const officeChecks = evaluateChecklist(officeDesign, BASE_CONTEXT);

    expect(officeChecks.some((c) => c.id.startsWith("gate-office"))).toBe(true);
    expect(condoChecksFirst.some((c) => c.id.startsWith("gate-condo"))).toBe(true);
    expect(officeChecks).not.toEqual(condoChecksFirst);

    // Re-run with the ORIGINAL condo program: must be a cache hit (same array
    // reference) and the original result must be byte-for-byte unmutated by
    // the intervening office evaluation.
    const condoChecksAgain = evaluateChecklist(condoDesign, BASE_CONTEXT);
    expect(condoChecksAgain).toBe(condoChecksFirst); // reference equality => cache hit, not recomputed
    expect(condoChecksFirst).toEqual(condoSnapshot); // unmutated
  });
});
