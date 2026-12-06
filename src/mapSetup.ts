import { Map as MapLibreMap, NavigationControl, setWorkerUrl } from "maplibre-gl";
// @ts-expect-error -- Vite's ?worker&url query suffix has no type declaration; this is the
// exact pattern OpenFreeMap's own quickstart docs (openfreemap.org/quick_start) give for Vite.
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url";
import "maplibre-gl/dist/maplibre-gl.css";

setWorkerUrl(workerUrl);

/** Verified live via `curl https://tiles.openfreemap.org/styles/liberty` (2026-12-06) — this
 * style's own layers include a "building-3d" fill-extrusion layer (source-layer "building",
 * minzoom 14, paint using render_min_height/render_height), so surrounding context buildings
 * render in 3D automatically once the map is pitched; no extra layer is added for that here. */
export const OPENFREEMAP_LIBERTY_STYLE = "https://tiles.openfreemap.org/styles/liberty";

/** Phrom Phong, Bangkok — real BTS-station-adjacent CBD coordinates, a plausible พ.3
 * (yellow, low-density residential/mixed) context for a drawn plot. */
export const BANGKOK_CENTER: [number, number] = [100.5695, 13.7308];

export function createMap(container: HTMLElement): MapLibreMap {
  const map = new MapLibreMap({
    container,
    style: OPENFREEMAP_LIBERTY_STYLE,
    center: BANGKOK_CENTER,
    zoom: 18,
    pitch: 55,
    bearing: -17,
    canvasContextAttributes: { antialias: true },
  });
  map.addControl(new NavigationControl({ visualizePitch: true }), "top-left");

  // Believable warm-ish directional light (afternoon sun from the southwest,
  // moderate elevation) so extruded buildings/envelope/massing read as solid
  // 3D forms instead of flat silhouettes. maplibre-gl 6.21.0's LightSpecification
  // (verified against this project's installed @maplibre/maplibre-gl-style-spec
  // type defs, not guessed) is anchor/position/color/intensity — no separate
  // per-layer light config exists, this is map-wide.
  map.on("style.load", () => {
    map.setLight({
      anchor: "map",
      color: "#fff1e0",
      intensity: 0.4,
      position: [1.5, 215, 45],
    });
    declutterBasemapPois(map);
    recolorContextBuildings(map);
  });

  return map;
}

/**
 * Liberty's own "building-3d" fill-extrusion layer (source-layer "building",
 * confirmed present in the fetched style — see OPENFREEMAP_LIBERTY_STYLE's own
 * comment) renders every surrounding building at the same default blue-gray.
 * Recolored to the palette's quiet context-gray and given the same vertical
 * gradient as this tool's own extrusions, but left more transparent than the
 * plot/envelope/massing layers so the eye goes to the subject, not the city
 * around it.
 */
function recolorContextBuildings(map: MapLibreMap): void {
  if (!map.getLayer("building-3d")) return;
  map.setPaintProperty("building-3d", "fill-extrusion-color", "#aeb4bc");
  map.setPaintProperty("building-3d", "fill-extrusion-opacity", 0.75);
  map.setPaintProperty("building-3d", "fill-extrusion-vertical-gradient", true);
}

/**
 * Hides OpenFreeMap Liberty's own POI symbol layers (restaurant/shop/amenity
 * icons — source-layer "poi" in this style, confirmed by fetching
 * https://tiles.openfreemap.org/styles/liberty directly and listing every
 * layer's id/source-layer/type: poi_r20/poi_r7/poi_r1/poi_transit are the only
 * ones on source-layer "poi"), which otherwise clutter a close-in, pitched
 * site view like a consumer navigation app. Matched by source-layer rather
 * than those exact ids so a future Liberty style revision with renamed POI
 * layers is still caught. Road lines/labels, place labels, water, parks and
 * building footprints are untouched — those still matter for site context.
 */
function declutterBasemapPois(map: MapLibreMap): void {
  for (const layer of map.getStyle().layers ?? []) {
    if ("source-layer" in layer && layer["source-layer"] === "poi") {
      map.setLayoutProperty(layer.id, "visibility", "none");
    }
  }
}
