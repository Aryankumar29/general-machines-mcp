import type { GeoJSONSource, Map as MapLibreMap } from "maplibre-gl";
import type { Feature, FeatureCollection, Polygon } from "geojson";
import { difference as turfDifference, featureCollection as turfFeatureCollection, polygon as turfPolygon } from "@turf/turf";
import { unprojectRing } from "../engine/geo/projection";
import { ensureClosedRing, type Ring } from "../engine/geo/polygonUtils";
import type { ConceptDesign } from "../engine/designs/designTypes";
import type { Terrace } from "../engine/envelope/terraceConfig";
import type { DesignChecklist, PipelineError, PipelineResult } from "../engine/pipeline/types";
import type { RuleCheck } from "../engine/rules/types";
import { SITE_PAD_HEIGHT_M } from "./mapSetup";
import { areaWithThaiUnits } from "./thaiUnits";

const ENVELOPE_SOURCE = "envelope-source";
const ENVELOPE_FILL_LAYER = "envelope-fill-layer";
const ENVELOPE_LINE_LAYER = "envelope-line-layer";
const DESIGN_SOURCE_IDS = ["design-0-source", "design-1-source"] as const;
const DESIGN_FILL_LAYER_IDS = ["design-0-fill-layer", "design-1-fill-layer"] as const;
const DESIGN_LINE_LAYER_IDS = ["design-0-line-layer", "design-1-line-layer"] as const;
const WINDOW_SOURCE_IDS = ["design-0-window-source", "design-1-window-source"] as const;
const WINDOW_FILL_LAYER_IDS = ["design-0-window-fill-layer", "design-1-window-fill-layer"] as const;
const OPEN_SPACE_SOURCE = "open-space-ring-source";
const OPEN_SPACE_FILL_LAYER = "open-space-ring-fill-layer";

const EMPTY_FC: FeatureCollection = { type: "FeatureCollection", features: [] };

/**
 * The ring between the drawn plot boundary and the buildable footprint (post
 * setback) — i.e. the REAL, engine-computed mandatory open-space/setback
 * margin, not a decorative strip. Feedback (2026-12-07, paraphrased): the
 * subject plot needs to read as visibly separated from its surroundings, and
 * show the open-space-ratio margin a building actually has to keep. Both
 * rings are already closed real geometry (plot from the UI, footprint from
 * engine/envelope/footprint.ts's own setback offset) — this only computes
 * their set-difference, never invents a shape. Returns null when the
 * footprint fills the plot edge-to-edge (e.g. a zero-setback corner cutback
 * leaves no visible gap) or on any invalid/degenerate input, since turf's
 * difference can return null for those rather than throw.
 */
function openSpaceRingGeoJSON(plotRingLngLat: Ring, footprintRingLngLat: Ring): FeatureCollection {
  try {
    const plotPoly = turfPolygon([ensureClosedRing(plotRingLngLat) as number[][]]);
    const footprintPoly = turfPolygon([ensureClosedRing(footprintRingLngLat) as number[][]]);
    const diff = turfDifference(turfFeatureCollection([plotPoly, footprintPoly]));
    if (!diff) return EMPTY_FC;
    return { type: "FeatureCollection", features: [{ ...diff, properties: {} }] };
  } catch {
    return EMPTY_FC;
  }
}

function bandsToGeoJSON<T extends { elevationTop: number; ring: Ring }>(
  bands: T[],
  extraProps: (b: T) => Record<string, unknown>,
): FeatureCollection {
  let previousTop = 0;
  const features: Feature<Polygon>[] = bands.map((band) => {
    const coords = unprojectRing(ensureClosedRing(band.ring)) as [number, number][];
    const base = previousTop;
    previousTop = band.elevationTop;
    return {
      type: "Feature",
      properties: { base, top: band.elevationTop, ...extraProps(band) },
      geometry: { type: "Polygon", coordinates: [coords] },
    };
  });
  return { type: "FeatureCollection", features };
}

function terracesToGeoJSON(terraces: Terrace[]): FeatureCollection {
  return bandsToGeoJSON(terraces, (b) => ({ level: b.level }));
}

// Feedback (2026-12-07, paraphrased): the previous near-black massing
// (#2a2622) read as flatly dark rather than as "a building" — asked instead
// for a blue/purple gradient applied to the building itself (not just the
// ground-level "legal envelope" indicator, which was already blue). This
// computes one real color PER FLOOR, interpolated floor-index/floor-count
// from a deep indigo-blue base to a vivid violet top, so the gradient is
// actual per-floor geometry (same floor bands windowBandsForDesign already
// uses), not a CSS-style fake overlay.
// Two rounds of feedback, 2026-12-07: first the deep-indigo-to-violet
// gradient ([26,38,107] -> [142,45,212]) read as near-black at the base;
// brightened to a blue-to-violet gradient next; a second round then said the
// orange/blue/black/violet mix across the whole drawn plot "still looks
// terrible" and asked for ALL BLUE — light and dark navy shades, no violet,
// no black. This is a pure blue monochromatic gradient instead: a dark navy
// base (grounded, structural) rising to a light sky blue top (reads as glass
// catching light), matching the same family as the plot's own boundary/pad
// (see ./plotPalette.ts) while staying visually distinct from it (massing
// goes lighter at the TOP; the plot palette's lightest shade is reserved for
// small interactive accents, never a large area).
const MASSING_BASE_RGB: [number, number, number] = [19, 42, 82]; // dark navy, ground floors
const MASSING_TOP_RGB: [number, number, number] = [160, 200, 240]; // light sky blue, top floors

function lerpRgb(a: [number, number, number], b: [number, number, number], t: number): string {
  const r = Math.round(a[0] + (b[0] - a[0]) * t);
  const g = Math.round(a[1] + (b[1] - a[1]) * t);
  const bl = Math.round(a[2] + (b[2] - a[2]) * t);
  return `rgb(${r}, ${g}, ${bl})`;
}

function designToGeoJSON(design: ConceptDesign): FeatureCollection {
  const n = design.floors.length;
  return bandsToGeoJSON(design.floors, (b) => {
    const t = n > 1 ? b.index / (n - 1) : 0;
    return { index: b.index, areaM2: b.areaM2, floorColor: lerpRgb(MASSING_BASE_RGB, MASSING_TOP_RGB, t) };
  });
}

// Pushes a ring's vertices radially outward from its own centroid by a fixed
// real-world distance, in degrees (meters-per-degree-latitude 111320,
// cosine-scaled for longitude). Same technique and same reasoning as
// mapSetup.ts's outsetRing (documented there in full): design.floors' own
// ring is extruded base-to-top with zero offset by designToGeoJSON/
// DESIGN_FILL_LAYER above, so a window band built from the identical ring
// would sit exactly coplanar with that extrusion's wall face at any height
// range they share — classic z-fighting. A small outward offset puts the
// window band just proud of the putty-colored wall instead of flush with it.
function outsetRingForWindows(ring: [number, number][]): [number, number][] {
  if (ring.length < 3) return ring;
  const offsetMeters = 0.15;
  let cx = 0;
  let cy = 0;
  for (const [x, y] of ring) {
    cx += x;
    cy += y;
  }
  cx /= ring.length;
  cy /= ring.length;
  const metersPerDegLat = 111320;
  const metersPerDegLng = 111320 * Math.cos((cy * Math.PI) / 180);
  return ring.map(([x, y]) => {
    const dxMeters = (x - cx) * metersPerDegLng;
    const dyMeters = (y - cy) * metersPerDegLat;
    const dist = Math.hypot(dxMeters, dyMeters) || 1;
    const scale = (dist + offsetMeters) / dist;
    return [cx + (dxMeters * scale) / metersPerDegLng, cy + (dyMeters * scale) / metersPerDegLat];
  });
}

// Warm amber "lit glass" against the dark charcoal wall (#2a2622, see
// ensureLayers' comment) — deliberately the opposite of the cool slate-blue
// glass-tower bucket already used for CONTEXT buildings in mapSetup.ts's
// recolorContextBuildings, so the subject design's windows are never
// mistaken for one more context building at a glance.
// Changed from a warm amber "lit glass" to a pale icy blue (2026-12-07,
// second round: "make it all blue") — stays distinguishable from the walls
// by being much LIGHTER than even the gradient's own top shade, not by a
// different hue, so the whole massing now reads as one blue family.
const WINDOW_GLASS_COLOR = "#d7ecfc";
const WINDOW_GLASS_OPACITY = 0.65;

// There's no single "correct" way to turn a horizontal opening/floor-area
// ratio into a vertical facade-coverage fraction — MR39 cl.13's ratio is a
// plan-view quantity (opening area over room FLOOR area), not a facade-height
// one. Rather than invent an unrelated-looking visual, this uses the most
// direct, declared, monotonic mapping available: per floor, the window band's
// height (as a fraction of that floor's own real floor-to-floor height, from
// FloorPlan.elevationTop — real geometry, not a guess) is set equal to the
// checklist's actual computed ratio V itself. A design with a higher V
// genuinely renders taller windows per floor than one with a lower V, and
// re-running with a different V (e.g. editing "Typical opening area" in
// Advanced) visibly changes the band — that's the traceability this is for.
// Clamped only so an extreme edited value doesn't render an invisible sliver
// or an absurd all-glass floor; the clamp bounds are a presentation choice,
// the height WITHIN those bounds is the real number, not decoration.
const WINDOW_RATIO_CLAMP_MIN = 0.04;
const WINDOW_RATIO_CLAMP_MAX = 0.55;

/** The checklist's own computed MR39 cl.13 opening ratio for this design, or
 * null if there's nothing numeric to show: no room-level checks were run (no
 * floors), or `usesMechanicalVentilation` is on, in which case `actual` is the
 * literal string "mechanical" (engine/rules/roomLevel.ts's ventilationCheck) —
 * there is no natural-opening ratio for that design at all, so this
 * deliberately renders NO window band rather than fabricate one. */
function ventilationRatioFor(checklist: DesignChecklist | undefined): number | null {
  const check = checklist?.checks.find((c) => c.id === "ventilation");
  if (!check || typeof check.actual !== "number") return null;
  return check.actual;
}

/**
 * Real-data-grounded window bands for one ConceptDesign's massing, traceable
 * to its own checklist's "ventilation" RuleCheck (see ventilationRatioFor's
 * and WINDOW_RATIO_CLAMP's comments above for the exact mapping and why).
 * One band per real floor (FloorPlan), centered within that floor's own
 * real floor-to-floor height — never guessed geometry, never a fixed grid.
 */
function windowBandsForDesign(
  design: ConceptDesign,
  checklist: DesignChecklist | undefined,
): Feature<Polygon>[] {
  const rawRatio = ventilationRatioFor(checklist);
  if (rawRatio === null) return [];
  const coverage = Math.min(WINDOW_RATIO_CLAMP_MAX, Math.max(WINDOW_RATIO_CLAMP_MIN, rawRatio));

  const features: Feature<Polygon>[] = [];
  let previousTop = 0;
  for (const floor of design.floors) {
    const base = previousTop;
    const floorHeightM = floor.elevationTop - base;
    previousTop = floor.elevationTop;
    if (floorHeightM <= 0) continue;

    const bandHeightM = floorHeightM * coverage;
    const windowBase = base + (floorHeightM - bandHeightM) / 2;
    const coords = outsetRingForWindows(
      unprojectRing(ensureClosedRing(floor.ring)) as [number, number][],
    );
    features.push({
      type: "Feature",
      properties: { base: windowBase, top: windowBase + bandHeightM, ratio: rawRatio },
      geometry: { type: "Polygon", coordinates: [coords] },
    });
  }
  return features;
}

function windowBandsToGeoJSON(
  design: ConceptDesign,
  checklist: DesignChecklist | undefined,
): FeatureCollection {
  return { type: "FeatureCollection", features: windowBandsForDesign(design, checklist) };
}

/**
 * Owns every MapLibre source/layer this tool adds on top of the basemap:
 * the legal envelope (translucent, wireframe-ish) and both concept designs
 * (solid abstract massing). Call `ensureLayers()` once after `map.on("load")`,
 * then `renderResult`/`renderError`/`renderEmpty` on every recompute.
 */
export class ResultRenderer {
  constructor(private map: MapLibreMap) {}

  ensureLayers(): void {
    const map = this.map;

    // Open-space/setback ring: the real gap between the plot's own legal
    // boundary and the buildable footprint, in a landscaped green so it
    // visibly reads as "mandatory open space", not unused slack. Added
    // before the envelope/massing layers so it sits under them; its own base
    // sits right on top of mapSetup's "cleared site" pad (same constant,
    // imported, not duplicated) so there's no z-fighting gap between the two.
    map.addSource(OPEN_SPACE_SOURCE, { type: "geojson", data: EMPTY_FC });
    map.addLayer({
      id: OPEN_SPACE_FILL_LAYER,
      type: "fill-extrusion",
      source: OPEN_SPACE_SOURCE,
      paint: {
        "fill-extrusion-base": SITE_PAD_HEIGHT_M,
        "fill-extrusion-height": SITE_PAD_HEIGHT_M + 0.15,
        "fill-extrusion-color": "#4f7a46",
        "fill-extrusion-opacity": 0.88,
      },
    });

    // Legal envelope: translucent steel/blueprint blue fill + a crisp blue
    // outline per terrace — the one semantic color for "what's legally
    // allowed", distinct from the putty of the concept massing and the quiet
    // gray of the basemap's own context buildings.
    map.addSource(ENVELOPE_SOURCE, { type: "geojson", data: EMPTY_FC });
    map.addLayer({
      id: ENVELOPE_FILL_LAYER,
      type: "fill-extrusion",
      source: ENVELOPE_SOURCE,
      paint: {
        "fill-extrusion-base": ["get", "base"],
        "fill-extrusion-height": ["get", "top"],
        "fill-extrusion-color": "#2b5f8a",
        "fill-extrusion-opacity": 0.22,
        "fill-extrusion-vertical-gradient": true,
      },
    });
    map.addLayer({
      id: ENVELOPE_LINE_LAYER,
      type: "line",
      source: ENVELOPE_SOURCE,
      paint: { "line-color": "#1f4868", "line-width": 3.5, "line-opacity": 0.95 },
    });

    // Concept massing: feedback (2026-12-07, three rounds) went pale putty ->
    // dark charcoal (too black) -> blue-to-violet (too mismatched with the
    // rest of the plot's colors) -> now a real per-floor, ALL-BLUE gradient
    // (see designToGeoJSON's own MASSING_BASE_RGB/MASSING_TOP_RGB and
    // lerpRgb) driven by each floor feature's own "floorColor" property,
    // still unmistakably distinct from both the muted-earth-tone context
    // buildings and the translucent steel-blue
    // "legal envelope" layer. Only one of the two alternative designs is ever
    // visible at once (see renderResult's activeDesignIndex toggle below) so
    // both share one gradient — they're alternative massings of the same
    // concept, not two things meant to be told apart by color simultaneously.
    DESIGN_SOURCE_IDS.forEach((sourceId, i) => {
      map.addSource(sourceId, { type: "geojson", data: EMPTY_FC });
      map.addLayer({
        id: DESIGN_FILL_LAYER_IDS[i],
        type: "fill-extrusion",
        source: sourceId,
        paint: {
          "fill-extrusion-base": ["get", "base"],
          "fill-extrusion-height": ["get", "top"],
          "fill-extrusion-color": ["get", "floorColor"],
          "fill-extrusion-opacity": 0.97,
          // Off (was true): each floor already carries its own real,
          // distinct floorColor — the automatic top-brighter/base-darker
          // shading was compounding with an already-dark base color,
          // which is exactly what made the lower floors read as near-black.
          "fill-extrusion-vertical-gradient": false,
        },
      });
      // Window bands: real-data-grounded (MR39 cl.13 ventilation ratio, see
      // windowBandsForDesign) glazing strips per floor, on their own
      // source/layer so they're never confused with the massing fill itself.
      // Added after the fill layer (so they render proud of it) and before
      // the line layer (so the massing's crisp black outline stays the
      // topmost, unambiguous edge).
      map.addSource(WINDOW_SOURCE_IDS[i], { type: "geojson", data: EMPTY_FC });
      map.addLayer({
        id: WINDOW_FILL_LAYER_IDS[i],
        type: "fill-extrusion",
        source: WINDOW_SOURCE_IDS[i],
        paint: {
          "fill-extrusion-base": ["get", "base"],
          "fill-extrusion-height": ["get", "top"],
          "fill-extrusion-color": WINDOW_GLASS_COLOR,
          "fill-extrusion-opacity": WINDOW_GLASS_OPACITY,
        },
      });

      map.addLayer({
        id: DESIGN_LINE_LAYER_IDS[i],
        type: "line",
        source: sourceId,
        // Dark navy ink-line, not pure black — crisp architectural edge
        // that still reads as part of the blue family above.
        paint: { "line-color": "#0d1b33", "line-width": 3, "line-opacity": 1 },
      });
    });
  }

  private setVisible(layerId: string, visible: boolean): void {
    this.map.setLayoutProperty(layerId, "visibility", visible ? "visible" : "none");
  }

  // Intentionally never calls map.flyTo/jumpTo/setCenter etc. — the camera is
  // deliberately left untouched here so switching the active design (or any
  // other recompute) never moves the view, letting a reviewer flip between
  // the two concept designs and compare them at a fixed camera position. Only
  // the preset-button handler in main.ts (loading a whole new plot) flies the
  // camera, which is the one case where that's actually desired.
  renderResult(
    result: PipelineResult,
    viewState: { showEnvelope: boolean; showDesign: boolean; activeDesignIndex: 0 | 1 },
    plotRingLngLat: Ring,
  ): void {
    const map = this.map;
    (map.getSource(ENVELOPE_SOURCE) as GeoJSONSource).setData(
      terracesToGeoJSON(result.envelope.terraces),
    );
    const footprintRingLngLat = unprojectRing(
      ensureClosedRing(result.footprint.ring),
    ) as [number, number][];
    (map.getSource(OPEN_SPACE_SOURCE) as GeoJSONSource).setData(
      openSpaceRingGeoJSON(plotRingLngLat, footprintRingLngLat),
    );
    result.designs.forEach((design, i) => {
      (map.getSource(DESIGN_SOURCE_IDS[i]) as GeoJSONSource).setData(designToGeoJSON(design));
      (map.getSource(WINDOW_SOURCE_IDS[i]) as GeoJSONSource).setData(
        windowBandsToGeoJSON(design, result.checklists[i]),
      );
    });

    this.setVisible(ENVELOPE_FILL_LAYER, viewState.showEnvelope);
    this.setVisible(ENVELOPE_LINE_LAYER, viewState.showEnvelope);
    DESIGN_FILL_LAYER_IDS.forEach((id, i) =>
      this.setVisible(id, viewState.showDesign && i === viewState.activeDesignIndex),
    );
    DESIGN_LINE_LAYER_IDS.forEach((id, i) =>
      this.setVisible(id, viewState.showDesign && i === viewState.activeDesignIndex),
    );
    WINDOW_FILL_LAYER_IDS.forEach((id, i) =>
      this.setVisible(id, viewState.showDesign && i === viewState.activeDesignIndex),
    );
  }

  clear(): void {
    const map = this.map;
    (map.getSource(ENVELOPE_SOURCE) as GeoJSONSource).setData(EMPTY_FC);
    (map.getSource(OPEN_SPACE_SOURCE) as GeoJSONSource).setData(EMPTY_FC);
    DESIGN_SOURCE_IDS.forEach((id) => (map.getSource(id) as GeoJSONSource).setData(EMPTY_FC));
    WINDOW_SOURCE_IDS.forEach((id) => (map.getSource(id) as GeoJSONSource).setData(EMPTY_FC));
  }
}

// 4-state badge treatment: color + icon + text label together (never color
// alone), so PASS/FAIL/INFO/N/A stay distinguishable for colorblind readers.
const STATUS_META: Record<RuleCheck["status"], { label: string; icon: string; cls: string }> = {
  PASS: { label: "Pass", icon: "✓", cls: "pass" },
  FAIL: { label: "Fail", icon: "✕", cls: "fail" },
  INFO: { label: "Info", icon: "ⓘ", cls: "info" },
  "N/A": { label: "N/A", icon: "–", cls: "na" },
};

// Human-readable name per RuleCheck.id, grouped by the category it belongs
// to. clauseRef is already shown alongside these, so labels stay short.
type RuleCategory = "far" | "open-space" | "gates" | "parking" | "room-level";

const CATEGORY_LABELS: Record<RuleCategory, string> = {
  far: "Floor area ratio",
  "open-space": "Open space",
  gates: "Size / road gates",
  parking: "Parking",
  "room-level": "Room-level",
};
const CATEGORY_ORDER: RuleCategory[] = ["far", "open-space", "gates", "parking", "room-level"];

const CHECK_LABELS: Record<string, string> = {
  far: "Floor area ratio (FAR) cap",
  "open-space-plan-ratio": "Open space vs total floor area",
  "open-space-plan-permeable": "Permeable share of open space",
  "open-space-ordinance": "Open space vs largest floor",
  parking: "Parking provision",
  ventilation: "Natural ventilation / opening ratio",
  "floor-to-ceiling": "Floor-to-ceiling height",
  "gate-condo": "Condo size/road gate",
  "gate-condo-tier1": "Condo size/road gate (tier 1)",
  "gate-condo-tier2": "Condo size/road gate (tier 2)",
  "gate-office": "Office size/road gate",
  "gate-office-tier1": "Office size/road gate (tier 1)",
  "gate-office-tier2": "Office size/road gate (tier 2)",
  "gate-commercial": "Retail size/road gate",
  "gate-commercial-tier1": "Retail size/road gate (tier 1)",
  "gate-commercial-tier2": "Retail size/road gate (tier 2)",
  "gate-hotel": "Hotel size/road gate",
};

function categoryOf(check: RuleCheck): RuleCategory {
  if (check.id === "far") return "far";
  if (check.id.startsWith("open-space")) return "open-space";
  if (check.id.startsWith("gate")) return "gates";
  if (check.id === "parking") return "parking";
  return "room-level"; // ventilation, floor-to-ceiling
}

function groupByCategory(checks: RuleCheck[]): Array<[RuleCategory, RuleCheck[]]> {
  const groups = new Map<RuleCategory, RuleCheck[]>();
  for (const check of checks) {
    const cat = categoryOf(check);
    if (!groups.has(cat)) groups.set(cat, []);
    groups.get(cat)!.push(check);
  }
  return CATEGORY_ORDER.filter((cat) => groups.has(cat)).map((cat) => [cat, groups.get(cat)!]);
}

function formatValue(v: number | string | null): string {
  if (v === null) return "-";
  if (typeof v === "number") return Number.isInteger(v) ? String(v) : v.toFixed(3);
  return v;
}

/** |actual - required| as a fraction of required, for numeric checks only —
 * used to rank how close a PASS is to flipping to FAIL (the "binding" one). */
function relativeMargin(check: RuleCheck): number | null {
  if (typeof check.actual !== "number" || typeof check.required !== "number") return null;
  if (check.required === 0) return null;
  return Math.abs(check.actual - check.required) / Math.abs(check.required);
}

/** Which check actually gates this design: the first FAIL if there is one
 * (that's what's blocking the design outright), otherwise the PASS with the
 * smallest margin to its own required value (the one that would fail first
 * if the design grew even slightly). Returns null when nothing numeric is
 * comparable (e.g. every check is N/A). */
function computeBindingConstraint(checks: RuleCheck[]): RuleCheck | null {
  const comparable = checks.filter((c) => c.status === "PASS" || c.status === "FAIL");
  const fail = comparable.find((c) => c.status === "FAIL");
  if (fail) return fail;

  let closest: RuleCheck | null = null;
  let closestMargin = Infinity;
  for (const check of comparable) {
    const margin = relativeMargin(check);
    if (margin !== null && margin < closestMargin) {
      closestMargin = margin;
      closest = check;
    }
  }
  return closest;
}

function marginSentence(check: RuleCheck): string {
  if (typeof check.actual !== "number" || typeof check.required !== "number" || check.required === 0) {
    return "";
  }
  const diff = check.actual - check.required;
  const pct = (Math.abs(diff) / Math.abs(check.required)) * 100;
  const direction = diff >= 0 ? "above" : "below";
  return ` Actual is ${pct.toFixed(1)}% ${direction} the required value.`;
}

function bindingConstraintHtml(check: RuleCheck): string {
  const meta = STATUS_META[check.status];
  const label = CHECK_LABELS[check.id] ?? check.clauseRef;
  const verdict =
    check.status === "FAIL"
      ? "This rule is currently failing: it gates the design."
      : "The tightest constraint on this design: the first rule that would fail if it grew further.";
  return `
    <div class="binding-callout binding-${meta.cls}">
      <div class="binding-kicker">Binding constraint</div>
      <div class="binding-title">${label} <span class="binding-clause">${check.clauseRef}</span></div>
      <div class="binding-detail">${verdict}${marginSentence(check)}</div>
    </div>`;
}

function checkRowHtml(check: RuleCheck): string {
  const meta = STATUS_META[check.status];
  const label = CHECK_LABELS[check.id] ?? check.clauseRef;
  const caveat =
    check.confidence === "estimated"
      ? `<div class="rule-caveat">Estimated: confirm with a survey.</div>`
      : "";
  return `
    <div class="rule-check rule-${meta.cls}">
      <span class="rule-badge rule-badge-${meta.cls}"><span aria-hidden="true">${meta.icon}</span>${meta.label}</span>
      <div class="rule-body">
        <div class="rule-title">${label}</div>
        <div class="rule-clause">${check.clauseRef}</div>
        <div class="rule-values">actual ${formatValue(check.actual)} · required ${formatValue(check.required)}</div>
        ${caveat}
      </div>
    </div>`;
}

export function resultPanelHtml(result: PipelineResult): string {
  const summary = `
    <div class="summary">
      <div><strong>Land area</strong><span>${areaWithThaiUnits(result.landAreaM2)}</span></div>
      <div><strong>Classification</strong><span>${result.classification}</span></div>
      <div><strong>Final FAR cap</strong><span>${result.farFinal.toFixed(3)}</span></div>
    </div>`;

  const warnings = result.warnings.length
    ? `<div class="warnings"><h3>Notices</h3><ul>${result.warnings.map((w) => `<li>${w}</li>`).join("")}</ul></div>`
    : "";

  const checklistSections = result.designs
    .map((design, i) => {
      const checks = result.checklists[i]?.checks ?? [];
      const binding = computeBindingConstraint(checks);
      const groups = groupByCategory(checks);
      return `
        <div class="design-checklist">
          <h4>${design.name} <span class="gfa">GFA ${areaWithThaiUnits(design.totalGfaM2)}</span></h4>
          ${binding ? bindingConstraintHtml(binding) : ""}
          ${groups
            .map(
              ([cat, catChecks]) => `
            <div class="rule-category">
              <div class="rule-category-label">${CATEGORY_LABELS[cat]}</div>
              ${catChecks.map(checkRowHtml).join("")}
            </div>`,
            )
            .join("")}
        </div>`;
    })
    .join("");

  return `${summary}${warnings}<div class="checklists"><h3>Checklist</h3>${checklistSections}</div>`;
}

const ERROR_MESSAGES: Record<PipelineError["type"], (e: PipelineError) => string> = {
  "invalid-plot-polygon": (e) => {
    const err = e as { type: "invalid-plot-polygon"; selfIntersections: [number, number][] };
    return `This plot's outline crosses itself at ${err.selfIntersections.length} point(s). Drag its vertices so the outline doesn't cross itself, or clear it and redraw.`;
  },
  "invalid-input": (e) => {
    const err = e as { type: "invalid-input"; message: string };
    return err.message;
  },
  "zero-road-facing-edges": () =>
    `No edge of this plot is marked as facing a road. Mark at least one edge "Faces road" below before a setback/envelope can be computed.`,
  "footprint-infeasible": (e) => {
    const err = e as { type: "footprint-infeasible"; classification: string };
    return `The required setbacks (classification: ${err.classification}) consume the entire plot, leaving no buildable footprint. Try a larger plot, narrower marked road widths, or check the road-facing edges are correct.`;
  },
  "envelope-infeasible-at-grade": () =>
    `Even the ground-level sky-exposure constraint (MR55 cl.44) leaves no buildable area for this plot and road-width combination.`,
};

export function errorPanelHtml(error: PipelineError): string {
  return `<div class="pipeline-error"><h3>Can't compute yet</h3><p>${ERROR_MESSAGES[error.type](error)}</p></div>`;
}
