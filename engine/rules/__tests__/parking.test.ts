import { describe, expect, it } from "vitest";
import {
  condoParkingRequired,
  evaluateParking,
  hotelParkingRequired,
  largeBuildingParkingRequired,
  officeParkingRequired,
  retailParkingRequired,
} from "../parking";

describe("condoParkingRequired", () => {
  it("1 space per unit", () => {
    expect(condoParkingRequired(42)).toBe(42);
  });
});

describe("officeParkingRequired / retailParkingRequired", () => {
  it("office rounds a fractional remainder up (cl.85)", () => {
    expect(officeParkingRequired(60)).toBe(1);
    expect(officeParkingRequired(61)).toBe(2);
  });

  it("retail is 1 per 20 m^2", () => {
    expect(retailParkingRequired(40)).toBe(2);
    expect(retailParkingRequired(41)).toBe(3);
  });
});

describe("hotelParkingRequired — tiered boundary matrix", () => {
  it("flat 10 spaces at or under 30 rooms, even for a tiny hotel", () => {
    expect(hotelParkingRequired(5)).toBe(10);
    expect(hotelParkingRequired(30)).toBe(10);
  });

  it("just over 30 rooms adds 1 space per 5 rooms", () => {
    expect(hotelParkingRequired(31)).toBe(11); // 10 + ceil(1/5)
    expect(hotelParkingRequired(35)).toBe(11); // 10 + ceil(5/5)
    expect(hotelParkingRequired(36)).toBe(12); // 10 + ceil(6/5)
  });

  it("exactly 100 rooms uses only the tier-1 formula", () => {
    // 10 + ceil((100-30)/5) = 10 + 14 = 24
    expect(hotelParkingRequired(100)).toBe(24);
  });

  it("just over 100 rooms adds 1 space per 10 rooms beyond the tier-1 baseline", () => {
    expect(hotelParkingRequired(101)).toBe(25); // 24 + ceil(1/10)
    expect(hotelParkingRequired(110)).toBe(25); // 24 + ceil(10/10)
    expect(hotelParkingRequired(111)).toBe(26); // 24 + ceil(11/10)
  });
});

describe("largeBuildingParkingRequired — whichever is greater", () => {
  it("uses the generic 1/120 rate when it exceeds the summed type rates", () => {
    expect(largeBuildingParkingRequired({ gfaM2: 12000, sumOfTypeRates: 50 })).toBe(100);
  });

  it("uses the summed type rates when they exceed the generic rate", () => {
    expect(largeBuildingParkingRequired({ gfaM2: 12000, sumOfTypeRates: 150 })).toBe(150);
  });
});

describe("evaluateParking", () => {
  it("passes when provided spaces meet or exceed required", () => {
    expect(evaluateParking({ requiredSpaces: 10, providedSpaces: 10 }).status).toBe("PASS");
  });

  it("fails when provided spaces fall short", () => {
    expect(evaluateParking({ requiredSpaces: 10, providedSpaces: 9 }).status).toBe("FAIL");
  });
});
