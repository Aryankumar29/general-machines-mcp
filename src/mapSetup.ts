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
  return map;
}
