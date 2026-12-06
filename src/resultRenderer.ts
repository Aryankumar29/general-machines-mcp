import type { GeoJSONSource, Map as MapLibreMap } from "maplibre-gl";
import type { Feature, FeatureCollection, Polygon } from "geojson";
import { unprojectRing } from "../engine/geo/projection";
import { ensureClosedRing, type Ring } from "../engine/geo/polygonUtils";
import type { ConceptDesign } from "../engine/designs/designTypes";
import type { Terrace } from "../engine/envelope/terraceConfig";
import type { PipelineError, PipelineResult } from "../engine/pipeline/types";
import type { RuleCheck } from "../engine/rules/types";
import { areaWithThaiUnits } from "./thaiUnits";

const ENVELOPE_SOURCE = "envelope-source";
const ENVELOPE_FILL_LAYER = "envelope-fill-layer";
const ENVELOPE_LINE_LAYER = "envelope-line-layer";
const DESIGN_SOURCE_IDS = ["design-0-source", "design-1-source"] as const;
const DESIGN_FILL_LAYER_IDS = ["design-0-fill-layer", "design-1-fill-layer"] as const;
const DESIGN_LINE_LAYER_IDS = ["design-0-line-layer", "design-1-line-layer"] as const;

const EMPTY_FC: FeatureCollection = { type: "FeatureCollection", features: [] };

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

function designToGeoJSON(design: ConceptDesign): FeatureCollection {
  return bandsToGeoJSON(design.floors, (b) => ({ index: b.index, areaM2: b.areaM2 }));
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

    // Concept massing: warm putty/sand, solid, with vertical-gradient shading
    // so each terraced block reads as a real massing study, not a flat tint.
    // Only one of the two alternative designs is ever visible at once (see
    // renderResult's activeDesignIndex toggle below) so both share one color
    // — they're alternative massings of the same concept, not two things
    // meant to be told apart by color simultaneously.
    DESIGN_SOURCE_IDS.forEach((sourceId, i) => {
      map.addSource(sourceId, { type: "geojson", data: EMPTY_FC });
      map.addLayer({
        id: DESIGN_FILL_LAYER_IDS[i],
        type: "fill-extrusion",
        source: sourceId,
        paint: {
          "fill-extrusion-base": ["get", "base"],
          "fill-extrusion-height": ["get", "top"],
          "fill-extrusion-color": "#c9b79c",
          "fill-extrusion-opacity": 0.95,
          "fill-extrusion-vertical-gradient": true,
        },
      });
      map.addLayer({
        id: DESIGN_LINE_LAYER_IDS[i],
        type: "line",
        source: sourceId,
        paint: { "line-color": "#1c2230", "line-width": 2.5, "line-opacity": 0.75 },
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
  ): void {
    const map = this.map;
    (map.getSource(ENVELOPE_SOURCE) as GeoJSONSource).setData(
      terracesToGeoJSON(result.envelope.terraces),
    );
    result.designs.forEach((design, i) => {
      (map.getSource(DESIGN_SOURCE_IDS[i]) as GeoJSONSource).setData(designToGeoJSON(design));
    });

    this.setVisible(ENVELOPE_FILL_LAYER, viewState.showEnvelope);
    this.setVisible(ENVELOPE_LINE_LAYER, viewState.showEnvelope);
    DESIGN_FILL_LAYER_IDS.forEach((id, i) =>
      this.setVisible(id, viewState.showDesign && i === viewState.activeDesignIndex),
    );
    DESIGN_LINE_LAYER_IDS.forEach((id, i) =>
      this.setVisible(id, viewState.showDesign && i === viewState.activeDesignIndex),
    );
  }

  clear(): void {
    const map = this.map;
    (map.getSource(ENVELOPE_SOURCE) as GeoJSONSource).setData(EMPTY_FC);
    DESIGN_SOURCE_IDS.forEach((id) => (map.getSource(id) as GeoJSONSource).setData(EMPTY_FC));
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
  if (v === null) return "—";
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
      ? "This rule is currently failing — it gates the design."
      : "The tightest constraint on this design — the first rule that would fail if it grew further.";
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
      ? `<div class="rule-caveat">⚠ estimated — confirm with a survey.</div>`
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
  "zero-road-facing-edges": () =>
    `No edge of this plot is marked as facing a road. Mark at least one edge "Faces road" below before a setback/envelope can be computed.`,
  "footprint-infeasible": (e) => {
    const err = e as { type: "footprint-infeasible"; classification: string };
    return `The required setbacks (classification: ${err.classification}) consume the entire plot — no buildable footprint remains. Try a larger plot, narrower marked road widths, or check the road-facing edges are correct.`;
  },
  "envelope-infeasible-at-grade": () =>
    `Even the ground-level sky-exposure constraint (MR55 cl.44) leaves no buildable area for this plot and road-width combination.`,
};

export function errorPanelHtml(error: PipelineError): string {
  return `<div class="pipeline-error"><h3>Can't compute yet</h3><p>${ERROR_MESSAGES[error.type](error)}</p></div>`;
}
