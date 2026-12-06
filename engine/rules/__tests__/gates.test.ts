import { describe, expect, it } from "vitest";
import { commercialGate, condoGate, hotelGate, officeGate } from "../gates";

describe("condoGate — boundary matrix", () => {
  it("N/A just under 5,000 m^2", () => {
    expect(condoGate({ gfaM2: 5000, roadWidthM: 1, transitDistanceM: null }).status).toBe("N/A");
  });

  it("tier1 just over 5,000 m^2: fails on narrow road, far from transit", () => {
    const c = condoGate({ gfaM2: 5000.01, roadWidthM: 15.99, transitDistanceM: 501 });
    expect(c.status).toBe("FAIL");
    expect(c.required).toBe(16);
  });

  it("tier1 just over 5,000 m^2: passes at exactly 16m road", () => {
    expect(condoGate({ gfaM2: 5000.01, roadWidthM: 16, transitDistanceM: null }).status).toBe("PASS");
  });

  it("tier1 just over 5,000 m^2: passes via transit at exactly 500m even on a narrow road", () => {
    expect(condoGate({ gfaM2: 5000.01, roadWidthM: 1, transitDistanceM: 500 }).status).toBe("PASS");
  });

  it("still tier1 at exactly 10,000 m^2 (not yet tier2)", () => {
    const c = condoGate({ gfaM2: 10000, roadWidthM: 16, transitDistanceM: null });
    expect(c.required).toBe(16);
    expect(c.status).toBe("PASS");
  });

  it("tier2 just over 10,000 m^2: requires the wider 30m road", () => {
    const c = condoGate({ gfaM2: 10000.01, roadWidthM: 16, transitDistanceM: null });
    expect(c.required).toBe(30);
    expect(c.status).toBe("FAIL");
  });

  it("tier2 just over 10,000 m^2: passes at exactly 30m road", () => {
    expect(condoGate({ gfaM2: 10000.01, roadWidthM: 30, transitDistanceM: null }).status).toBe("PASS");
  });
});

describe("commercialGate — boundary matrix (12m/30m tiers)", () => {
  it("N/A just under 5,000 m^2", () => {
    expect(commercialGate({ gfaM2: 5000, roadWidthM: 1, transitDistanceM: null }).status).toBe("N/A");
  });

  it("tier1 just over 5,000 m^2 requires 12m, not 16m", () => {
    const c = commercialGate({ gfaM2: 5000.01, roadWidthM: 11.99, transitDistanceM: null });
    expect(c.required).toBe(12);
    expect(c.status).toBe("FAIL");
  });

  it("tier1 passes at exactly 12m", () => {
    expect(commercialGate({ gfaM2: 5000.01, roadWidthM: 12, transitDistanceM: null }).status).toBe("PASS");
  });

  it("tier2 just over 10,000 m^2 requires 30m", () => {
    const c = commercialGate({ gfaM2: 10000.01, roadWidthM: 29.99, transitDistanceM: null });
    expect(c.required).toBe(30);
    expect(c.status).toBe("FAIL");
  });
});

describe("officeGate — boundary matrix (16m/30m tiers)", () => {
  it("N/A just under 5,000 m^2", () => {
    expect(officeGate({ gfaM2: 4999.99, roadWidthM: 1, transitDistanceM: null }).status).toBe("N/A");
  });

  it("tier1 just over 5,000 m^2 requires 16m", () => {
    expect(officeGate({ gfaM2: 5000.01, roadWidthM: 16, transitDistanceM: null }).status).toBe("PASS");
    expect(officeGate({ gfaM2: 5000.01, roadWidthM: 15.99, transitDistanceM: null }).status).toBe("FAIL");
  });

  it("tier2 just over 10,000 m^2 requires 30m", () => {
    expect(officeGate({ gfaM2: 10000.01, roadWidthM: 30, transitDistanceM: null }).status).toBe("PASS");
    expect(officeGate({ gfaM2: 10000.01, roadWidthM: 29.99, transitDistanceM: null }).status).toBe("FAIL");
  });
});

describe("hotelGate — single tier at 80 rooms", () => {
  it("N/A at exactly 80 rooms", () => {
    expect(hotelGate({ roomCount: 80, roadWidthM: 1, transitDistanceM: null }).status).toBe("N/A");
  });

  it("triggered just over 80 rooms, fails on a narrow road far from transit", () => {
    const c = hotelGate({ roomCount: 81, roadWidthM: 15.99, transitDistanceM: 501 });
    expect(c.status).toBe("FAIL");
    expect(c.required).toBe(16);
  });

  it("triggered just over 80 rooms, passes at exactly 16m road", () => {
    expect(hotelGate({ roomCount: 81, roadWidthM: 16, transitDistanceM: null }).status).toBe("PASS");
  });

  it("triggered just over 80 rooms, passes via transit at exactly 500m", () => {
    expect(hotelGate({ roomCount: 81, roadWidthM: 1, transitDistanceM: 500 }).status).toBe("PASS");
  });

  it("fails via transit just over 500m", () => {
    expect(hotelGate({ roomCount: 81, roadWidthM: 1, transitDistanceM: 500.01 }).status).toBe("FAIL");
  });
});
