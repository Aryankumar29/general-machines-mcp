import type { ExpressionSpecification, GeoJSONSource } from "maplibre-gl";
import { Map as MapLibreMap, NavigationControl, setWorkerUrl } from "maplibre-gl";
import type { Feature, FeatureCollection, Polygon } from "geojson";
// @ts-expect-error -- Vite's ?worker&url query suffix has no type declaration; this is the
// exact pattern OpenFreeMap's own quickstart docs (openfreemap.org/quick_start) give for Vite.
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url";
import "maplibre-gl/dist/maplibre-gl.css";
import { OrbitControl } from "./orbitControl";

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
    zoom: 17.5,
    pitch: 56,
    bearing: -17,
    canvasContextAttributes: { antialias: true },
  });
  map.addControl(new NavigationControl({ visualizePitch: true }), "top-left");
  map.addControl(new OrbitControl(), "top-right");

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
    setAtmosphericSky(map);
    declutterBasemapPois(map);
    recolorContextBuildings(map);
    widenRoadsAndDeepenLandscape(map);
    restyleSidewalks(map);
    addBuildingFacadeBands(map);
  });

  return map;
}

/**
 * Golden-hour sky so the map doesn't just end at a flat edge past the last
 * tile. Only `sky-color`/`horizon-color` are set — confirmed against this
 * project's installed @maplibre/maplibre-gl-style-spec type defs
 * (SkySpecification in src/types.g.ts) that these two work standalone;
 * `fog-color` is documented there as "Requires 3D terrain", which this map
 * doesn't use, so it's deliberately left unset.
 */
function setAtmosphericSky(map: MapLibreMap): void {
  map.setSky({
    "sky-color": "#a9c0d6",
    "horizon-color": "#f3cf9e",
  });
}

/**
 * Liberty's own "building-3d" fill-extrusion layer (source-layer "building",
 * confirmed present in the fetched style — see OPENFREEMAP_LIBERTY_STYLE's own
 * comment) renders every surrounding building at the same default blue-gray.
 *
 * A first pass keyed color off `["id"]` inside the paint expression itself
 * (`["match", ["%", ["abs", ["id"]], N], ...]`) — that's valid style-spec
 * syntax and `getPaintProperty` echoed it back correctly, but it does NOT
 * actually bind per-feature in this renderer: proven by swapping in a stark
 * 50/50 red/blue split keyed the same way and getting 100% red regardless of
 * id parity. `["id"]` isn't one of the inputs this build's data-driven paint
 * pipeline re-evaluates per vertex; only real vector-tile *properties*
 * (`["get", ...]`) and `["feature-state", ...]` do, confirmed the same way
 * (a forced single feature-state bucket painted 100% of buildings that color).
 * This now drives color off `feature-state`, assigned per real feature `id`
 * via `setFeatureState` — same deterministic id-based hash, just wired
 * through the mechanism that actually renders per-feature.
 *
 * Also found while pixel-verifying: in this specific tile data, many
 * visually-separate-looking rooftops are tile-clipped fragments of ONE
 * real merged multi-building polygon (confirmed via queryRenderedFeatures:
 * one id alone accounted for 10 of 19 on-screen fragments in one test view).
 * That one feature can only ever legitimately be one color — that's the
 * correct rendering of one real entity, not a variation bug. The fix below
 * maximizes real variety across however many *distinct* features are
 * actually present, respread across 6 hues ~60-70deg apart around the full
 * wheel (terracotta/sage/slate-blue/dusty-rose/sandstone/violet-gray — real
 * facade-material families) so distinct buildings read as clearly different,
 * each still ≤32% saturation (quieter than the envelope's blue at ~50% sat).
 */
function recolorContextBuildings(map: MapLibreMap): void {
  const layer = map.getLayer("building-3d");
  if (!layer) return;

  map.setPaintProperty("building-3d", "fill-extrusion-color", [
    "match",
    ["feature-state", "colorBucket"],
    0,
    "hsl(25, 32%, 58%)", // terracotta / weathered brick
    1,
    "hsl(95, 14%, 62%)", // sage / aged render patina
    2,
    "hsl(200, 18%, 66%)", // cool slate-blue / concrete
    3,
    "hsl(340, 16%, 66%)", // dusty rose / faded red clay
    4,
    "hsl(50, 28%, 74%)", // sandstone / ochre
    "hsl(265, 10%, 60%)", // 5, and fallback for not-yet-assigned features
  ]);
  map.setPaintProperty("building-3d", "fill-extrusion-opacity", 0.85);
  map.setPaintProperty("building-3d", "fill-extrusion-vertical-gradient", true);

  const source = layer.source;
  const sourceLayer = layer.sourceLayer;
  const assignedIds = new Set<number>();

  // Each pan/zoom/flyTo loads different tiles with different features, so
  // this re-runs on every `idle` (cheap: the Set skips ids already assigned)
  // rather than once at startup, to keep newly-loaded buildings colored too.
  function assignVisibleBuildingColors(): void {
    const features = map.queryRenderedFeatures(undefined, { layers: ["building-3d"] });
    for (const feature of features) {
      if (typeof feature.id !== "number" || assignedIds.has(feature.id)) continue;
      assignedIds.add(feature.id);
      map.setFeatureState(
        { source, sourceLayer, id: feature.id },
        { colorBucket: Math.abs(feature.id) % 6 },
      );
    }
  }
  assignVisibleBuildingColors();
  map.on("idle", assignVisibleBuildingColors);
}

/** `["interpolate", ["exponential", 1.2], ["zoom"], ...stops]`, matching the
 * exponential base OpenFreeMap Liberty's own road layers already use (so the
 * boosted widths blend smoothly with the untouched low-zoom behavior). */
function zoomWidth(stops: number[]): ExpressionSpecification {
  return ["interpolate", ["exponential", 1.2], ["zoom"], ...stops] as ExpressionSpecification;
}

function setWidthIfPresent(map: MapLibreMap, layerId: string, stops: number[]): void {
  if (!map.getLayer(layerId)) return;
  map.setPaintProperty(layerId, "line-width", zoomWidth(stops));
}

/**
 * At this tool's pitch (56°) and working zoom (~17.5), OpenFreeMap Liberty's
 * own road widths (verified by fetching
 * https://tiles.openfreemap.org/styles/liberty directly and reading each
 * road layer's `line-width` stops) render only a few px wide on screen —
 * nowhere near enough to read as a clear colored band once tall building
 * extrusions fill most of the frame. Stops below 16 are left exactly as
 * Liberty's own values (so the look is unchanged at city-wide zoom); from 16
 * up, each class is widened to roughly 1.8-2.5x its stock width, keeping the
 * stock colors (warm cream/white fill, tan `#e9ac77`/`#cfcdca` casing) since
 * those are already good, just not big enough to see. Water/park/landcover
 * colors are deepened the same way: same hue, richer saturation, so they read
 * as confident colors instead of washed-out pastels.
 */
function widenRoadsAndDeepenLandscape(map: MapLibreMap): void {
  setWidthIfPresent(map, "road_trunk_primary", [5, 0, 7, 1, 14, 6, 16, 16, 18, 26, 20, 36]);
  setWidthIfPresent(map, "road_trunk_primary_casing", [
    5, 0.4, 7, 1.75, 14, 8, 16, 20, 18, 32, 20, 44,
  ]);
  setWidthIfPresent(map, "road_secondary_tertiary", [6.5, 0, 8, 0.5, 14, 5, 16, 12, 18, 20, 20, 28]);
  setWidthIfPresent(map, "road_secondary_tertiary_casing", [
    8, 1.5, 14, 7, 16, 16, 18, 26, 20, 36,
  ]);
  setWidthIfPresent(map, "road_minor", [13.5, 0, 14, 2.5, 16, 10, 18, 16, 20, 24]);
  setWidthIfPresent(map, "road_minor_casing", [12, 0.5, 13, 1, 14, 4, 16, 12, 18, 20, 20, 28]);
  setWidthIfPresent(map, "road_major_rail", [14, 0.4, 15, 0.75, 16, 2, 20, 4]);
  setWidthIfPresent(map, "road_major_rail_hatching", [14.5, 0, 15, 3, 16, 5, 20, 9]);
  setWidthIfPresent(map, "road_transit_rail", [14, 0.4, 15, 0.75, 16, 2, 20, 4]);
  setWidthIfPresent(map, "road_transit_rail_hatching", [14.5, 0, 15, 3, 16, 5, 20, 9]);

  if (map.getLayer("water")) {
    map.setPaintProperty("water", "fill-color", "rgb(94, 154, 235)");
  }
  if (map.getLayer("park")) {
    map.setPaintProperty("park", "fill-color", "#bfe0a0");
    map.setPaintProperty("park", "fill-opacity", 0.85);
  }
  if (map.getLayer("landcover_grass")) {
    map.setPaintProperty("landcover_grass", "fill-color", "rgba(150, 200, 115, 1)");
    map.setPaintProperty("landcover_grass", "fill-opacity", 0.45);
  }
  if (map.getLayer("landcover_wood")) {
    map.setPaintProperty("landcover_wood", "fill-color", "hsla(98, 61%, 58%, 0.75)");
    map.setPaintProperty("landcover_wood", "fill-opacity", 0.5);
  }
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

/**
 * Liberty's own "road_path_pedestrian" layer (source-layer "transportation",
 * confirmed in the fetched style JSON — `class` includes footway/pedestrian
 * paths, minzoom 14) already draws real OSM footway geometry, but styled as
 * a thin white dashed line indistinguishable from a generic path marking.
 * Recolored to a distinct pale concrete tone and widened so real sidewalks
 * read as their own surface alongside the road, not just a dashed overlay.
 */
function restyleSidewalks(map: MapLibreMap): void {
  if (!map.getLayer("road_path_pedestrian")) return;
  map.setPaintProperty("road_path_pedestrian", "line-color", "#d9d4c4");
  map.setPaintProperty(
    "road_path_pedestrian",
    "line-width",
    zoomWidth([14, 1, 16, 4, 18, 7, 20, 11]),
  );
}

const FACADE_SOURCE = "building-facade-bands-source";
const FACADE_LAYER = "building-facade-bands-layer";

// Real per-building floor-to-floor height isn't in OpenFreeMap's data (OSM
// building footprints carry only render_height/render_min_height, no floor
// count) — 3.3m is a standard architectural floor-to-floor convention for
// generic mixed low/mid-rise stock, consistent in spirit with this tool's own
// FLOOR_TO_CEILING_MIN_M values (engine/rules/zones/por3.ts: 2.6-3.5m per
// use), just unlabeled-use here since ambient context buildings have none.
const CONTEXT_FLOOR_HEIGHT_M = 3.3;
const BAND_THICKNESS_M = 0.7;

// A first version hue-matched each band to its building's own bucket, just
// darkened ~20pts lightness — invisible in practice (confirmed with a
// stark-magenta test layer that WAS clearly visible, isolating the problem
// to contrast, not geometry/z-fighting): building-3d's own
// `fill-extrusion-vertical-gradient` already darkens each wall progressively
// toward its base, so a hue-matched "darkened" band blended into whatever
// the gradient had already done to the wall at that height. A real floor-slab
// shadow line isn't tinted to the facade's hue anyway — it's just a neutral
// shadow — so this uses one plain near-black band color at high opacity,
// which reads as a shadow line regardless of the wall's own gradient state.
const FACADE_BAND_COLOR = "#1a1410";
const FACADE_BAND_OPACITY = 0.7;
const PARAPET_CAP_COLOR = "hsl(40, 15%, 88%)";

function outerRing(geometry: GeoJSON.Geometry): [number, number][] | null {
  if (geometry.type === "Polygon") return geometry.coordinates[0] as [number, number][];
  if (geometry.type === "MultiPolygon") return geometry.coordinates[0]?.[0] as [number, number][];
  return null;
}

// Extruding a band from the exact same ring as the building's own wall below
// it puts two surfaces exactly coplanar at the same depth — classic z-fighting,
// and the band loses that fight (confirmed: 68 band features rendered on
// screen yet zero were visible in a tight screenshot of a tall tower). Needs
// the ring pushed outward by a small real-world distance so the band sits
// just proud of the wall instead of flush with it. `@turf/turf`'s `buffer`
// was tried first but produced a degenerate sliver ring at this sub-meter
// scale (confirmed: consecutive output coordinates differed by ~3.6cm with
// IDENTICAL longitude — not a real offset, a broken one). This instead scales
// each vertex radially outward from the ring's own centroid by a fixed real
// distance, converting meters to degrees locally via the standard
// meters-per-degree-latitude constant (111320) cosine-scaled for longitude —
// simple, has no small-scale failure mode, and is more than precise enough
// for a 0.2m cosmetic offset.
function outsetRing(ring: [number, number][]): [number, number][] {
  if (ring.length < 3) return ring;
  const offsetMeters = 0.2;
  let cx = 0;
  let cy = 0;
  for (const [x, y] of ring) {
    cx += x;
    cy += y;
  }
  cx /= ring.length;
  cy /= ring.length;
  const metersPerDegLat = 111320;
  const metersPerDegLng = 111320 * Math.cos((cy * Math.PI) / 180);
  return ring.map(([x, y]) => {
    const dxMeters = (x - cx) * metersPerDegLng;
    const dyMeters = (y - cy) * metersPerDegLat;
    const dist = Math.hypot(dxMeters, dyMeters) || 1;
    const scale = (dist + offsetMeters) / dist;
    return [cx + (dxMeters * scale) / metersPerDegLng, cy + (dyMeters * scale) / metersPerDegLat];
  });
}

/**
 * Plain box extrusions read as generic blocks regardless of color. Real
 * buildings read as structured because floor slabs cast a visible shadow
 * line up the facade at regular intervals. This adds that as real geometry
 * (not a texture): thin dark horizontal bands stacked up each building's own
 * real footprint at CONTEXT_FLOOR_HEIGHT_M intervals from its own real
 * render_min_height/render_height, plus one lighter band right at the roof
 * edge (a parapet/coping line), in a layer of our own on top of — not
 * replacing — the colored building-3d extrusion underneath.
 */
function addBuildingFacadeBands(map: MapLibreMap): void {
  if (!map.getLayer("building-3d")) return;

  if (!map.getSource(FACADE_SOURCE)) {
    map.addSource(FACADE_SOURCE, {
      type: "geojson",
      data: { type: "FeatureCollection", features: [] } satisfies FeatureCollection,
    });
  }
  if (!map.getLayer(FACADE_LAYER)) {
    map.addLayer({
      id: FACADE_LAYER,
      type: "fill-extrusion",
      source: FACADE_SOURCE,
      paint: {
        "fill-extrusion-base": ["get", "base"],
        "fill-extrusion-height": ["get", "top"],
        "fill-extrusion-color": ["get", "bandColor"],
        "fill-extrusion-opacity": ["get", "bandOpacity"],
      },
    });
  }

  const processedIds = new Set<number>();
  const bandFeatures: Feature<Polygon>[] = [];

  function bandsForBuilding(feature: GeoJSON.Feature): Feature<Polygon>[] {
    const ring = outerRing(feature.geometry);
    if (!ring) return [];
    const props = feature.properties ?? {};
    const minHeight = Number(props.render_min_height ?? 0);
    const maxHeight = Number(props.render_height ?? 0);
    if (!Number.isFinite(maxHeight) || maxHeight - minHeight < CONTEXT_FLOOR_HEIGHT_M * 1.5) {
      return []; // too short for a floor line to read as anything but noise
    }
    const bandRing = outsetRing(ring);
    const bands: Feature<Polygon>[] = [];
    for (
      let base = minHeight + CONTEXT_FLOOR_HEIGHT_M;
      base < maxHeight - 0.5;
      base += CONTEXT_FLOOR_HEIGHT_M
    ) {
      bands.push({
        type: "Feature",
        properties: {
          base,
          top: base + BAND_THICKNESS_M,
          bandColor: FACADE_BAND_COLOR,
          bandOpacity: FACADE_BAND_OPACITY,
        },
        geometry: { type: "Polygon", coordinates: [bandRing] },
      });
    }
    // Parapet/coping line right at the roof edge, lighter and fully opaque so
    // it reads as a cap rather than another shadow line.
    bands.push({
      type: "Feature",
      properties: {
        base: Math.max(minHeight, maxHeight - BAND_THICKNESS_M),
        top: maxHeight,
        bandColor: PARAPET_CAP_COLOR,
        bandOpacity: 1,
      },
      geometry: { type: "Polygon", coordinates: [bandRing] },
    });
    return bands;
  }

  // Same reasoning as recolorContextBuildings' assignVisibleBuildingColors:
  // different tiles load as the user pans, so this re-runs on every `idle`;
  // the Set keeps it cheap by skipping buildings already banded.
  function refreshFacadeBands(): void {
    const features = map.queryRenderedFeatures(undefined, { layers: ["building-3d"] });
    let changed = false;
    for (const feature of features) {
      if (typeof feature.id !== "number" || processedIds.has(feature.id)) continue;
      processedIds.add(feature.id);
      const newBands = bandsForBuilding(feature);
      if (newBands.length) {
        bandFeatures.push(...newBands);
        changed = true;
      }
    }
    if (changed) {
      (map.getSource(FACADE_SOURCE) as GeoJSONSource).setData({
        type: "FeatureCollection",
        features: bandFeatures,
      });
    }
  }
  refreshFacadeBands();
  map.on("idle", refreshFacadeBands);
}
