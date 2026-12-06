import { describe, expect, it } from "vitest";
import {
  evaluateFar,
  finalFar,
  greenBuildingBonus,
  lowIncomeHousingBonus,
  publicOpenSpaceBonus,
  totalFarBonus,
  transitParkingBonus,
  waterRetentionBonus,
} from "../far";

describe("totalFarBonus — clause 57 clamp", () => {
  it("clamps 3x15% (45%) down to 20%, not a naive sum", () => {
    expect(totalFarBonus([0.15, 0.15, 0.15])).toBe(0.2);
  });

  it("does not clamp when under the cap", () => {
    expect(totalFarBonus([0.05, 0.05])).toBeCloseTo(0.1, 10);
  });

  it("clamps a single oversized bonus too", () => {
    expect(totalFarBonus([0.9])).toBe(0.2);
  });
});

describe("individual bonus pathways", () => {
  it("lowIncomeHousingBonus caps at 4x designated area implied pct, and at 20%", () => {
    // designated 1000 m^2 on a 10,000 m^2 lot -> max increase area 4000 -> 40% implied, clamped to 20%
    expect(lowIncomeHousingBonus({ designatedAreaM2: 1000, landAreaM2: 10000 })).toBe(0.2);
    // designated 100 m^2 on a 10,000 m^2 lot -> max increase area 400 -> 4% implied, under cap
    expect(lowIncomeHousingBonus({ designatedAreaM2: 100, landAreaM2: 10000 })).toBeCloseTo(0.04, 10);
  });

  it("publicOpenSpaceBonus follows the 5x multiplier, clamped at 20%", () => {
    expect(publicOpenSpaceBonus({ providedOpenSpaceM2: 500, landAreaM2: 10000 })).toBeCloseTo(0.25 > 0.2 ? 0.2 : 0.25, 10);
    expect(publicOpenSpaceBonus({ providedOpenSpaceM2: 100, landAreaM2: 10000 })).toBeCloseTo(0.05, 10);
  });

  it("transitParkingBonus is zero outside the transit area even with spaces provided", () => {
    expect(transitParkingBonus({ additionalSpaces: 50, landAreaM2: 10000, withinTransitArea: false })).toBe(0);
  });

  it("transitParkingBonus scales 30m^2 per additional space inside the transit area", () => {
    expect(transitParkingBonus({ additionalSpaces: 10, landAreaM2: 10000, withinTransitArea: true })).toBeCloseTo(
      0.03,
      10,
    );
  });

  it("waterRetentionBonus is zero below baseline (baseline = landAreaM2/50 = 200 m^3 here)", () => {
    expect(waterRetentionBonus({ retentionM3: 1, landAreaM2: 10000 })).toBe(0);
  });

  it("waterRetentionBonus scales proportionally above baseline, clamped at 20%", () => {
    const landAreaM2 = 10000;
    const baselineM3 = landAreaM2 / 50; // 200
    expect(waterRetentionBonus({ retentionM3: baselineM3, landAreaM2 })).toBeCloseTo(0.05, 10);
    expect(waterRetentionBonus({ retentionM3: baselineM3 * 2, landAreaM2 })).toBeCloseTo(0.1, 10);
    expect(waterRetentionBonus({ retentionM3: baselineM3 * 10, landAreaM2 })).toBe(0.2);
  });

  it("greenBuildingBonus returns the exact flat tier values", () => {
    expect(greenBuildingBonus(1)).toBe(0.05);
    expect(greenBuildingBonus(2)).toBe(0.1);
    expect(greenBuildingBonus(3)).toBe(0.15);
    expect(greenBuildingBonus(4)).toBe(0.2);
    expect(greenBuildingBonus(null)).toBe(0);
  });
});

describe("finalFar — MR33 hard cap interaction", () => {
  it("never binds for a normal พ.3 building at base 7 with max +20% bonus (= 8.4 < 10)", () => {
    expect(finalFar({ totalBonus: 0.2, classification: "normal" })).toBeCloseTo(8.4, 10);
  });

  it("does not cap a normal-classified building even with a synthetic bonus that would exceed 10", () => {
    // normal classification never gets MR33's 10:1 cap — proves the cap is classification-gated
    expect(finalFar({ totalBonus: 10, classification: "normal" })).toBeCloseTo(77, 10);
  });

  it("clamps to 10:1 for highrise once base*(1+bonus) would exceed it", () => {
    expect(finalFar({ totalBonus: 10, classification: "highrise" })).toBe(10);
  });

  it("clamps to 10:1 for extra-large and both as well", () => {
    expect(finalFar({ totalBonus: 10, classification: "extra-large" })).toBe(10);
    expect(finalFar({ totalBonus: 10, classification: "both" })).toBe(10);
  });

  it("does not clamp a highrise building whose FAR is already under 10", () => {
    expect(finalFar({ totalBonus: 0, classification: "highrise" })).toBe(7);
  });
});

describe("evaluateFar", () => {
  it("passes when actual FAR is at or below the final cap", () => {
    const check = evaluateFar({ actualGfaM2: 70000, landAreaM2: 10000, farFinal: 7 });
    expect(check.status).toBe("PASS");
    expect(check.actual).toBe(7);
  });

  it("fails when actual FAR exceeds the final cap", () => {
    const check = evaluateFar({ actualGfaM2: 70001, landAreaM2: 10000, farFinal: 7 });
    expect(check.status).toBe("FAIL");
  });
});
