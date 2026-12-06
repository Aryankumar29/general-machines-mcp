import { describe, expect, it } from "vitest";
import { floorToCeilingCheck, ventilationCheck } from "../roomLevel";

describe("ventilationCheck", () => {
  it("passes via the mechanical alternative regardless of opening area", () => {
    const check = ventilationCheck({ openingAreaM2: 0, roomFloorAreaM2: 100, usesMechanicalVentilation: true });
    expect(check.status).toBe("PASS");
    expect(check.confidence).toBe("confirmed");
  });

  it("passes at exactly 10% natural opening", () => {
    expect(
      ventilationCheck({ openingAreaM2: 10, roomFloorAreaM2: 100, usesMechanicalVentilation: false }).status,
    ).toBe("PASS");
  });

  it("fails just under 10% natural opening", () => {
    expect(
      ventilationCheck({ openingAreaM2: 9.99, roomFloorAreaM2: 100, usesMechanicalVentilation: false }).status,
    ).toBe("FAIL");
  });
});

describe("floorToCeilingCheck", () => {
  it("requires 2.6m for residential", () => {
    expect(floorToCeilingCheck({ heightM: 2.6, use: "residential" }).status).toBe("PASS");
    expect(floorToCeilingCheck({ heightM: 2.59, use: "residential" }).status).toBe("FAIL");
  });

  it("requires 3.0m for office", () => {
    expect(floorToCeilingCheck({ heightM: 3.0, use: "office" }).status).toBe("PASS");
    expect(floorToCeilingCheck({ heightM: 2.99, use: "office" }).status).toBe("FAIL");
  });

  it("requires 3.5m for retail, and marks every check confirmed", () => {
    const check = floorToCeilingCheck({ heightM: 3.5, use: "retail" });
    expect(check.status).toBe("PASS");
    expect(check.confidence).toBe("confirmed");
  });
});
