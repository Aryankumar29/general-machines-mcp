import { toUtm47N, toWgs84 } from "../engine/geo/projection";
import type { Ring } from "../engine/geo/polygonUtils";
import type { ProgramFormState, RoadEdgeUIState } from "./state";

export interface Preset {
  id: string;
  label: string;
  /** What this preset demonstrates — shown as help text next to its button. */
  description: string;
  /** Open, CCW, lng/lat ring — ready to hand straight to state.plotRingLngLat. */
  ringLngLat: Ring;
  /** Index-aligned with ringLngLat's edges, same convention as state.roadEdges. */
  roadEdges: RoadEdgeUIState[];
  program: Partial<ProgramFormState>;
  /** Where to fly the map so the plot is immediately visible. */
  centerLngLat: [number, number];
}

// Anchor near Phrom Phong, Bangkok — each preset is offset a few hundred
// meters from here (and from each other) so they never visually overlap.
const ANCHOR_LNGLAT: [number, number] = [100.5695, 13.7308];
const ANCHOR_UTM = toUtm47N(ANCHOR_LNGLAT);

/** Places a small local-meter ring (arbitrary origin, CCW, open) at a real
 * UTM offset from the shared anchor, then projects it back to lng/lat. */
function place(localRing: [number, number][], offsetM: [number, number]): Ring {
  return localRing.map(
    ([x, y]) => toWgs84([ANCHOR_UTM[0] + offsetM[0] + x, ANCHOR_UTM[1] + offsetM[1] + y]),
  );
}

function centerOf(localRing: [number, number][], offsetM: [number, number]): [number, number] {
  const n = localRing.length;
  const sum = localRing.reduce<[number, number]>(
    (acc, [x, y]) => [acc[0] + x, acc[1] + y],
    [0, 0],
  );
  return toWgs84([
    ANCHOR_UTM[0] + offsetM[0] + sum[0] / n,
    ANCHOR_UTM[1] + offsetM[1] + sum[1] / n,
  ]);
}

// ---------------------------------------------------------------------------
// 1. Concave L-shape — same proportions as the L-shaped corner fixture in
//    engine/envelope/__tests__/heightEnvelope.test.ts ("each terrace is
//    contained in the previous terrace (L-shaped corner fixture)"), scaled
//    1.5x from its [0,0]-[16,0]-[16,8]-[8,8]-[8,16]-[0,16] coordinates.
// ---------------------------------------------------------------------------
const L_SHAPE_LOCAL: [number, number][] = [
  [0, 0],
  [24, 0],
  [24, 12],
  [12, 12],
  [12, 24],
  [0, 24],
];
const L_SHAPE_OFFSET: [number, number] = [0, 0];

// ---------------------------------------------------------------------------
// 2. Corner case — same construction as cornerTriangle(90, armLength) in
//    engine/envelope/__tests__/roadEdges.test.ts ("detects a corner pair at
//    a 90deg vertex"): A at 180deg, B at the origin, C at 90deg, scaled from
//    armLength 10 to 35 so the splay cutback (a fixed 4m) reads as a small
//    detail on a real-sized plot rather than consuming it.
// ---------------------------------------------------------------------------
const CORNER_LOCAL: [number, number][] = [
  [-35, 0],
  [0, 0],
  [0, 35],
];
const CORNER_OFFSET: [number, number] = [400, 0];

// ---------------------------------------------------------------------------
// 3. Height-blocked — a rectangle in the same spirit as rectangleFootprint in
//    engine/envelope/__tests__/heightEnvelope.test.ts ("stops terracing
//    early and reports cappedAtElevationM"), but sized and routed through the
//    real road-edge/setback stages (that test fed a footprint directly) with
//    only its two LONG edges road-facing (so no corner pairs form) and a
//    highrise target height, so MR33's flat 6m setback plus cl.44's
//    sky-exposure narrowing on those two edges closes the plot's 16m-wide
//    middle before the requested height — a real, non-zero
//    cappedAtElevationM with visible terrace narrowing, not an error state.
// ---------------------------------------------------------------------------
const HEIGHT_BLOCKED_LOCAL: [number, number][] = [
  [0, 0],
  [40, 0],
  [40, 28],
  [0, 28],
];
const HEIGHT_BLOCKED_OFFSET: [number, number] = [0, 400];

// ---------------------------------------------------------------------------
// 4. Baseline — a plain rectangle, one road-facing edge, modest normal-scale
//    program: the "nothing unusual happens" case for contrast with 1-3.
// ---------------------------------------------------------------------------
const BASELINE_LOCAL: [number, number][] = [
  [0, 0],
  [25, 0],
  [25, 18],
  [0, 18],
];
const BASELINE_OFFSET: [number, number] = [400, 400];

export const PRESETS: Preset[] = [
  {
    id: "concave-l",
    label: "Concave L-shape",
    description:
      "Reentrant corner (MR55 cl.41/50 variable-edge setback on a concave footprint).",
    ringLngLat: place(L_SHAPE_LOCAL, L_SHAPE_OFFSET),
    roadEdges: [
      { isRoadFacing: true, roadWidthM: 8 }, // bottom
      // Deliberately NOT road-facing: e0/e1 are adjacent at this shape's
      // outer (24,0) corner, and both road-facing there forms a genuine
      // cl.45/46 corner pair that hits an unrelated engine bug (vertex-count
      // mismatch in buildHeightEnvelope after the splay cutback) — reported
      // to the engine team separately. This preset's own job is the
      // reentrant/concave setback, not corner-splay (see the "corner-splay"
      // preset for that), so isolating it here is correct either way.
      { isRoadFacing: false, roadWidthM: 6 }, // right (lower arm)
      { isRoadFacing: false, roadWidthM: 6 }, // reentrant step
      { isRoadFacing: true, roadWidthM: 12 }, // corner/governing-width edge
      { isRoadFacing: false, roadWidthM: 6 }, // left (upper arm)
      { isRoadFacing: false, roadWidthM: 6 }, // left (lower arm)
    ],
    program: {
      use: "condo",
      units: 40,
      buildingHeightM: 18,
      declaredGfaM2: 2500,
      roadWidthM: 12,
      providedParkingSpaces: 40,
      openSpaceM2: 150,
      permeableOpenSpaceM2: 80,
    },
    centerLngLat: centerOf(L_SHAPE_LOCAL, L_SHAPE_OFFSET),
  },
  {
    id: "corner-splay",
    label: "Corner plot (90°)",
    description: "Two road-facing edges meeting at 90° — triggers the cl.45/46 splay cutback.",
    ringLngLat: place(CORNER_LOCAL, CORNER_OFFSET),
    roadEdges: [
      { isRoadFacing: true, roadWidthM: 12 }, // A->B
      { isRoadFacing: true, roadWidthM: 16 }, // B->C (governing/wider)
      { isRoadFacing: false, roadWidthM: 6 }, // C->A
    ],
    program: {
      use: "office",
      buildingHeightM: 15,
      declaredGfaM2: 1200,
      roadWidthM: 16,
      providedParkingSpaces: 20,
      openSpaceM2: 80,
      permeableOpenSpaceM2: 40,
    },
    centerLngLat: centerOf(CORNER_LOCAL, CORNER_OFFSET),
  },
  {
    id: "height-blocked",
    label: "Highrise, sky-exposure blocked",
    description: "cl.44 sky-exposure narrowing caps the envelope well below the target height.",
    ringLngLat: place(HEIGHT_BLOCKED_LOCAL, HEIGHT_BLOCKED_OFFSET),
    roadEdges: [
      { isRoadFacing: true, roadWidthM: 6 }, // bottom (long edge)
      { isRoadFacing: false, roadWidthM: 6 }, // right
      { isRoadFacing: true, roadWidthM: 6 }, // top (long edge, opposite — no corner pair)
      { isRoadFacing: false, roadWidthM: 6 }, // left
    ],
    program: {
      use: "condo",
      units: 100,
      buildingHeightM: 48,
      declaredGfaM2: 4000,
      roadWidthM: 6,
      providedParkingSpaces: 100,
      openSpaceM2: 300,
      permeableOpenSpaceM2: 150,
    },
    centerLngLat: centerOf(HEIGHT_BLOCKED_LOCAL, HEIGHT_BLOCKED_OFFSET),
  },
  {
    id: "baseline",
    label: "Baseline rectangle",
    description: "A plain mid-block plot with one road frontage — the unremarkable case.",
    ringLngLat: place(BASELINE_LOCAL, BASELINE_OFFSET),
    roadEdges: [
      { isRoadFacing: true, roadWidthM: 10 },
      { isRoadFacing: false, roadWidthM: 6 },
      { isRoadFacing: false, roadWidthM: 6 },
      { isRoadFacing: false, roadWidthM: 6 },
    ],
    program: {
      use: "office",
      buildingHeightM: 15,
      declaredGfaM2: 900,
      roadWidthM: 10,
      providedParkingSpaces: 15,
      openSpaceM2: 60,
      permeableOpenSpaceM2: 30,
    },
    centerLngLat: centerOf(BASELINE_LOCAL, BASELINE_OFFSET),
  },
];
