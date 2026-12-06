import { projectRing } from "../engine/geo/projection";
import { ringEdges, type Ring } from "../engine/geo/polygonUtils";
import type { RoadEdgeInput } from "../engine/envelope/roadEdges";
import type { RoadEdgeUIState } from "./state";

/** One RoadEdgeUIState per edge, defaulted to "not road-facing, 6m" — widths
 * are always user-entered in v1 (no Overpass auto-estimate), so every edge's
 * confidence is "confirmed" once built via toRoadEdgeInputs below. */
export function defaultRoadEdges(ring: Ring): RoadEdgeUIState[] {
  return ring.map(() => ({ isRoadFacing: false, roadWidthM: 6 }));
}

/** Re-aligns an existing roadEdges array to a ring's new edge count (e.g. after
 * a vertex is added/removed while dragging), preserving per-index settings
 * where the index still exists. */
export function realignRoadEdges(ring: Ring, previous: RoadEdgeUIState[]): RoadEdgeUIState[] {
  return ring.map((_, i) => previous[i] ?? { isRoadFacing: false, roadWidthM: 6 });
}

export function toRoadEdgeInputs(roadEdges: RoadEdgeUIState[]): RoadEdgeInput[] {
  return roadEdges.map((e, edgeIndex) => ({
    edgeIndex,
    isRoadFacing: e.isRoadFacing,
    roadWidthM: e.roadWidthM,
    confidence: "confirmed" as const,
  }));
}

export function roadEdgePanelHtml(ringLngLat: Ring, roadEdges: RoadEdgeUIState[]): string {
  const meterRing = projectRing(ringLngLat);
  const edges = ringEdges(meterRing);

  const rows = edges
    .map((edge, i) => {
      const state = roadEdges[i] ?? { isRoadFacing: false, roadWidthM: 6 };
      return `
        <div class="road-edge-row ${state.isRoadFacing ? "road-facing" : ""}">
          <span class="edge-label">Edge ${i} <span class="edge-length">${edge.length.toFixed(1)}m</span></span>
          <label class="checkbox"><input type="checkbox" data-edge-index="${i}" data-edge-field="isRoadFacing" ${state.isRoadFacing ? "checked" : ""}> Faces road</label>
          ${
            state.isRoadFacing
              ? `<label class="inline">Width (m)<input type="number" min="0" step="0.5" data-edge-index="${i}" data-edge-field="roadWidthM" value="${state.roadWidthM}"></label>`
              : ""
          }
        </div>`;
    })
    .join("");

  return `<div class="road-edges-list">${rows}</div>`;
}

/** Reads one changed [data-edge-index][data-edge-field] input and returns the
 * updated roadEdges array (immutable update, single-field granularity — called
 * from a delegated input/change listener on the panel). */
export function applyRoadEdgeInputChange(
  roadEdges: RoadEdgeUIState[],
  target: HTMLInputElement,
): RoadEdgeUIState[] {
  const indexAttr = target.getAttribute("data-edge-index");
  const field = target.getAttribute("data-edge-field");
  if (indexAttr === null || field === null) return roadEdges;
  const index = parseInt(indexAttr, 10);
  const next = roadEdges.map((e) => ({ ...e }));
  if (!next[index]) return roadEdges;

  if (field === "isRoadFacing") {
    next[index].isRoadFacing = target.checked;
  } else if (field === "roadWidthM") {
    const n = parseFloat(target.value);
    if (Number.isFinite(n)) next[index].roadWidthM = n;
  }
  return next;
}
