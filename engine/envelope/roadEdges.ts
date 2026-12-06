import { ensureCCW, ensureOpenRing, interiorAngleAtVertex, type Ring } from "../geo/polygonUtils";

export type Confidence = "confirmed" | "estimated";

/**
 * Per-edge road-frontage input. `edgeIndex` must match `ringEdges`/offset
 * convention: edge i runs from ring[i] to ring[i+1] (wrapping) on the ring's
 * CCW-normalized vertex order (same ring the caller will pass to
 * `resolveRoadEdges`/`resolveSetbackFootprint`).
 */
export interface RoadEdgeInput {
  edgeIndex: number;
  isRoadFacing: boolean;
  /** Meters. Only meaningful when isRoadFacing is true. */
  roadWidthM: number;
  /** "estimated" = Overpass-derived guess; "confirmed" = user entered/confirmed. */
  confidence: Confidence;
}

/**
 * Two road-facing edges meeting at an interior angle <135° (MR55 cl.45/46).
 * `vertexIndex` is the shared corner vertex; edgeIndexB ends there, edgeIndexA
 * starts there.
 */
export interface CornerPair {
  vertexIndex: number;
  edgeIndexA: number;
  edgeIndexB: number;
  interiorAngleDeg: number;
  /** Wider of the pair's two road widths — governs height for the whole corner zone. */
  governingWidthM: number;
  narrowerEdgeIndex: number;
  narrowerWidthM: number;
  /** 60m general; 15m for shophouses (stubbed — see ResolveRoadEdgesOptions). */
  frontageCapM: number;
  splayCutbackRequired: true;
  splayDistanceM: number;
}

export interface RoadEdgeResolution {
  edges: RoadEdgeInput[];
  cornerPairs: CornerPair[];
}

export const CORNER_ANGLE_THRESHOLD_DEG = 135;
export const GENERAL_FRONTAGE_CAP_M = 60;
export const SHOPHOUSE_FRONTAGE_CAP_M = 15;
export const SPLAY_CUTBACK_DISTANCE_M = 4;

export interface ResolveRoadEdgesOptions {
  /**
   * STUB: real shophouse-vs-other-use detection is not implemented anywhere
   * in this module (the plan does not specify how a plot/program is
   * identified as a shophouse). When true, the 15m frontage cap is used for
   * every corner pair instead of the general 60m; this is a caller-supplied
   * flag, not a computed classification. Defaults to false (general 60m).
   */
  isShophouse?: boolean;
}

/**
 * Resolves per-edge road data and detects corner pairs (MR55 cl.45/46):
 * two road-facing edges meeting at an interior angle <135°. Does not
 * produce or modify any ring geometry, so it has nothing to run
 * validatePolygon on.
 */
export function resolveRoadEdges(
  ring: Ring,
  edges: RoadEdgeInput[],
  options: ResolveRoadEdgesOptions = {},
): RoadEdgeResolution {
  const open = ensureOpenRing(ensureCCW(ring));
  const n = open.length;
  if (edges.length !== n) {
    throw new Error(
      `resolveRoadEdges: edges.length (${edges.length}) must equal the ring's edge count (${n})`,
    );
  }

  const byIndex = new Map<number, RoadEdgeInput>();
  for (const e of edges) {
    if (byIndex.has(e.edgeIndex)) {
      throw new Error(`resolveRoadEdges: duplicate edgeIndex ${e.edgeIndex}`);
    }
    byIndex.set(e.edgeIndex, e);
  }
  for (let i = 0; i < n; i++) {
    if (!byIndex.has(i)) {
      throw new Error(`resolveRoadEdges: missing RoadEdgeInput for edgeIndex ${i}`);
    }
  }

  const frontageCapM = options.isShophouse ? SHOPHOUSE_FRONTAGE_CAP_M : GENERAL_FRONTAGE_CAP_M;

  const cornerPairs: CornerPair[] = [];
  for (let v = 0; v < n; v++) {
    const edgeEndingHere = byIndex.get((v - 1 + n) % n)!;
    const edgeStartingHere = byIndex.get(v)!;
    if (!edgeEndingHere.isRoadFacing || !edgeStartingHere.isRoadFacing) continue;

    const angle = interiorAngleAtVertex(open, v);
    if (angle >= CORNER_ANGLE_THRESHOLD_DEG) continue;

    const governingWidthM = Math.max(edgeEndingHere.roadWidthM, edgeStartingHere.roadWidthM);
    const narrower =
      edgeEndingHere.roadWidthM <= edgeStartingHere.roadWidthM ? edgeEndingHere : edgeStartingHere;

    cornerPairs.push({
      vertexIndex: v,
      edgeIndexA: edgeStartingHere.edgeIndex,
      edgeIndexB: edgeEndingHere.edgeIndex,
      interiorAngleDeg: angle,
      governingWidthM,
      narrowerEdgeIndex: narrower.edgeIndex,
      narrowerWidthM: narrower.roadWidthM,
      frontageCapM,
      splayCutbackRequired: true,
      splayDistanceM: SPLAY_CUTBACK_DISTANCE_M,
    });
  }

  return { edges, cornerPairs };
}
