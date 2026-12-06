import { describe, expect, it } from "vitest";
import { frontSetbackDistance, sideRearWallOpeningSetback } from "../setback";

describe("frontSetbackDistance", () => {
  it("tier1: road just under 6m -> 3m from centerline", () => {
    const r = frontSetbackDistance(5.99);
    expect(r).toEqual({ requiredDistanceM: 3, measuredFrom: "centerline", clauseRef: "MR55 cl.41(1)" });
  });

  it("tier2: road exactly 6m -> 6m from centerline (not tier1)", () => {
    const r = frontSetbackDistance(6);
    expect(r).toEqual({ requiredDistanceM: 6, measuredFrom: "centerline", clauseRef: "MR55 cl.41(2)" });
  });

  it("tier2: road just under 10m -> 6m from centerline", () => {
    const r = frontSetbackDistance(9.99);
    expect(r.requiredDistanceM).toBe(6);
    expect(r.measuredFrom).toBe("centerline");
  });

  it("tier3: road exactly 10m -> 1/10 of width from boundary (1m)", () => {
    const r = frontSetbackDistance(10);
    expect(r).toEqual({ requiredDistanceM: 1, measuredFrom: "boundary", clauseRef: "MR55 cl.41(3)" });
  });

  it("tier3: road exactly 20m -> 1/10 of width from boundary (2m)", () => {
    const r = frontSetbackDistance(20);
    expect(r.requiredDistanceM).toBe(2);
    expect(r.measuredFrom).toBe("boundary");
  });

  it("tier4: road just over 20m -> flat 2m from boundary", () => {
    const r = frontSetbackDistance(20.01);
    expect(r).toEqual({ requiredDistanceM: 2, measuredFrom: "boundary", clauseRef: "MR55 cl.41(4)" });
  });

  it("tier3/tier4 boundary is continuous at 20m (both give 2m)", () => {
    expect(frontSetbackDistance(20).requiredDistanceM).toBeCloseTo(frontSetbackDistance(20.0001).requiredDistanceM, 3);
  });
});

describe("sideRearWallOpeningSetback", () => {
  it("<=9m tall -> 2m", () => {
    const r = sideRearWallOpeningSetback(9);
    expect(r).toEqual({ applicable: true, requiredDistanceM: 2, clauseRef: "MR55 cl.50(1)" });
  });

  it("just over 9m -> 3m", () => {
    const r = sideRearWallOpeningSetback(9.01);
    expect(r).toEqual({ applicable: true, requiredDistanceM: 3, clauseRef: "MR55 cl.50(2)" });
  });

  it("just under 23m -> still 3m", () => {
    const r = sideRearWallOpeningSetback(22.99);
    expect(r).toEqual({ applicable: true, requiredDistanceM: 3, clauseRef: "MR55 cl.50(2)" });
  });

  it("exactly 23m -> not applicable (MR33's job)", () => {
    const r = sideRearWallOpeningSetback(23);
    expect(r.applicable).toBe(false);
  });

  it("well over 23m -> not applicable", () => {
    const r = sideRearWallOpeningSetback(50);
    expect(r.applicable).toBe(false);
  });
});
