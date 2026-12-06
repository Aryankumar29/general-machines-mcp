import { describe, expect, it } from "vitest";
import { projectRing, toUtm47N, toWgs84, unprojectRing } from "../projection";

describe("projection", () => {
  it("round-trips a known Bangkok point to sub-centimeter accuracy", () => {
    const bangkok: [number, number] = [100.5018, 13.7563]; // central Bangkok, lng/lat
    const utm = toUtm47N(bangkok);
    const back = toWgs84(utm);

    // Sub-centimeter in degrees is a tiny fraction of 1e-7 deg (~1cm at the equator);
    // use meters instead by re-projecting back to UTM and comparing directly.
    const utm2 = toUtm47N(back);
    const errorMeters = Math.hypot(utm2[0] - utm[0], utm2[1] - utm[1]);
    expect(errorMeters).toBeLessThan(0.01);
  });

  it("produces plausible UTM47N meter coordinates for Bangkok", () => {
    const bangkok: [number, number] = [100.5018, 13.7563];
    const [x, y] = toUtm47N(bangkok);
    // UTM47N: Bangkok sits a few hundred km east of the zone's central meridian (99E),
    // and a few million meters north of the equator (northern hemisphere).
    expect(x).toBeGreaterThan(600000);
    expect(x).toBeLessThan(700000);
    expect(y).toBeGreaterThan(1500000);
    expect(y).toBeLessThan(1600000);
  });

  it("round-trips a ring of points", () => {
    const ring: [number, number][] = [
      [100.5, 13.75],
      [100.51, 13.75],
      [100.51, 13.76],
      [100.5, 13.76],
    ];
    const projected = projectRing(ring);
    const back = unprojectRing(projected);
    for (let i = 0; i < ring.length; i++) {
      expect(back[i][0]).toBeCloseTo(ring[i][0], 9);
      expect(back[i][1]).toBeCloseTo(ring[i][1], 9);
    }
  });
});
