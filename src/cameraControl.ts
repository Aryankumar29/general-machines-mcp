import type { IControl, Map as MapLibreMap } from "maplibre-gl";

/**
 * Terra Draw's MapLibre adapter (src/drawing.ts constructs it without a
 * `prefixId`) names its own layers `${prefixId}-${geometryType.toLowerCase()}`
 * with "-outline"/"-marker" suffixes for polygon outlines and point markers —
 * confirmed in node_modules/terra-draw-maplibre-gl-adapter's `_addGeoJSONLayer`
 * — and `prefixId` defaults to "td" there. A left-button drag that starts on
 * any of these belongs to Terra Draw's own vertex/feature dragging, not to
 * camera orbit.
 */
const TERRA_DRAW_LAYER_IDS = [
  "td-point",
  "td-point-marker",
  "td-linestring",
  "td-polygon",
  "td-polygon-outline",
];

const BEARING_DEG_PER_PX = 0.3;
const PITCH_DEG_PER_PX = 0.3;
const DRAG_START_THRESHOLD_PX = 3;
const TERRA_DRAW_HIT_TEST_RADIUS_PX = 6;

export interface CameraDefaultView {
  pitch: number;
  bearing: number;
}

type DragMode = "orbit" | "pan";

/**
 * Cursor-only camera control, replacing MapLibre's own dragPan/dragRotate
 * (whose primary-vs-secondary-button bindings are hardcoded inside each
 * handler's internal event filter — see node_modules/maplibre-gl/src/ui/
 * handler/mouse.ts's generateMouse*Handler functions — not exposed as a
 * reconfigurable option, so rebinding orbit to the primary button wasn't
 * possible by reconfiguring them):
 *
 * - Left-drag orbits the camera (horizontal → bearing, vertical → pitch),
 *   unless the drag starts on a Terra Draw feature/handle, which then keeps
 *   its own vertex/polygon drag untouched.
 * - Right-drag pans (right-drag previously drove MapLibre's own default
 *   rotate+pitch gesture here, which already coexisted with Terra Draw, so
 *   repurposing it for pan carries the same coexistence guarantee).
 * - Scroll zooms (rate configured in mapSetup.ts).
 *
 * The only button this control renders is "Reset view", which restores just
 * the pitch/bearing you orbited away from — center and zoom are left alone,
 * so resetting the angle never teleports you away from whatever plot or
 * preset you're currently looking at.
 */
export class FreeOrbitControl implements IControl {
  private map?: MapLibreMap;
  private container?: HTMLDivElement;
  private dragMode: DragMode | null = null;
  private dragStarted = false;
  private startPoint = { x: 0, y: 0 };
  private lastPoint = { x: 0, y: 0 };
  private activePointerId: number | null = null;

  constructor(private readonly defaultView: CameraDefaultView) {}

  onAdd(map: MapLibreMap): HTMLElement {
    this.map = map;
    map.dragPan.disable();
    map.dragRotate.disable();

    const canvas = map.getCanvas();
    canvas.addEventListener("pointerdown", this.onPointerDown);
    canvas.addEventListener("contextmenu", this.onContextMenu);

    const container = document.createElement("div");
    container.className = "maplibregl-ctrl maplibregl-ctrl-group reset-view-control";
    const button = document.createElement("button");
    button.type = "button";
    button.title = "Reset view";
    button.setAttribute("aria-label", "Reset view");
    button.textContent = "Reset view";
    button.addEventListener("click", () => this.resetView());
    container.append(button);
    this.container = container;

    return container;
  }

  onRemove(): void {
    const map = this.map;
    if (map) {
      map.getCanvas().removeEventListener("pointerdown", this.onPointerDown);
      map.getCanvas().removeEventListener("contextmenu", this.onContextMenu);
      map.dragPan.enable();
      map.dragRotate.enable();
    }
    window.removeEventListener("pointermove", this.onPointerMove);
    window.removeEventListener("pointerup", this.onPointerUp);
    this.container?.remove();
    this.map = undefined;
  }

  private resetView(): void {
    this.map?.easeTo({
      pitch: this.defaultView.pitch,
      bearing: this.defaultView.bearing,
      duration: 500,
    });
  }

  private onContextMenu = (e: MouseEvent): void => {
    e.preventDefault();
  };

  private startsOnTerraDrawFeature(x: number, y: number): boolean {
    const map = this.map;
    if (!map) return false;
    const layers = TERRA_DRAW_LAYER_IDS.filter((id) => map.getLayer(id));
    if (!layers.length) return false;
    const r = TERRA_DRAW_HIT_TEST_RADIUS_PX;
    const features = map.queryRenderedFeatures(
      [
        [x - r, y - r],
        [x + r, y + r],
      ],
      { layers },
    );
    return features.length > 0;
  }

  private onPointerDown = (e: PointerEvent): void => {
    const map = this.map;
    if (!map || (e.button !== 0 && e.button !== 2)) return;

    const rect = map.getCanvas().getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    if (e.button === 0 && this.startsOnTerraDrawFeature(x, y)) return;

    this.dragMode = e.button === 2 ? "pan" : "orbit";
    this.dragStarted = false;
    this.startPoint = { x, y };
    this.lastPoint = { x, y };
    this.activePointerId = e.pointerId;

    map.getCanvas().setPointerCapture(e.pointerId);
    window.addEventListener("pointermove", this.onPointerMove);
    window.addEventListener("pointerup", this.onPointerUp);
  };

  private onPointerMove = (e: PointerEvent): void => {
    const map = this.map;
    if (!map || e.pointerId !== this.activePointerId || !this.dragMode) return;

    const rect = map.getCanvas().getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;

    if (!this.dragStarted) {
      const dist = Math.hypot(x - this.startPoint.x, y - this.startPoint.y);
      if (dist < DRAG_START_THRESHOLD_PX) return;
      this.dragStarted = true;
    }

    const dx = x - this.lastPoint.x;
    const dy = y - this.lastPoint.y;
    this.lastPoint = { x, y };

    if (this.dragMode === "orbit") {
      const bearing = map.getBearing() + dx * BEARING_DEG_PER_PX;
      const pitch = Math.min(map.getMaxPitch(), Math.max(0, map.getPitch() - dy * PITCH_DEG_PER_PX));
      map.jumpTo({ bearing, pitch });
    } else {
      map.panBy([-dx, -dy], { animate: false });
    }
  };

  private onPointerUp = (e: PointerEvent): void => {
    if (e.pointerId !== this.activePointerId) return;
    try {
      this.map?.getCanvas().releasePointerCapture(e.pointerId);
    } catch {
      // Already released (e.g. pointer left the window) — nothing to clean up.
    }
    window.removeEventListener("pointermove", this.onPointerMove);
    window.removeEventListener("pointerup", this.onPointerUp);
    this.dragMode = null;
    this.dragStarted = false;
    this.activePointerId = null;
  };
}
