import "./style.css";
import { projectRing } from "../engine/geo/projection";
import type { Ring } from "../engine/geo/polygonUtils";
import { runPipeline } from "../engine/pipeline/runPipeline";
import type { PipelineError, PipelineResult } from "../engine/pipeline/types";
import { createDrawing } from "./drawing";
import { createMap } from "./mapSetup";
import { programFormHtml, readProgramFormFromDom, toBuildingProgram } from "./programForm";
import {
  applyRoadEdgeInputChange,
  realignRoadEdges,
  roadEdgePanelHtml,
  toRoadEdgeInputs,
} from "./roadEdgePanel";
import { errorPanelHtml, ResultRenderer, resultPanelHtml } from "./resultRenderer";
import { applySmartDefaults, isTouchableField, type TouchedField } from "./smartDefaults";
import { initialState, type AppState } from "./state";

// Panel structure, 2026-12-07 feedback (three asks, applied together):
// 1. Drop the "Deterministic rules engine..." trust-badge line entirely.
// 2. The zone callout ("Zone badge") moves to the very top of the panel and
//    is relabeled "Zone Description" rather than reading as the page title.
// 3. The actual page title isn't zone-specific anymore (that's now the zone
//    description's own job) — renamed to describe what the tool DOES
//    (model a plot into a buildable massing), not which zone it's locked to.
// The + New plot action and short instructions live inside the sidebar so
// first-time users can find both without scanning the map or another panel.
const appEl = document.querySelector<HTMLDivElement>("#app")!;
appEl.innerHTML = `
  <div id="map">
    <p class="camera-hint">Left-drag to look around · Right-drag to pan · Scroll to zoom</p>
    <button id="help-btn" class="fab-help" type="button" title="How to use this" aria-label="How to use this">?</button>
    <div id="instructions-overlay" class="instructions-overlay" hidden>
      <div class="instructions-card">
        <h3>How to use this tool</h3>
        <ol>
          <li>Press <strong>+ New plot</strong>, then click around your plot. Click the first corner again to close it. Press <strong>Esc</strong> to cancel.</li>
          <li>Mark which edges face a street and enter each road's width in metres.</li>
          <li>Choose a building type, height, and total floor area. Check clause results and the binding constraint.</li>
        </ol>
        <button id="instructions-close-btn" type="button">Got it</button>
      </div>
    </div>
  </div>
  <button id="panel-toggle-btn" type="button" class="panel-toggle-btn" title="Collapse panel" aria-label="Collapse panel">&#8250;</button>
  <div id="panel">
    <header class="sidebar-header">
      <div class="sidebar-title">
        <h1>Site Massing Studio</h1>
        <h2>See what you can build on your Bangkok plot.</h2>
      </div>
      <button id="new-plot-btn" class="fab-new-plot" type="button" title="New plot" aria-label="New plot">
        <span aria-hidden="true">+</span><span>New plot</span>
      </button>
    </header>

    <section class="sidebar-instructions" aria-labelledby="instructions-heading">
      <h3 id="instructions-heading">How to start</h3>
      <ol>
        <li><strong>Draw.</strong> Press <strong>+ New plot</strong>. Click each corner; click the first corner to close. <strong>Esc</strong> cancels.</li>
        <li><strong>Set roads.</strong> Tick edges facing a street. Enter the road width in metres.</li>
        <li><strong>Choose a building.</strong> Set type, height, and total floor area. <em>Advanced</em> holds extra checks.</li>
        <li><strong>Read results.</strong> Results update live. Check PASS / FAIL, clause references, and the <strong>binding constraint</strong>.</li>
      </ol>
      <p class="camera-help"><strong>Move around:</strong> left-drag rotate · right-drag pan · scroll zoom. <button id="frame-plot-btn" type="button">Frame plot</button> zooms to your plot; <strong>Reset view</strong> restores the viewing angle.</p>
      <p class="camera-help"><strong>Show</strong> hides other areas; <strong>Design</strong> switches concepts.</p>
    </section>

    <p class="zone-badge"><span class="zone-badge-swatch" aria-hidden="true"></span><span><strong>Zone พ.3:</strong> city-centre commercial, shown <strong>red</strong> on Bangkok's official zoning map. Confirm your plot is coded พ.3; zone isn't auto-detected.</span></p>
    <div class="layer-toggles">
      <label><input type="checkbox" id="toggle-envelope" checked> Legal envelope</label>
      <label><input type="checkbox" id="toggle-design" checked> Concept design massing</label>
      <label><input type="checkbox" id="toggle-zone-badge" checked> Zone description</label>
      <label>Show
        <select id="context-filter">
          <option value="all">All areas</option>
          <option value="site">Site only (hide other zones)</option>
        </select>
      </label>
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
const { map, setSiteClearance, setContextVisible } = createMap(mapEl);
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

function framePlot(): void {
  const ring = state.plotRingLngLat;
  if (!ring || ring.length < 3) return;
  let minLng = Infinity, minLat = Infinity, maxLng = -Infinity, maxLat = -Infinity;
  for (const [lng, lat] of ring) {
    if (lng < minLng) minLng = lng;
    if (lng > maxLng) maxLng = lng;
    if (lat < minLat) minLat = lat;
    if (lat > maxLat) maxLat = lat;
  }
  if (![minLng, minLat, maxLng, maxLat].every(Number.isFinite)) return;
  const rightInset = Math.min(430, Math.max(48, mapEl.clientWidth * 0.33));
  map.fitBounds(
    [[minLng, minLat], [maxLng, maxLat]],
    {
      padding: { top: 64, right: rightInset, bottom: 64, left: 64 },
      maxZoom: 21,
      duration: 700,
    },
  );
}

function onRingChange(ring: Ring | null): void {
  const wasEmpty = !state.plotRingLngLat;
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
  if (ring && wasEmpty) framePlot();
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

  document.querySelector<HTMLButtonElement>("#frame-plot-btn")!.addEventListener("click", () => {
    framePlot();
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
  document.querySelector<HTMLSelectElement>("#context-filter")!.addEventListener("change", (e) => {
    setContextVisible((e.target as HTMLSelectElement).value !== "site");
  });

  const instructionsOverlay = document.querySelector<HTMLDivElement>("#instructions-overlay")!;
  function closeInstructions(): void {
    instructionsOverlay.hidden = true;
  }
  document.querySelector<HTMLButtonElement>("#help-btn")!.addEventListener("click", () => {
    instructionsOverlay.hidden = false;
  });
  document.querySelector<HTMLButtonElement>("#instructions-close-btn")!.addEventListener("click", closeInstructions);
  instructionsOverlay.addEventListener("click", (e) => {
    if (e.target === instructionsOverlay) closeInstructions();
  });
  window.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !instructionsOverlay.hidden) closeInstructions();
  });

  const panelToggleBtn = document.querySelector<HTMLButtonElement>("#panel-toggle-btn")!;
  panelToggleBtn.addEventListener("click", () => {
    const collapsed = appEl.classList.toggle("panel-collapsed");
    panelToggleBtn.innerHTML = collapsed ? "&#8249;" : "&#8250;";
    panelToggleBtn.title = collapsed ? "Expand panel" : "Collapse panel";
    panelToggleBtn.setAttribute("aria-label", panelToggleBtn.title);
    // The map's own canvas is sized to its container; collapsing/expanding
    // changes that container's width, so MapLibre needs an explicit resize
    // (it has no ResizeObserver of its own on the container here) — without
    // this the map keeps rendering at its old width until the next zoom/pan.
    setTimeout(() => map.resize(), 200);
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
