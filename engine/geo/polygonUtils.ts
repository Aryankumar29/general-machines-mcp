export type Ring = [number, number][];

export interface RingEdge {
  from: [number, number];
  to: [number, number];
  length: number;
}

/** Returns true if the ring's first and last points coincide (within eps). */
function isClosed(ring: Ring, eps = 1e-9): boolean {
  if (ring.length < 2) return false;
  const first = ring[0];
  const last = ring[ring.length - 1];
  return Math.abs(first[0] - last[0]) < eps && Math.abs(first[1] - last[1]) < eps;
}

/** Returns a ring with the first point duplicated at the end, if not already closed. */
export function ensureClosedRing(ring: Ring): Ring {
  if (ring.length === 0) return ring;
  if (isClosed(ring)) return ring;
  return [...ring, ring[0]];
}

/** Returns an open ring (no duplicated closing point), stripping one if present. */
export function ensureOpenRing(ring: Ring): Ring {
  if (ring.length > 1 && isClosed(ring)) return ring.slice(0, -1);
  return ring;
}

/**
 * Signed area in meters^2 using the shoelace formula, on an open or closed ring
 * (a duplicated closing point contributes zero and is harmless either way).
 * Positive = counter-clockwise (CCW), negative = clockwise (CW).
 */
export function ringArea(ring: Ring): number {
  const r = ensureOpenRing(ring);
  const n = r.length;
  if (n < 3) return 0;
  let sum = 0;
  for (let i = 0; i < n; i++) {
    const [x1, y1] = r[i];
    const [x2, y2] = r[(i + 1) % n];
    sum += x1 * y2 - x2 * y1;
  }
  return sum / 2;
}

/** Reverses the ring if it is not already counter-clockwise (signed area > 0). */
export function ensureCCW(ring: Ring): Ring {
  const open = ensureOpenRing(ring);
  if (ringArea(open) < 0) {
    return ensureClosedRing([...open].reverse());
  }
  return ensureClosedRing(open);
}

/** Reverses the ring if it is not already clockwise (signed area < 0). */
export function ensureCW(ring: Ring): Ring {
  const open = ensureOpenRing(ring);
  if (ringArea(open) > 0) {
    return ensureClosedRing([...open].reverse());
  }
  return ensureClosedRing(open);
}

/**
 * Edges of the ring, wrapping from the last vertex back to the first.
 * Accepts either an open or closed ring; the duplicated closing point (if any)
 * is stripped first so it does not produce a spurious zero-length edge.
 */
export function ringEdges(ring: Ring): RingEdge[] {
  const r = ensureOpenRing(ring);
  const n = r.length;
  const edges: RingEdge[] = [];
  for (let i = 0; i < n; i++) {
    const from = r[i];
    const to = r[(i + 1) % n];
    const length = Math.hypot(to[0] - from[0], to[1] - from[1]);
    edges.push({ from, to, length });
  }
  return edges;
}

/**
 * Interior angle at vertex i, in degrees, assuming the ring is wound CCW
 * (callers should ensureCCW first; a CW ring yields the exterior angle instead).
 * Range is (0, 360): < 180 is a convex (left-turning) vertex, > 180 is reflex (concave).
 */
export function interiorAngleAtVertex(ring: Ring, i: number): number {
  const r = ensureOpenRing(ring);
  const n = r.length;
  if (n < 3) throw new Error("interiorAngleAtVertex: ring must have at least 3 vertices");
  const prev = r[(i - 1 + n) % n];
  const curr = r[i % n];
  const next = r[(i + 1) % n];

  const v1x = prev[0] - curr[0];
  const v1y = prev[1] - curr[1];
  const v2x = next[0] - curr[0];
  const v2y = next[1] - curr[1];

  const cross = v1x * v2y - v1y * v2x;
  const dot = v1x * v2x + v1y * v2y;
  // Angle from v1 to v2, measured turning clockwise (negative of the standard CCW atan2),
  // which for a CCW-wound polygon gives the interior angle at curr directly in (0, 360).
  let angle = Math.atan2(-cross, dot) * (180 / Math.PI);
  if (angle < 0) angle += 360;
  return angle;
}
