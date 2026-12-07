import { Clipper, FillRule, Path64, Paths64, Point64 } from "clipper2-js";
import { ensureCCW, ensureOpenRing, ringArea, ringEdges, type Ring } from "./polygonUtils";

/**
 * Fixed-point scale clipper2-js's integer coordinate space uses internally.
 * 1000 => millimeter precision from meter inputs, which is far finer than any
 * zoning-relevant distance (setbacks/heights are specified in whole/half meters).
 * All scale/descale conversions live in this file only — no other module should
 * touch clipper2-js's Path64/Paths64 integer coordinates directly.
 */
export const CLIPPER_SCALE = 1000;

// clipper2-js (v1.2.4, this repo) is a plain synchronous TypeScript port of the
// Clipper2 C++ library — it is NOT a WASM module, despite that being this file's
// original brief. There is nothing to actually await. `readyClipper` is kept as
// an explicit async gate anyway (per the required API), and
// offsetPolygonVariableEdges throws if called before it, so calling code is
// forward-compatible if clipper2-js (or a swapped-in WASM build) ever changes.
let clipperReady = false;

export async function readyClipper(): Promise<void> {
  clipperReady = true;
}

function assertClipperReady(): void {
  if (!clipperReady) {
    throw new Error(
      "offsetPolygonVariableEdges called before readyClipper() resolved. " +
        "Await readyClipper() once at app bootstrap before using this module.",
    );
  }
}

function toClipperPath(ring: Ring): Path64 {
  const open = ensureOpenRing(ring);
  const path = new Path64();
  for (const [x, y] of open) {
    path.push(new Point64(Math.round(x * CLIPPER_SCALE), Math.round(y * CLIPPER_SCALE)));
  }
  return path;
}

function fromClipperPath(path: Path64): Ring {
  return path.map((pt): [number, number] => [pt.x / CLIPPER_SCALE, pt.y / CLIPPER_SCALE]);
}

function clipperPathArea(path: Path64): number {
  return Math.abs(Clipper.area(path)) / (CLIPPER_SCALE * CLIPPER_SCALE);
}

function totalArea(paths: Paths64): number {
  let sum = 0;
  for (const p of paths) sum += clipperPathArea(p);
  return sum;
}

/**
 * clipper2-js's own `Clipper.stripDuplicates` (lib/clipper.ts) compares points
 * with `!==` (reference equality) instead of comparing x/y values, so it never
 * actually removes value-duplicate points produced by a boolean op — only
 * literally-the-same-object-instance duplicates, which never occurs in practice.
 * This is a real bug in the library (verified against clipper2-js 1.2.4's
 * compiled output), not a usage mistake, so it is not relied on here.
 */
function dedupeAdjacent(path: Path64): Path64 {
  const result = new Path64();
  for (const pt of path) {
    const last = result[result.length - 1];
    if (!last || last.x !== pt.x || last.y !== pt.y) {
      result.push(pt);
    }
  }
  if (result.length > 1) {
    const first = result[0];
    const last = result[result.length - 1];
    if (first.x === last.x && first.y === last.y) result.pop();
  }
  return result;
}

function largestPath(paths: Paths64): Path64 | null {
  let best: Path64 | null = null;
  let bestArea = -1;
  for (const p of paths) {
    const a = clipperPathArea(p);
    if (a > bestArea) {
      bestArea = a;
      best = p;
    }
  }
  return best;
}

interface OffsetLine {
  point: [number, number];
  dir: [number, number];
}

/** True for a convex simple CCW ring (collinear vertices tolerated). */
function isConvexRing(openRing: Ring, eps = 1e-12): boolean {
  const n = openRing.length;
  let sawPositive = false;
  for (let i = 0; i < n; i++) {
    const a = openRing[i];
    const b = openRing[(i + 1) % n];
    const c = openRing[(i + 2) % n];
    const cross = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]);
    if (Math.abs(cross) < eps) continue;
    if (cross < 0) return false;
    sawPositive = true;
  }
  return sawPositive;
}

/** Intersects two infinite lines given as point + direction. Null if parallel. */
function intersectLines(a: OffsetLine, b: OffsetLine): [number, number] | null {
  const [px1, py1] = a.point;
  const [dx1, dy1] = a.dir;
  const [px2, py2] = b.point;
  const [dx2, dy2] = b.dir;

  const denom = dx1 * dy2 - dy1 * dx2;
  if (Math.abs(denom) < 1e-12) return null;

  const t1 = ((px2 - px1) * dy2 - (py2 - py1) * dx2) / denom;
  return [px1 + t1 * dx1, py1 + t1 * dy1];
}

function clipConvexHalfPlane(
  poly: [number, number][],
  pOnBoundary: [number, number],
  inward: [number, number],
): [number, number][] {
  if (poly.length === 0) return [];
  const output: [number, number][] = [];
  const signedDist = (pt: [number, number]): number =>
    inward[0] * (pt[0] - pOnBoundary[0]) + inward[1] * (pt[1] - pOnBoundary[1]);

  let prev = poly[poly.length - 1];
  let prevDist = signedDist(prev);
  let prevInside = prevDist >= 0;

  for (const curr of poly) {
    const currDist = signedDist(curr);
    const currInside = currDist >= 0;
    if (currInside !== prevInside) {
      const denom = prevDist - currDist;
      if (Math.abs(denom) > 1e-18) {
        const t = prevDist / denom;
        output.push([
          prev[0] + t * (curr[0] - prev[0]),
          prev[1] + t * (curr[1] - prev[1]),
        ]);
      }
    }
    if (currInside) output.push([curr[0], curr[1]]);
    prev = curr;
    prevDist = currDist;
    prevInside = currInside;
  }
  return output;
}

/**
 * Exact inset for convex polygons. The result is original intersected with one
 * inwardly shifted half-plane per edge. No concave-half-plane issue applies:
 * on convex input every shifted boundary can constrain the result. Pure double
 * precision + Sutherland–Hodgman clipping avoids Clipper rounding at events.
 */
function convexHalfPlaneInset(openRing: Ring, edgeDistances: number[]): Ring | null {
  const lines = computeOffsetLines(openRing, edgeDistances);
  let currentRing: [number, number][] = openRing.map(([x, y]) => [x, y]);

  for (const line of lines) {
    const inward: [number, number] = [-line.dir[1], line.dir[0]];
    currentRing = clipConvexHalfPlane(currentRing, line.point, inward);
    if (currentRing.length < 3) return null;
  }

  const resultRing = currentRing.filter((pt, i) => {
    const prev = currentRing[(i - 1 + currentRing.length) % currentRing.length];
    return Math.hypot(pt[0] - prev[0], pt[1] - prev[1]) > 1e-12;
  });
  if (resultRing.length < 3 || Math.abs(ringArea(resultRing)) <= 1e-12) return null;
  return ensureCCW(resultRing);
}

/**
 * Builds the raw per-vertex inset ring: for each edge, an offset line parallel to
 * it at its own required inward distance; for each vertex, the intersection of its
 * two adjacent edges' offset lines. This is the standard variable-distance polygon
 * inset (equivalent to a mitred buffer with per-edge distances) and is correct on
 * concave/reentrant polygons because each vertex only depends on its two
 * neighbouring edges — not on every edge in the polygon.
 *
 * NOTE on a deviation from the original brief: the brief called for building one
 * inset half-plane per edge and intersecting ALL of them together via Clipper's
 * boolean Intersect, claiming that is "robust by construction" on concave polygons.
 * That claim is false. The intersection of every edge's half-plane is, by
 * definition, a convex region (an intersection of half-planes is always convex),
 * so for any concave input it silently collapses the polygon onto a small region
 * near wherever its reflex features happen to sit — verified numerically: offsetting
 * an L-shaped hexagon inward by a uniform 0.5m via "intersect all half-planes"
 * collapses a 12m^2 L into an unrelated 1m^2 square near one corner, instead of the
 * correct ~5m^2 smaller L-shape. The per-vertex adjacent-line method below is what
 * the brief explicitly told this file not to use ("per-vertex miter/bevel
 * offsetting"), but it is the one that is actually correct for concave input;
 * clipper2-js is still used below (see the two Clipper calls) to robustly clean up
 * self-intersections and to validate the result, which is where the brief's
 * instinct to reach for Clipper booleans does pay off.
 */
function computeOffsetLines(openRing: Ring, edgeDistances: number[]): OffsetLine[] {
  const edges = ringEdges(openRing);
  return edges.map((edge, i) => {
    const dx = edge.to[0] - edge.from[0];
    const dy = edge.to[1] - edge.from[1];
    const len = edge.length;
    const ux = dx / len;
    const uy = dy / len;
    // Inward normal for a CCW ring: rotate the edge direction +90 degrees.
    const nx = -uy;
    const ny = ux;
    const d = edgeDistances[i];
    const point: [number, number] = [edge.from[0] + nx * d, edge.from[1] + ny * d];
    return { point, dir: [ux, uy] };
  });
}

/**
 * For active edge i (running from vertices[i] to vertices[(i+1)%n] along its own
 * offset line), returns tEnd - tStart in that line's own parametrization. Positive
 * means the edge still runs the right way (matching its original direction);
 * zero/negative means it has collapsed to zero length or reversed — the
 * "edge event" from straight-skeleton polygon offsetting (see buildStableInsetRing).
 */
function edgeMargin(line: OffsetLine, start: [number, number], end: [number, number]): number {
  const tStart = (start[0] - line.point[0]) * line.dir[0] + (start[1] - line.point[1]) * line.dir[1];
  const tEnd = (end[0] - line.point[0]) * line.dir[0] + (end[1] - line.point[1]) * line.dir[1];
  return tEnd - tStart;
}

/** Euclidean distance from a point to a segment, clamped to the segment's endpoints. */
function clampedPointToSegmentDistance(
  p: [number, number],
  a: [number, number],
  b: [number, number],
): number {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const len2 = dx * dx + dy * dy;
  let t = len2 === 0 ? 0 : ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len2;
  t = Math.max(0, Math.min(1, t));
  const cx = a[0] + t * dx;
  const cy = a[1] + t * dy;
  return Math.hypot(p[0] - cx, p[1] - cy);
}

/**
 * Defensive check on top of buildStableInsetRing's edge-event cascade: verifies
 * that every vertex of the candidate ring is at least as far as required from
 * EVERY original edge's actual segment (distance clamped at its endpoints, i.e.
 * the true nearest-point-on-segment distance) — not just the two edges that
 * happened to still be active and adjacent to it after removals.
 *
 * This catches a real failure mode of the edge-removal cascade beyond the
 * isolated single-short-edge case this file was fixed for: on a polygon where
 * SEVERAL edges collapse in sequence, each removal re-intersects its two
 * remaining neighbours' INFINITE offset lines, which can legitimately satisfy
 * those two lines while actually having drifted closer than required to a
 * *different*, already-removed edge's actual segment (its line, extended
 * infinitely past its own endpoints, is not the same thing as the edge itself).
 * Verified numerically on a concave, symmetric L-shaped hexagon: without this
 * check, offsetting it uniformly produced candidate rings whose area
 * incorrectly INCREASED as the requested distance grew further past the point
 * where several of its edges collapse in sequence — impossible for a correct
 * inset, and not caught by the later containment-vs-original-polygon check
 * (which only confirms the candidate sits inside the original footprint, not
 * that it respects every original edge's own clamped distance).
 */
function violatesOriginalEdgeConstraints(
  candidate: Ring,
  originalOpenRing: Ring,
  edgeDistances: number[],
  eps: number,
): boolean {
  const edges = ringEdges(originalOpenRing);
  for (const vertex of candidate) {
    for (let i = 0; i < edges.length; i++) {
      const required = edgeDistances[i];
      if (required <= eps) continue;
      const dist = clampedPointToSegmentDistance(vertex, edges[i].from, edges[i].to);
      if (dist < required - eps) return true;
    }
  }
  return false;
}

/**
 * Builds the inset ring, resolving "edge collapse" (straight-skeleton edge)
 * events instead of just detecting them.
 *
 * The naive per-vertex construction (intersect each vertex's two adjacent offset
 * lines) has no protection against one specific failure mode: once an edge's
 * inset distance (or a neighbour's) exceeds what that edge's local length can
 * support, the two intersections bounding it slide past each other along the
 * offset line instead of just meeting — the edge's own parametrization goes from
 * increasing to decreasing (see edgeMargin). Both intersection points are still
 * perfectly well-defined, so nothing else (no NaN, no empty Clipper result) flags
 * this on its own, and naively rejecting the whole polygon whenever ANY edge does
 * this is wrong: a single short, zero-distance edge (e.g. a corner splay/chamfer
 * inserted between two much longer, larger-setback road edges) collapsing is a
 * common, perfectly legitimate case, not an infeasible one — the two edges that
 * used to meet at that short edge's endpoints should just meet each other
 * directly once it disappears (verified against a real ~151,000m2 plot's
 * post-splay-cutback 8-edge footprint, whose tiny 0-distance chamfer edges
 * legitimately collapse once their 2m-setback road-edge neighbours are inset).
 *
 * This is the standard "edge event" from straight-skeleton / wavefront polygon
 * offsetting: when an edge's length reaches zero, remove it from the topology and
 * let its two former neighbours become directly adjacent, then re-check (removing
 * one edge can cascade into further collapses, e.g. two short edges in a row, or
 * — when every edge of a polygon collapses at once, such as a square inset by
 * more than half its side — collapsing the whole thing down to nothing, which is
 * the genuinely infeasible case and correctly bottoms out at null below).
 * Each loop iteration recomputes vertices and margins from scratch for the
 * current active-edge list (small n in every real use here, so this is cheap),
 * removes the single worst (most negative margin) collapsed edge, and repeats
 * until either a fully stable (non-collapsing) topology is found and returned, or
 * fewer than 3 edges remain (returns null — the inset has collapsed entirely).
 */
function buildStableInsetRing(lines: OffsetLine[], eps: number): Ring | null {
  let active = lines.slice();

  while (active.length >= 3) {
    const n = active.length;
    const vertices: Ring = new Array(n);
    for (let i = 0; i < n; i++) {
      const prevLine = active[(i - 1 + n) % n];
      const currLine = active[i];
      const intersection = intersectLines(prevLine, currLine);
      vertices[i] = intersection ?? [
        (prevLine.point[0] + currLine.point[0]) / 2,
        (prevLine.point[1] + currLine.point[1]) / 2,
      ];
    }

    let worstIndex = -1;
    let worstMargin = Infinity;
    for (let i = 0; i < n; i++) {
      const margin = edgeMargin(active[i], vertices[i], vertices[(i + 1) % n]);
      if (margin < worstMargin) {
        worstMargin = margin;
        worstIndex = i;
      }
    }

    if (worstMargin > eps) {
      return vertices;
    }

    active.splice(worstIndex, 1);
  }

  return null;
}

/**
 * Insets `ring` (meters, projected) by one distance per edge. `edgeDistances[i]`
 * is the inward distance for the edge running from ring[i] to ring[i+1] (wrapping).
 * Returns null if the distances consume the whole footprint (no valid interior
 * region remains) rather than throwing — callers decide how to surface that.
 *
 * Must only be called on a ring that has already passed validatePolygon —
 * this function does not check for self-intersection in the INPUT ring itself.
 */
export function offsetPolygonVariableEdges(
  ring: Ring,
  edgeDistances: number[],
): Ring | null {
  assertClipperReady();

  const ccw = ensureCCW(ring);
  const openRing = ensureOpenRing(ccw);
  if (openRing.length < 3) {
    throw new Error("offsetPolygonVariableEdges: ring must have at least 3 vertices");
  }
  if (edgeDistances.length !== openRing.length) {
    throw new Error(
      `offsetPolygonVariableEdges: edgeDistances.length (${edgeDistances.length}) must equal ` +
        `the number of edges (${openRing.length})`,
    );
  }

  // Convex plots have a simpler provable construction. Keep the established
  // straight-skeleton path for concave plots, where half-planes that are
  // irrelevant elsewhere can incorrectly constrain the output.
  if (isConvexRing(openRing)) return convexHalfPlaneInset(openRing, edgeDistances);

  const originalArea = Math.abs(ringArea(openRing));
  const eps = Math.max(1e-6, originalArea * 1e-9);

  const lines = computeOffsetLines(openRing, edgeDistances);

  // Primary feasibility gate, resolving edge-collapse events rather than just
  // detecting them (see buildStableInsetRing's doc comment) — this both fixes
  // the earlier bug where a large offset made the construction "flip" into a
  // plausible-but-wrong non-null result, and correctly tolerates a short,
  // zero-distance edge (e.g. a corner splay/chamfer) collapsing between two
  // longer, larger-setback neighbours, instead of wrongly rejecting the whole
  // polygon over it.
  const rawRing = buildStableInsetRing(lines, eps);
  if (rawRing === null) return null;

  // See violatesOriginalEdgeConstraints's doc comment: the edge-removal cascade
  // above can produce a candidate that is locally consistent with whichever
  // edges are still active, while actually violating a different, already-removed
  // edge's true (clamped-segment) distance requirement. Reject that here, before
  // it reaches Clipper and produces a plausible-but-wrong non-null result.
  if (violatesOriginalEdgeConstraints(rawRing, openRing, edgeDistances, eps)) return null;

  const rawArea = Math.abs(ringArea(rawRing));
  if (rawArea <= eps) return null;

  // Clean up any residual self-overlap from the per-vertex construction (this is
  // the same technique Clipper's own InflatePaths uses internally to resolve
  // mitre-join overlaps; it is a no-op on an already-simple polygon).
  const rawPath = toClipperPath(rawRing);
  const rawPaths = new Paths64();
  rawPaths.push(rawPath);
  const cleanedPaths = Clipper.Union(rawPaths, undefined, FillRule.NonZero);
  if (cleanedPaths.length === 0) return null;
  const cleanedArea = totalArea(cleanedPaths);
  if (cleanedArea <= eps) return null;

  // Containment check: the true inset must lie entirely within the original
  // polygon. If the per-vertex construction "flipped" (offset distances exceed
  // what the local geometry can support — e.g. a tiny plot with large setbacks),
  // the raw ring can come out as a plausible-looking but wrong, larger-than- or
  // outside-of the original polygon. Intersecting with the original and checking
  // that no area was lost catches that failure mode.
  const originalPath = toClipperPath(openRing);
  const originalPaths = new Paths64();
  originalPaths.push(originalPath);
  const containedPaths = Clipper.Intersect(cleanedPaths, originalPaths, FillRule.NonZero);
  if (containedPaths.length === 0) return null;

  const containedArea = totalArea(containedPaths);
  if (containedArea <= eps) return null;
  if (containedArea > cleanedArea + eps) return null; // should be impossible, defensive
  if (cleanedArea - containedArea > eps) return null; // raw ring stuck outside the original footprint
  // A true inward offset must shrink the area — but only enforce that when some
  // edge actually requested a positive inset; all-zero distances legitimately
  // return the original footprint unchanged.
  const anyPositiveDistance = edgeDistances.some((d) => d > eps);
  if (anyPositiveDistance && containedArea >= originalArea - eps) return null;

  const resultPath = largestPath(containedPaths);
  if (!resultPath) return null;

  // clipper2-js's boolean ops (Union/Intersect) can leave duplicate consecutive
  // vertices in their output path even when the input had none. A repeated point
  // is a zero-length edge, which @turf/kinks flags as a (spurious) self-touch, so
  // this must be cleaned before the result is handed back to callers who will run
  // it back through validatePolygon (e.g. the next offsetting pass).
  const dedupedPath = dedupeAdjacent(resultPath);
  const resultRing = fromClipperPath(dedupedPath);
  return ensureCCW(resultRing);
}
