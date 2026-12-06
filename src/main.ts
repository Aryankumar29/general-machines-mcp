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
import { defaultProgram, initialState, type AppState } from "./state";

const appEl = document.querySelector<HTMLDivElement>("#app")!;
appEl.innerHTML = `
  <div id="map"></div>
  <div id="panel">
    <h1>พ.3 Buildable Envelope</h1>
    <p class="trust-badge"><span class="trust-badge-icon" aria-hidden="true">&#9881;</span>Deterministic rules engine — every result traces to a cited clause, not AI-generated.</p>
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
const map = createMap(mapEl);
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
}

function renderRoadEdges(): void {
  if (!state.plotRingLngLat) {
    roadEdgesSectionEl.innerHTML = "";
    return;
  }
  roadEdgesSectionEl.innerHTML = `<h3>Road-facing edges</h3>${roadEdgePanelHtml(state.plotRingLngLat, state.roadEdges)}`;
}

function onRingChange(ring: Ring | null): void {
  state.plotRingLngLat = ring;
  state.roadEdges = ring ? realignRoadEdges(ring, state.roadEdges) : [];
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
  renderer.renderResult(pipelineResult, {
    showEnvelope: state.showEnvelope,
    showDesign: state.showDesign,
    activeDesignIndex: state.activeDesignIndex,
  });
  resultContentEl.innerHTML = resultPanelHtml(pipelineResult);
}

map.on("load", () => {
  renderer.ensureLayers();
  renderProgramForm();

  const drawingController = createDrawing(map, onRingChange);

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
      state.program = { ...defaultProgram(), ...preset.program };
      renderRoadEdges();
      renderProgramForm();
      scheduleRecompute();

      map.flyTo({ center: preset.centerLngLat, zoom: 18 });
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
  document.querySelector<HTMLSelectElement>("#design-select")!.addEventListener("change", (e) => {
    state.activeDesignIndex = (e.target as HTMLSelectElement).value === "1" ? 1 : 0;
    scheduleRecompute();
  });

  roadEdgesSectionEl.addEventListener("input", (e) => {
    const target = e.target as HTMLInputElement;
    if (!target.hasAttribute("data-edge-field")) return;
    state.roadEdges = applyRoadEdgeInputChange(state.roadEdges, target);
    if (target.getAttribute("data-edge-field") === "isRoadFacing") renderRoadEdges();
    scheduleRecompute();
  });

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

  programSectionEl.addEventListener("input", () => {
    state.program = readProgramFormFromDom(programSectionEl, state.program);
    scheduleRecompute();
  });
  programSectionEl.addEventListener("change", (e) => {
    const target = e.target as HTMLElement;
    state.program = readProgramFormFromDom(programSectionEl, state.program);
    if (target.matches(fieldsRequiringRerender)) renderProgramForm();
    scheduleRecompute();
  });
});
