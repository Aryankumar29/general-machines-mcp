import { describe, expect, it } from "vitest";
import { classifyScale, mr33OverridesApply } from "../classification";

describe("classifyScale", () => {
  it("is normal below both thresholds", () => {
    expect(classifyScale({ heightM: 22.99, gfaOrLargestFloorM2: 9999 })).toBe("normal");
  });

  it("is highrise exactly at 23m, just under GFA threshold", () => {
    expect(classifyScale({ heightM: 23, gfaOrLargestFloorM2: 9999 })).toBe("highrise");
  });

  it("is not highrise just under 23m", () => {
    expect(classifyScale({ heightM: 22.999, gfaOrLargestFloorM2: 0 })).toBe("normal");
  });

  it("is extra-large exactly at 10,000 m^2, below height threshold", () => {
    expect(classifyScale({ heightM: 10, gfaOrLargestFloorM2: 10000 })).toBe("extra-large");
  });

  it("is not extra-large just under 10,000 m^2", () => {
    expect(classifyScale({ heightM: 0, gfaOrLargestFloorM2: 9999.99 })).toBe("normal");
  });

  it("is both when height and GFA thresholds are both met", () => {
    expect(classifyScale({ heightM: 30, gfaOrLargestFloorM2: 15000 })).toBe("both");
  });

  it("mr33OverridesApply is false only for normal", () => {
    expect(mr33OverridesApply("normal")).toBe(false);
    expect(mr33OverridesApply("highrise")).toBe(true);
    expect(mr33OverridesApply("extra-large")).toBe(true);
    expect(mr33OverridesApply("both")).toBe(true);
  });
});
