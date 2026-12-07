import "./style.css";
import { ensureClosedRing } from "../engine/geo/polygonUtils";
import { projectRing } from "../engine/geo/projection";
import type { Ring } from "../engine/geo/polygonUtils";
import { runPipeline } from "../engine/pipeline/runPipeline";
import type { PipelineError, PipelineResult } from "../engine/pipeline/types";
import { createDrawing } from "./drawing";
import { createMap } from "./mapSetup";
import { PRESETS } from "./presets";
import { programFormHtml, readProgramFormFromDom, toBuildingProgram } from "./programForm";
import {
  applyRoadEdgeInputChange,
  realignRoadEdges,
  roadEdgePanelHtml,
  toRoadEdgeInputs,
} from "./roadEdgePanel";
import { errorPanelHtml, ResultRenderer, resultPanelHtml } from "./resultRenderer";
import { applySmartDefaults, isTouchableField, type TouchedField } from "./smartDefaults";
import { defaultProgram, initialState, type AppState } from "./state";

const appEl = document.querySelector<HTMLDivElement>("#app")!;
appEl.innerHTML = `
  <div id="map">
    <p class="camera-hint">Left-drag to look around · Right-drag to pan · Scroll to zoom</p>
  </div>
  <div id="panel">
    <h1>พ.3 Buildable Envelope</h1>
    <p class="trust-badge"><span class="trust-badge-icon" aria-hidden="true">&#9881;</span>Deterministic rules engine — every result traces to a cited clause, not AI-generated.</p>
    <p class="zone-badge"><span class="zone-badge-swatch" aria-hidden="true"></span><span><strong>Zone พ.3</strong> — city-centre commercial, shown <strong>red</strong> on the Comprehensive Plan's own zoning map (B.E. 2556). This tool always computes against พ.3's rules — it does not detect zone from where you draw. Before relying on a result, confirm your actual plot is coded พ.3 on Bangkok's official zoning map.</span></p>
    <h2>Draw a plot to begin</h2>
    <div class="top-bar">
      <button id="new-plot-btn">New plot</button>
    </div>
    <div class="presets-section">
      <h3>Example plots</h3>
      <div class="presets-list">
        ${PRESETS.map(
          (p) =>
            `<button type="button" class="preset-btn" data-preset-id="${p.id}" title="${p.description}">${p.label}</button>`,
        ).join("")}
      </div>
    </div>
    <div class="layer-toggles">
      <label><input type="checkbox" id="toggle-envelope" checked> Legal envelope</label>
      <label><input type="checkbox" id="toggle-design" checked> Concept design massing</label>
      <label><input type="checkbox" id="toggle-zone-badge" checked> Zone พ.3 identification</label>
      <label>Design
        <select id="design-select">
          <option value="0">Podium Tower</option>
          <option value="1">Uniform Slab</option>
        </select>
      </label>
    </div>
    <div id="road-edges-section"></div>
    <div id="program-section"></div>
    <div id="result-section">
      <span id="compute-status" class="compute-status" hidden>Computing…</span>
      <div id="result-content"><p class="hint">Draw a plot on the map to compute its legal envelope.</p></div>
    </div>
  </div>
`;

const mapEl = document.querySelector<HTMLDivElement>("#map")!;
const roadEdgesSectionEl = document.querySelector<HTMLDivElement>("#road-edges-section")!;
const programSectionEl = document.querySelector<HTMLDivElement>("#program-section")!;
const resultContentEl = document.querySelector<HTMLDivElement>("#result-content")!;
const computeStatusEl = document.querySelector<HTMLSpanElement>("#compute-status")!;

const state: AppState = initialState();
const { map, setSiteClearance } = createMap(mapEl);
// Exposed for manual/automated debugging of camera state (bearing/pitch/zoom)
// from devtools or a test script — harmless in production, nothing reads it.
(window as unknown as { __map: typeof map }).__map = map;
const renderer = new ResultRenderer(map);

let recomputeTimer: ReturnType<typeof setTimeout> | null = null;
function scheduleRecompute(): void {
  if (recomputeTimer) clearTimeout(recomputeTimer);
  // Shown for the full 250ms debounce window (not just while runPipeline is
  // actually running) so the gap between an edit and its result never reads
  // as the UI having silently ignored the input.
  if (state.plotRingLngLat) computeStatusEl.hidden = false;
  recomputeTimer = setTimeout(() => {
    void recompute();
  }, 250);
}

function renderProgramForm(): void {
  programSectionEl.innerHTML = `<h3>Building program</h3>${programFormHtml(state.program)}`;
  const details = programSectionEl.querySelector<HTMLDetailsElement>(".advanced-disclosure");
  if (details) details.open = state.advancedExpanded;
}

/** Pushes any currently-untouched computed field's value into its own input,
 * without re-rendering the section — so typing in one field (e.g. GFA) can
 * live-update another's default (e.g. open space) without stealing focus or
 * resetting scroll/disclosure state. */
function updateComputedFieldDisplays(): void {
  const touched = state.touchedAdvancedFields;
  function setIfUntouched(field: TouchedField, value: number | boolean): void {
    if (touched.has(field)) return;
    const el = programSectionEl.querySelector<HTMLInputElement>(`[data-field="${field}"]`);
    if (!el) return;
    if (el.type === "checkbox") el.checked = Boolean(value);
    else el.value = String(value);
  }
  setIfUntouched("usesResidential", state.program.usesResidential);
  setIfUntouched("roadWidthM", state.program.roadWidthM);
  setIfUntouched("providedParkingSpaces", state.program.providedParkingSpaces);
  setIfUntouched("openSpaceM2", state.program.openSpaceM2);
  setIfUntouched("permeableOpenSpaceM2", state.program.permeableOpenSpaceM2);
}

function syncSmartDefaults(): void {
  state.program = applySmartDefaults(state.program, state.roadEdges, state.touchedAdvancedFields);
  updateComputedFieldDisplays();
}

function renderRoadEdges(): void {
  if (!state.plotRingLngLat) {
    roadEdgesSectionEl.innerHTML = "";
    return;
  }
  roadEdgesSectionEl.innerHTML = `
    <h3>Road-facing edges</h3>
    <p class="field-hint road-intro-hint">Mark every edge that borders a street, and enter that road's width (check Google Maps if unsure).</p>
    ${roadEdgePanelHtml(state.plotRingLngLat, state.roadEdges)}`;
}

function onRingChange(ring: Ring | null): void {
  state.plotRingLngLat = ring;
  setSiteClearance(ring);
  if (ring) {
    state.roadEdges = realignRoadEdges(ring, state.roadEdges);
  } else {
    state.roadEdges = [];
    state.touchedAdvancedFields = new Set();
  }
  syncSmartDefaults();
  renderRoadEdges();
  scheduleRecompute();
}

async function recompute(): Promise<void> {
  if (!state.plotRingLngLat) {
    renderer.clear();
    computeStatusEl.hidden = true;
    resultContentEl.innerHTML = `<p class="hint">Draw a plot on the map to compute its legal envelope.</p>`;
    return;
  }

  const plotRingMeters = projectRing(state.plotRingLngLat);
  const roadEdgeInputs = toRoadEdgeInputs(state.roadEdges);
  const program = toBuildingProgram(state.program);

  const result = await runPipeline({
    plotRing: plotRingMeters,
    roadEdgeInputs,
    buildingHeightM: state.program.buildingHeightM,
    declaredGfaM2: state.program.declaredGfaM2,
    program,
  });

  computeStatusEl.hidden = true;

  if ("type" in result) {
    renderer.clear();
    resultContentEl.innerHTML = errorPanelHtml(result as PipelineError);
    return;
  }

  const pipelineResult = result as PipelineResult;
  renderer.renderResult(
    pipelineResult,
    {
      showEnvelope: state.showEnvelope,
      showDesign: state.showDesign,
      activeDesignIndex: state.activeDesignIndex,
    },
    state.plotRingLngLat,
  );
  resultContentEl.innerHTML = resultPanelHtml(pipelineResult);
}

map.on("load", () => {
  renderer.ensureLayers();
  renderProgramForm();

  const drawingController = createDrawing(map, onRingChange);
  (window as unknown as { __draw: typeof drawingController.draw }).__draw = drawingController.draw;

  document.querySelector<HTMLButtonElement>("#new-plot-btn")!.addEventListener("click", () => {
    drawingController.newPlot();
  });

  document.querySelectorAll<HTMLButtonElement>(".preset-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      const preset = PRESETS.find((p) => p.id === btn.getAttribute("data-preset-id"));
      if (!preset) return;

      // Clearing then re-adding as a real Terra Draw feature (rather than only
      // writing to `state`) keeps Terra Draw's own internal store in sync, so
      // "New plot" and vertex-dragging on the loaded preset keep working.
      // Terra Draw's store rejects features with more than ~9 decimal places
      // (its default coordinatePrecision) — proj4's UTM round-trip produces
      // many more, so round before handing coordinates to addFeatures.
      const round = (n: number) => Math.round(n * 1e8) / 1e8;
      const closedRing = ensureClosedRing(preset.ringLngLat) as [number, number][];

      drawingController.draw.clear();
      drawingController.draw.addFeatures([
        {
          type: "Feature",
          id: crypto.randomUUID(),
          geometry: {
            type: "Polygon",
            coordinates: [closedRing.map(([lng, lat]) => [round(lng), round(lat)])],
          },
          properties: { mode: "polygon" },
        },
      ]);
      drawingController.draw.setMode("select");

      // The "change" event fired by addFeatures already ran onRingChange via
      // drawing.ts's listener, which set state.plotRingLngLat and reset
      // state.roadEdges to defaults — now overlay this preset's actual values.
      state.roadEdges = preset.roadEdges;
      state.touchedAdvancedFields = new Set();
      state.program = { ...defaultProgram(), ...preset.program };
      syncSmartDefaults();
      renderRoadEdges();
      renderProgramForm();
      scheduleRecompute();

      map.flyTo({ center: preset.centerLngLat, zoom: 17.5 });
    });
  });

  document.querySelector<HTMLInputElement>("#toggle-envelope")!.addEventListener("change", (e) => {
    state.showEnvelope = (e.target as HTMLInputElement).checked;
    scheduleRecompute();
  });
  document.querySelector<HTMLInputElement>("#toggle-design")!.addEventListener("change", (e) => {
    state.showDesign = (e.target as HTMLInputElement).checked;
    scheduleRecompute();
  });
  document.querySelector<HTMLInputElement>("#toggle-zone-badge")!.addEventListener("change", (e) => {
    const badge = document.querySelector<HTMLElement>(".zone-badge");
    if (badge) badge.hidden = !(e.target as HTMLInputElement).checked;
  });
  document.querySelector<HTMLSelectElement>("#design-select")!.addEventListener("change", (e) => {
    state.activeDesignIndex = (e.target as HTMLSelectElement).value === "1" ? 1 : 0;
    scheduleRecompute();
  });

  roadEdgesSectionEl.addEventListener("input", (e) => {
    const target = e.target as HTMLInputElement;
    if (!target.hasAttribute("data-edge-field")) return;
    state.roadEdges = applyRoadEdgeInputChange(state.roadEdges, target);
    if (target.getAttribute("data-edge-field") === "isRoadFacing") renderRoadEdges();
    syncSmartDefaults();
    scheduleRecompute();
  });

  // Clicking a building-type segmented button writes its value into the hidden
  // [data-field="use"] input and dispatches a bubbling "change" so the existing
  // delegated program-section listener below handles it exactly like any other
  // field change (re-render, smart defaults, recompute).
  programSectionEl.addEventListener("click", (e) => {
    const btn = (e.target as HTMLElement).closest<HTMLButtonElement>(".use-option");
    if (!btn) return;
    const value = btn.getAttribute("data-use-option");
    const hidden = programSectionEl.querySelector<HTMLInputElement>('[data-field="use"]');
    if (!hidden || !value || hidden.value === value) return;
    hidden.value = value;
    hidden.dispatchEvent(new Event("change", { bubbles: true }));
  });

  // "toggle" doesn't bubble, but a capture-phase listener still sees it on its
  // way down to the <details> element, so this persists open/closed state
  // across the full re-renders renderProgramForm() does on other changes.
  programSectionEl.addEventListener(
    "toggle",
    (e) => {
      const details = e.target as HTMLElement;
      if (details.matches(".advanced-disclosure")) {
        state.advancedExpanded = (details as HTMLDetailsElement).open;
      }
    },
    true,
  );

  // Fields whose markup conditionally shows/hides OTHER fields (e.g. picking "hotel"
  // reveals a Rooms input) need a full form re-render on change; every other field
  // just needs its value read back into state.program.
  const fieldsRequiringRerender = [
    '[data-field="use"]',
    '[data-field="nearTransit"]',
    '[data-field="lowIncomeEnabled"]',
    '[data-field="transitParkingEnabled"]',
    '[data-field="waterRetentionEnabled"]',
    '[data-field="usesMechanicalVentilation"]',
  ].join(", ");

  function markTouchedIfComputedField(target: HTMLElement): void {
    const field = target.getAttribute("data-field");
    if (isTouchableField(field)) state.touchedAdvancedFields.add(field);
  }

  programSectionEl.addEventListener("input", (e) => {
    markTouchedIfComputedField(e.target as HTMLElement);
    state.program = readProgramFormFromDom(programSectionEl, state.program);
    syncSmartDefaults();
    scheduleRecompute();
  });
  programSectionEl.addEventListener("change", (e) => {
    const target = e.target as HTMLElement;
    markTouchedIfComputedField(target);
    state.program = readProgramFormFromDom(programSectionEl, state.program);
    syncSmartDefaults();
    if (target.matches(fieldsRequiringRerender)) renderProgramForm();
    scheduleRecompute();
  });
});
