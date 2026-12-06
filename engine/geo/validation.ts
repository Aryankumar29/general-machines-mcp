import { kinks } from "@turf/turf";
import { ensureClosedRing, type Ring } from "./polygonUtils";

export type ValidationResult =
  | { valid: true }
  | { valid: false; selfIntersections: [number, number][] };

export class PolygonValidationError extends Error {
  readonly selfIntersections: [number, number][];

  constructor(selfIntersections: [number, number][]) {
    super(
      `Polygon is self-intersecting at ${selfIntersections.length} point(s): ` +
        selfIntersections.map((p) => `(${p[0]}, ${p[1]})`).join(", "),
    );
    this.name = "PolygonValidationError";
    this.selfIntersections = selfIntersections;
  }
}

/**
 * Checks a ring for self-intersections via @turf/kinks. Must be called before any
 * offset operation anywhere in the pipeline — offsetting a self-intersecting polygon
 * produces meaningless results, so callers must reject here rather than let it
 * silently flow into offsetPolygonVariableEdges.
 *
 * Geometrically unit-agnostic: works the same on raw lng/lat or projected meters.
 */
export function validatePolygon(ring: Ring): ValidationResult {
  if (ring.length < 3) {
    return { valid: false, selfIntersections: [] };
  }

  const closed = ensureClosedRing(ring);
  const feature = {
    type: "Feature" as const,
    properties: {},
    geometry: {
      type: "Polygon" as const,
      coordinates: [closed],
    },
  };

  const result = kinks(feature);
  if (result.features.length === 0) {
    return { valid: true };
  }

  const selfIntersections: [number, number][] = result.features.map((f) => {
    const [x, y] = f.geometry.coordinates;
    return [x, y];
  });
  return { valid: false, selfIntersections };
}

/** Same check as validatePolygon, but throws PolygonValidationError on failure. */
export function validatePolygonOrThrow(ring: Ring): void {
  const result = validatePolygon(ring);
  if (!result.valid) {
    throw new PolygonValidationError(result.selfIntersections);
  }
}
