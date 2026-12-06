import { describe, expect, it } from "vitest";
import { evaluateOrdinanceLevelOpenSpace, evaluatePlanLevelOpenSpace } from "../openSpace";

describe("evaluatePlanLevelOpenSpace", () => {
  it("passes both the ratio and permeability sub-checks when inputs clear 4.5%/50%", () => {
    const [ratioCheck, permeableCheck] = evaluatePlanLevelOpenSpace({
      openSpaceM2: 4500,
      permeableOpenSpaceM2: 2250,
      totalFloorAreaM2: 100000,
    });
    expect(ratioCheck.status).toBe("PASS");
    expect(permeableCheck.status).toBe("PASS");
  });

  it("fails the ratio sub-check when open space is under 4.5% of total floor area", () => {
    const [ratioCheck] = evaluatePlanLevelOpenSpace({
      openSpaceM2: 100,
      permeableOpenSpaceM2: 100,
      totalFloorAreaM2: 100000,
    });
    expect(ratioCheck.status).toBe("FAIL");
  });
});

describe("evaluateOrdinanceLevelOpenSpace", () => {
  it("uses 10% for commercial use", () => {
    const check = evaluateOrdinanceLevelOpenSpace({
      openSpaceM2: 1000,
      largestFloorAreaM2: 10000,
      usesResidential: false,
    });
    expect(check.required).toBe(0.1);
    expect(check.status).toBe("PASS");
  });

  it("uses 30% for residential use", () => {
    const check = evaluateOrdinanceLevelOpenSpace({
      openSpaceM2: 2999,
      largestFloorAreaM2: 10000,
      usesResidential: true,
    });
    expect(check.required).toBe(0.3);
    expect(check.status).toBe("FAIL");
  });
});

describe("plan-level vs ordinance-level — genuine independence (never OR'd or averaged)", () => {
  it("scenario A: passes plan-level, fails ordinance-level (single-floor building)", () => {
    // One floor: total floor area == largest floor area == 10,000 m^2.
    // 6% open space clears the 4.5% plan-level bar but misses the 10% ordinance bar.
    const openSpaceM2 = 600;
    const [planRatio, planPermeable] = evaluatePlanLevelOpenSpace({
      openSpaceM2,
      permeableOpenSpaceM2: 300,
      totalFloorAreaM2: 10000,
    });
    const ordinance = evaluateOrdinanceLevelOpenSpace({
      openSpaceM2,
      largestFloorAreaM2: 10000,
      usesResidential: false,
    });

    expect(planRatio.status).toBe("PASS");
    expect(planPermeable.status).toBe("PASS");
    expect(ordinance.status).toBe("FAIL");
  });

  it("scenario B: fails plan-level, passes ordinance-level (many-floor building)", () => {
    // 50 floors of 1,000 m^2 each -> total floor area 50,000 m^2, largest floor 1,000 m^2.
    // 150 m^2 open space is 15% of one floor (passes ordinance's 10%) but only 0.3% of
    // the 50,000 m^2 total (fails plan-level's 4.5%).
    const openSpaceM2 = 150;
    const [planRatio] = evaluatePlanLevelOpenSpace({
      openSpaceM2,
      permeableOpenSpaceM2: 150,
      totalFloorAreaM2: 50000,
    });
    const ordinance = evaluateOrdinanceLevelOpenSpace({
      openSpaceM2,
      largestFloorAreaM2: 1000,
      usesResidential: false,
    });

    expect(planRatio.status).toBe("FAIL");
    expect(ordinance.status).toBe("PASS");
  });
});
