import type { Map as MapLibreMap } from "maplibre-gl";
import { TerraDraw, TerraDrawPolygonMode, TerraDrawSelectMode } from "terra-draw";
import { TerraDrawMapLibreGLAdapter } from "terra-draw-maplibre-gl-adapter";
import { ensureCCW, ensureOpenRing, type Ring } from "../engine/geo/polygonUtils";
import { PLOT_VIOLET, PLOT_VIOLET_LIGHT } from "./plotPalette";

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
 * Colors (2026-12-07 feedback): the drawing/selection outline and corner
 * markers were the app's own rust accent (#c1542c) — orange, and clashing
 * once the map's own site-boundary line and massing moved to a blue/purple
 * family. Recolored to the same monochromatic violet palette as the rest of
 * the drawn plot (see ./plotPalette.ts) so the whole plot — while drawing,
 * selected, and rendered on the map — reads as one deliberate color story
 * instead of three unrelated accent colors.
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
          fillColor: PLOT_VIOLET,
          fillOpacity: 0.2,
          outlineColor: PLOT_VIOLET,
          outlineWidth: 4.5,
          closingPointWidth: 6,
          closingPointColor: PLOT_VIOLET,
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
          selectedPolygonColor: PLOT_VIOLET,
          selectedPolygonFillOpacity: 0.2,
          selectedPolygonOutlineColor: PLOT_VIOLET,
          selectedPolygonOutlineWidth: 4.5,
          selectionPointWidth: 7,
          selectionPointColor: "#ffffff",
          selectionPointOutlineColor: PLOT_VIOLET,
          selectionPointOutlineWidth: 3,
          // Lighter tint (not the old warm peach #dda488) so the midpoint
          // handle still stands out from the primary violet line without
          // reintroducing an unrelated hue.
          midPointColor: PLOT_VIOLET_LIGHT,
          midPointOutlineColor: PLOT_VIOLET,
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

  draw.start();
  draw.setMode("polygon");

  return {
    draw,
    newPlot() {
      draw.clear();
      onRingChange(null);
      draw.setMode("polygon");
    },
  };
}
