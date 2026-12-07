import type { Map as MapLibreMap } from "maplibre-gl";
import { TerraDraw, TerraDrawPolygonMode, TerraDrawSelectMode } from "terra-draw";
import { TerraDrawMapLibreGLAdapter } from "terra-draw-maplibre-gl-adapter";
import { ensureCCW, ensureOpenRing, type Ring } from "../engine/geo/polygonUtils";
import { PLOT_BLUE, PLOT_BLUE_LIGHT } from "./plotPalette";

export interface DrawingController {
  draw: TerraDraw;
  /** Clears the current plot and returns to draw mode. */
  newPlot(): void;
}

/**
 * Terra Draw polygon drawing, bold/high-contrast styling per the plan's
 * "maximally defined polygon" requirement. Only one plot exists at a time —
 * finishing a draw switches to select mode (drag vertices to edit); `newPlot()`
 * clears it to start over, rather than trying to track multiple polygons.
 *
 * Colors (2026-12-07 feedback, two rounds): first the orange/rust accent
 * (#c1542c) was swapped for a violet to match the map's boundary line; a
 * second round of feedback said the orange/blue/black/violet mix "still
 * looks terrible" and asked for one blue family instead. Recolored to the
 * same monochromatic blue palette as the rest of the drawn plot (see
 * ./plotPalette.ts) so the whole plot — while drawing, selected, and
 * rendered on the map — reads as one deliberate color story.
 */
export function createDrawing(
  map: MapLibreMap,
  onRingChange: (ring: Ring | null) => void,
): DrawingController {
  const draw = new TerraDraw({
    adapter: new TerraDrawMapLibreGLAdapter({ map }),
    modes: [
      new TerraDrawPolygonMode({
        styles: {
          fillColor: PLOT_BLUE,
          fillOpacity: 0.2,
          outlineColor: PLOT_BLUE,
          outlineWidth: 4.5,
          closingPointWidth: 6,
          closingPointColor: PLOT_BLUE,
          closingPointOutlineColor: "#ffffff",
          closingPointOutlineWidth: 2,
        },
      }),
      new TerraDrawSelectMode({
        flags: {
          polygon: {
            feature: {
              draggable: true,
              coordinates: { midpoints: true, draggable: true, deletable: true },
            },
          },
        },
        styles: {
          selectedPolygonColor: PLOT_BLUE,
          selectedPolygonFillOpacity: 0.2,
          selectedPolygonOutlineColor: PLOT_BLUE,
          selectedPolygonOutlineWidth: 4.5,
          selectionPointWidth: 7,
          selectionPointColor: "#ffffff",
          selectionPointOutlineColor: PLOT_BLUE,
          selectionPointOutlineWidth: 3,
          // Lighter tint (not the old warm peach #dda488) so the midpoint
          // handle still stands out from the primary line without
          // reintroducing an unrelated hue.
          midPointColor: PLOT_BLUE_LIGHT,
          midPointOutlineColor: PLOT_BLUE,
          midPointWidth: 5,
        },
      }),
    ],
  });

  function extractRing(): Ring | null {
    const snapshot = draw.getSnapshot();
    const polygon = snapshot.find((f) => f.geometry.type === "Polygon");
    if (!polygon) return null;
    const raw = polygon.geometry.coordinates[0] as Ring;
    // ensureCCW always returns a CLOSED ring regardless of its input (see its own
    // implementation) — ensureOpenRing must run AFTER it, not before, to end up with
    // an open ring. The engine's own internal call sites use this same order.
    return ensureOpenRing(ensureCCW(raw));
  }

  draw.on("finish", () => {
    onRingChange(extractRing());
    draw.setMode("select");
  });
  draw.on("change", () => {
    onRingChange(extractRing());
  });

  // Feedback (2026-12-07): the polygon-draw cursor was active immediately on
  // load, before the user asked for it. Starts in "select" mode instead (no
  // features yet, so this is inert — ordinary pan/zoom, no draw cursor);
  // "+" (newPlot, below) is the only thing that enters draw mode.
  draw.start();
  draw.setMode("select");

  // Esc cancels an in-progress draw and returns to the same inert idle state
  // — only while actually in polygon mode, so it doesn't interfere with Esc's
  // other uses (e.g. browser default) once a plot is finished/selected.
  window.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && draw.getMode() === "polygon") {
      draw.clear();
      onRingChange(null);
      draw.setMode("select");
    }
  });

  return {
    draw,
    newPlot() {
      draw.clear();
      onRingChange(null);
      draw.setMode("polygon");
    },
  };
}
