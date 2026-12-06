import type { Map as MapLibreMap } from "maplibre-gl";
import { TerraDraw, TerraDrawPolygonMode, TerraDrawSelectMode } from "terra-draw";
import { TerraDrawMapLibreGLAdapter } from "terra-draw-maplibre-gl-adapter";
import { ensureCCW, ensureOpenRing, type Ring } from "../engine/geo/polygonUtils";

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
          fillColor: "#c1542c",
          fillOpacity: 0.2,
          outlineColor: "#c1542c",
          outlineWidth: 4.5,
          closingPointWidth: 6,
          closingPointColor: "#c1542c",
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
          selectedPolygonColor: "#c1542c",
          selectedPolygonFillOpacity: 0.2,
          selectedPolygonOutlineColor: "#c1542c",
          selectedPolygonOutlineWidth: 4.5,
          selectionPointWidth: 7,
          selectionPointColor: "#ffffff",
          selectionPointOutlineColor: "#c1542c",
          selectionPointOutlineWidth: 3,
          midPointColor: "#dda488",
          midPointOutlineColor: "#c1542c",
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
