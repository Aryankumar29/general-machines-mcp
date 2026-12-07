import type { ExpressionSpecification, GeoJSONSource } from "maplibre-gl";
import { Map as MapLibreMap, setWorkerUrl } from "maplibre-gl";
import type { Feature, FeatureCollection, Polygon } from "geojson";
import {
  booleanIntersects,
  buffer as turfBuffer,
  difference as turfDifference,
  featureCollection as turfFeatureCollection,
  polygon as turfPolygon,
} from "@turf/turf";
// @ts-expect-error -- Vite's ?worker&url query suffix has no type declaration; this is the
// exact pattern OpenFreeMap's own quickstart docs (openfreemap.org/quick_start) give for Vite.
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url";
import "maplibre-gl/dist/maplibre-gl.css";
import { type CameraDefaultView, FreeOrbitControl } from "./cameraControl";
import { ensureClosedRing } from "../engine/geo/polygonUtils";
import { PLOT_BLUE, PLOT_BLUE_DARK } from "./plotPalette";

setWorkerUrl(workerUrl);

/** Verified live via `curl https://tiles.openfreemap.org/styles/liberty` (2026-12-06) — this
 * style's own layers include a "building-3d" fill-extrusion layer (source-layer "building",
 * minzoom 14, paint using render_min_height/render_height), so surrounding context buildings
 * render in 3D automatically once the map is pitched; no extra layer is added for that here. */
export const OPENFREEMAP_LIBERTY_STYLE = "https://tiles.openfreemap.org/styles/liberty";

/** Phrom Phong, Bangkok — real BTS-station-adjacent CBD coordinates, a plausible พ.3
 * context for a drawn plot. Corrected 2026-12-07: พ.3 is a COMMERCIAL zone type
 * (คำว่า "พ." = พาณิชยกรรม), shown RED on the Comprehensive Plan's own zoning map
 * (gazette cl. "ที่ดินประเภท พ.๑ ถึง พ.๓ ... กำหนดไว้เป็นสีแดง") — an earlier version of
 * this comment wrongly said "yellow, low-density residential" (that's the ย. series).
 * The zone badge in main.ts's panel markup uses this same red. */
export const BANGKOK_CENTER: [number, number] = [100.5695, 13.7308];

const DEFAULT_PITCH = 56;
const DEFAULT_BEARING = -17;

/** MapLibre's documented default cap is 60 (beyond it rendering is called
 * "experimental"); 85 is the highest value that still held up cleanly in a
 * real screenshot pass at low-angle, near-ground orbit (tiles kept their
 * silhouettes, no horizon/clipping breakup) — see cameraControl.ts's own
 * FreeOrbitControl for how a drag actually reaches it. Pushed to 85 rather
 * than maplibre's hard 180 ceiling because the sky/horizon fades out and the
 * ground plane starts clipping through tiles above that. */
const MAX_PITCH = 85;

export interface MapHandle {
  map: MapLibreMap;
  /** Hides any real OSM building/road under the drawn plot (+ a small buffer) and
   * drops a flat "cleared site" pad + crisp property-boundary line in their place —
   * see installSiteClearance's own comment for the full reasoning. Pass null to
   * clear (plot removed). */
  setSiteClearance(plotRingLngLat: [number, number][] | null): void;
  /** "Zone พ.3 only / All areas" filter (2026-12-07, asked repeatedly). There is
   * no real per-building zoning data in OpenFreeMap's OSM tiles to color-code
   * by zone honestly, so this doesn't pretend to know which real building is
   * in which zone — it's the honest version of the same idea: hide every real
   * context layer (buildings, roads, water, landcover) entirely, leaving only
   * the drawn site itself (pad/wall/boundary/envelope/massing), vs. showing
   * the full real surroundings. false = site only, true = all areas. */
  setContextVisible(visible: boolean): void;
}

export function createMap(container: HTMLElement): MapHandle {
  const map = new MapLibreMap({
    container,
    style: OPENFREEMAP_LIBERTY_STYLE,
    center: BANGKOK_CENTER,
    zoom: 17.5,
    pitch: DEFAULT_PITCH,
    bearing: DEFAULT_BEARING,
    maxPitch: MAX_PITCH,
    canvasContextAttributes: { antialias: true },
  });
  const defaultView: CameraDefaultView = { pitch: DEFAULT_PITCH, bearing: DEFAULT_BEARING };
  map.addControl(new FreeOrbitControl(defaultView), "top-right");

  // Scroll-zoom was reported as "very slow" — maplibre-gl's own default wheel
  // rate is 1/450 (ScrollZoomHandler's own default, see node_modules/maplibre-gl/
  // src/ui/handler/scroll_zoom.ts); 1/150 (3x) and a matching 2.5x bump to the
  // trackpad rate make a single wheel tick/gesture move noticeably further.
  map.scrollZoom.setWheelZoomRate(1 / 150);
  map.scrollZoom.setZoomRate(1 / 40);

  // Believable warm-ish directional light (afternoon sun from the southwest,
  // moderate elevation) so extruded buildings/envelope/massing read as solid
  // 3D forms instead of flat silhouettes. maplibre-gl 6.21.0's LightSpecification
  // (verified against this project's installed @maplibre/maplibre-gl-style-spec
  // type defs, not guessed) is anchor/position/color/intensity — no separate
  // per-layer light config exists, this is map-wide.
  let setSiteClearance: MapHandle["setSiteClearance"] = () => {};
  const ORIGINAL_STYLE_LAYER_IDS = new Set<string>();
  map.on("style.load", () => {
    // Captured before any of this file's own addLayer calls below, so the
    // "all areas" context-visibility filter only ever toggles layers that
    // came from OpenFreeMap Liberty itself (buildings, roads, water,
    // landcover, labels) — never the site pad/wall/boundary or the plot's
    // own result layers added afterwards.
    for (const layer of map.getStyle()?.layers ?? []) ORIGINAL_STYLE_LAYER_IDS.add(layer.id);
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
    const bandIdsByBuildingId = addBuildingFacadeBands(map);
    setSiteClearance = installSiteClearance(map, bandIdsByBuildingId);
  });

  function setContextVisible(visible: boolean): void {
    const visibility = visible ? "visible" : "none";
    for (const layer of map.getStyle()?.layers ?? []) {
      // Only ever touch layers that were part of the ORIGINAL Liberty style,
      // or this file's own FACADE_LAYER (floor-bands/mullions/parapet — real
      // but still decorating CONTEXT buildings, not the subject site) — never
      // the site pad/wall/boundary or resultRenderer.ts's envelope/design/
      // window layers, which are the subject site itself and must stay
      // visible regardless.
      if (ORIGINAL_STYLE_LAYER_IDS.has(layer.id) || layer.id === FACADE_LAYER) {
        map.setLayoutProperty(layer.id, "visibility", visibility);
      }
    }
  }

  return {
    map,
    setSiteClearance: (ring) => setSiteClearance(ring),
    setContextVisible,
  };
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
 *
 * Reference check (2026-12-07): text search (no direct photo/satellite pixel
 * inspection was available to this pass — being honest about that limit, not
 * claiming a color swatch read off a real image) on Phrom Phong/Sukhumvit
 * streetscape sources turned up: low/mid-rise stock there is explicitly
 * described as "commercial, cement structures" ("often seen as visually
 * plain" — i.e. unpainted/painted concrete and render, not saturated color),
 * with pastel-painted shophouses historically but as a minority accent among
 * mid-century heritage buildings, alongside Sukhumvit's newer glass-curtain-
 * wall towers. That pushes this palette toward concrete/render-dominant
 * neutrals with glass-blue for taller buildings, and away from garden-variety
 * "sage" and "dusty rose" (too saturated/organic to read as cement or glass).
 * Bucket 1 (was sage green) is now a second plain concrete/render grey so
 * plain cement stock — the actual majority material per that research — isn't
 * under-represented across a hash that's otherwise just as likely to land on
 * any of the 6 buckets; bucket 3 (was dusty rose) is now a warm beige render,
 * closer to real painted-concrete shophouse stock than a pink clay tone.
 * Terracotta, slate-blue (glass/concrete towers) and sandstone/ochre (one
 * deliberately kept pastel accent, consistent with the shophouse heritage
 * note) are kept.
 */
function recolorContextBuildings(map: MapLibreMap): void {
  const layer = map.getLayer("building-3d");
  if (!layer) return;

  map.setPaintProperty("building-3d", "fill-extrusion-color", [
    "match",
    ["feature-state", "colorBucket"],
    0,
    "hsl(25, 28%, 56%)", // terracotta / weathered brick
    1,
    "hsl(40, 8%, 64%)", // plain cement / unpainted render — the researched majority material
    2,
    "hsl(200, 16%, 64%)", // cool slate-blue / glass-curtain-wall & concrete towers
    3,
    "hsl(35, 24%, 72%)", // warm beige painted render (shophouse stock, muted)
    4,
    "hsl(50, 26%, 73%)", // sandstone / ochre — pastel heritage accent
    "hsl(220, 8%, 58%)", // 5, and fallback for not-yet-assigned features: plain grey concrete
  ]);
  // "hidden" feature-state is set by installSiteClearance below for any real
  // building whose footprint falls inside the drawn plot (+ buffer) — fully
  // transparent rather than filtered out, so no filter-expression churn fights
  // the colorBucket assignment above.
  map.setPaintProperty("building-3d", "fill-extrusion-opacity", [
    "case",
    ["boolean", ["feature-state", "hidden"], false],
    0,
    0.85,
  ]);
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

function setColorIfPresent(map: MapLibreMap, layerId: string, color: string): void {
  if (!map.getLayer(layerId)) return;
  map.setPaintProperty(layerId, "line-color", color);
}

/**
 * At this tool's pitch (56°) and working zoom (~17.5), OpenFreeMap Liberty's
 * own road widths (verified by fetching
 * https://tiles.openfreemap.org/styles/liberty directly and reading each
 * road layer's `line-width` stops) render only a few px wide on screen —
 * nowhere near enough to read as a clear colored band once tall building
 * extrusions fill most of the frame. Stops below 16 are left exactly as
 * Liberty's own values (so the look is unchanged at city-wide zoom); from 16
 * up, each class is widened to roughly 1.8-2.5x its stock width.
 *
 * Road COLOR was reconsidered too (2026-12-07): Liberty's own stock fill is a
 * warm cream/white (its casing a tan `#e9ac77`) — closer to an American
 * highway's painted-line palette than a real Bangkok street. Direct pixel
 * reference wasn't available to this pass (no photo/satellite image could
 * actually be inspected here — see recolorContextBuildings' comment on the
 * same limit), but text research on Bangkok's own pavement-reconstruction
 * reporting confirms the real surfaces: worn dark-grey asphalt on the road
 * itself, with tiled or poured-concrete sidewalks/curbs in the denser central
 * area (vs. plain asphalt on quieter suburban stretches) — not cream. Fill
 * colors below are repointed to a muted warm-grey asphalt family (the warmth
 * is deliberate, not an error: tropical sun-bleached asphalt reads warmer
 * than temperate-climate grey, per the same sourcing), casings to a lighter
 * concrete-curb grey, keeping Liberty's own widths/opacities untouched.
 * Water/park/landcover colors are deepened the same way as before: same hue,
 * richer saturation, so they read as confident colors instead of washed-out
 * pastels.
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

  setColorIfPresent(map, "road_trunk_primary", "hsl(30, 7%, 40%)"); // worn warm-grey asphalt
  setColorIfPresent(map, "road_trunk_primary_casing", "hsl(30, 10%, 62%)"); // poured-concrete shoulder
  setColorIfPresent(map, "road_secondary_tertiary", "hsl(32, 6%, 44%)");
  setColorIfPresent(map, "road_secondary_tertiary_casing", "hsl(32, 10%, 64%)");
  setColorIfPresent(map, "road_minor", "hsl(34, 6%, 48%)");
  setColorIfPresent(map, "road_minor_casing", "hsl(34, 9%, 66%)");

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
 *
 * Color reconsidered 2026-12-07 alongside the road/building palette (see
 * widenRoadsAndDeepenLandscape's comment on sourcing/limits): Bangkok's own
 * pavement-reconstruction reporting describes its central-area sidewalks as
 * TILED on a concrete base (vs. plain asphalt only in quieter suburbs), with
 * tile color coming from the material itself (e.g. Chinatown's tiles are
 * explicitly shot-blasted, not painted, for their color/texture) — i.e. a
 * muted stone/concrete-tile tone, not an off-white/cream paint color. Shifted
 * a touch cooler and greyer accordingly.
 */
function restyleSidewalks(map: MapLibreMap): void {
  if (!map.getLayer("road_path_pedestrian")) return;
  map.setPaintProperty("road_path_pedestrian", "line-color", "hsl(28, 8%, 72%)");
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
//
// Feedback (2026-12-07, verbatim): "make the floor outlines a little milder
// but keep the extreme boundaries (like the topmost or the outermost
// boundaries) a little darker as they are right now. Lighten the other
// lines." So the original near-black/0.7 treatment is now reserved for the
// two "extreme boundary" lines only — a new dark ground-contact edge at the
// building's own base (render_min_height) below, and the existing parapet
// cap at the roof edge — while the repeating MID-facade floor lines get a
// much lighter, separate treatment (same dark hue family, just far less
// opaque, so it still reads as "the same kind of line, just milder").
const EXTREME_EDGE_COLOR = "#1a1410";
const EXTREME_EDGE_OPACITY = 0.7;
const MID_BAND_COLOR = "#241d17";
const MID_BAND_OPACITY = 0.22;
const PARAPET_CAP_COLOR = "hsl(40, 15%, 88%)";

// Generic architectural texture: a loose vertical-line grid crossing the
// horizontal facade bands, standing in for individual window/door mullions.
// Deliberately NOT derived from any real per-building opening data —
// OpenFreeMap's building footprints carry no window/door geometry at all —
// unlike the floor-height bands above (real render_min_height/render_height)
// or the proposed-massing window bands in resultRenderer.ts (real,
// checklist-traceable MR39 ventilation ratios). This is pure decorative
// rhythm so a context building reads as "a building with openings" instead
// of a blank box, applied to EVERY context building regardless of height,
// per feedback that "the small buildings look very dull and boxy."
const MULLION_INTERVAL_M = 2.4;
const MULLION_HALF_WIDTH_M = 0.07;
const MULLION_COLOR = "#241d17";
const MULLION_OPACITY = 0.22;
const MAX_MULLIONS_PER_BUILDING = 48;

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

/** A thin vertical quad (not direction-aware — just a tiny square around the
 * sample point) extruded full-height, so at a glance it reads as a mullion
 * line up the wall. Not following the wall's own bearing is a deliberate
 * simplification: at MULLION_HALF_WIDTH_M (0.07m) it's imperceptible from any
 * normal viewing distance, and it keeps this a simple point-offset instead of
 * needing each edge's own direction vector. */
function ribSquare(
  px: number,
  py: number,
  halfWidthDegLng: number,
  halfWidthDegLat: number,
): [number, number][] {
  return [
    [px - halfWidthDegLng, py - halfWidthDegLat],
    [px + halfWidthDegLng, py - halfWidthDegLat],
    [px + halfWidthDegLng, py + halfWidthDegLat],
    [px - halfWidthDegLng, py + halfWidthDegLat],
    [px - halfWidthDegLng, py - halfWidthDegLat],
  ];
}

/** Generic vertical mullion ribs along a building's own outset ring — see
 * MULLION_INTERVAL_M's comment for what this is and isn't. Samples each edge
 * at a fixed real-world interval (skipping edges too short to fit even one
 * interior sample) and caps the total per building so one large footprint
 * can't blow up the feature count. */
function mullionRibsForBuilding(
  bandRing: [number, number][],
  minHeight: number,
  maxHeight: number,
): Feature<Polygon>[] {
  const ribs: Feature<Polygon>[] = [];
  for (let i = 0; i < bandRing.length - 1 && ribs.length < MAX_MULLIONS_PER_BUILDING; i++) {
    const [x1, y1] = bandRing[i];
    const [x2, y2] = bandRing[i + 1];
    const latMid = (y1 + y2) / 2;
    const metersPerDegLat = 111320;
    const metersPerDegLng = 111320 * Math.cos((latMid * Math.PI) / 180);
    const dxMeters = (x2 - x1) * metersPerDegLng;
    const dyMeters = (y2 - y1) * metersPerDegLat;
    const edgeLengthM = Math.hypot(dxMeters, dyMeters);
    const steps = Math.floor(edgeLengthM / MULLION_INTERVAL_M);
    if (steps < 1) continue; // edge too short for even one interior sample
    const halfWidthDegLng = MULLION_HALF_WIDTH_M / metersPerDegLng;
    const halfWidthDegLat = MULLION_HALF_WIDTH_M / metersPerDegLat;
    for (let s = 1; s < steps && ribs.length < MAX_MULLIONS_PER_BUILDING; s++) {
      const t = s / steps;
      const px = x1 + (x2 - x1) * t;
      const py = y1 + (y2 - y1) * t;
      ribs.push({
        type: "Feature",
        properties: {
          base: minHeight,
          top: maxHeight,
          bandColor: MULLION_COLOR,
          bandOpacity: MULLION_OPACITY,
        },
        geometry: {
          type: "Polygon",
          coordinates: [ribSquare(px, py, halfWidthDegLng, halfWidthDegLat)],
        },
      });
    }
  }
  return ribs;
}

/**
 * Plain box extrusions read as generic blocks regardless of color. Real
 * buildings read as structured because floor slabs cast a visible shadow
 * line up the facade at regular intervals. This adds that as real geometry
 * (not a texture): thin horizontal bands stacked up each building's own real
 * footprint at CONTEXT_FLOOR_HEIGHT_M intervals from its own real
 * render_min_height/render_height (mild, repeating mid-facade lines), plus
 * two deliberately darker/more-opaque "extreme boundary" lines — a
 * ground-contact edge at the base and a parapet/coping cap at the roof edge
 * — plus a generic vertical mullion-rib grid (see MULLION_* above), all in a
 * layer of our own on top of — not replacing — the colored building-3d
 * extrusion underneath. Every building gets the ground edge, parapet cap and
 * mullion grid regardless of height; only buildings tall enough for a
 * repeating floor line to read as anything but noise also get the mid-bands.
 */
function addBuildingFacadeBands(map: MapLibreMap): Map<number, number[]> {
  const bandIdsByBuildingId = new Map<number, number[]>();
  if (!map.getLayer("building-3d")) return bandIdsByBuildingId;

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
        // Same hidden-building feature-state as building-3d's own opacity
        // (set by installSiteClearance) — a hidden building's floor-bands/
        // mullions/parapet must disappear along with its walls, not float
        // there on their own once the wall underneath goes transparent.
        "fill-extrusion-opacity": [
          "case",
          ["boolean", ["feature-state", "hidden"], false],
          0,
          ["get", "bandOpacity"],
        ],
      },
    });
  }

  const processedIds = new Set<number>();
  const bandFeatures: Feature<Polygon>[] = [];
  let bandIdCounter = 0;

  function bandsForBuilding(feature: GeoJSON.Feature): Feature<Polygon>[] {
    const ring = outerRing(feature.geometry);
    if (!ring) return [];
    const props = feature.properties ?? {};
    const minHeight = Number(props.render_min_height ?? 0);
    const maxHeight = Number(props.render_height ?? 0);
    // Only a genuinely degenerate/flat footprint (no real wall height at all)
    // is skipped entirely now — tiny real buildings still get the ground
    // edge/parapet cap/mullion grid below, just not repeating mid-bands.
    if (!Number.isFinite(maxHeight) || maxHeight - minHeight < 1) return [];

    const bandRing = outsetRing(ring);
    const bands: Feature<Polygon>[] = [];
    const isTallEnoughForFloorLines = maxHeight - minHeight >= CONTEXT_FLOOR_HEIGHT_M * 1.5;

    if (isTallEnoughForFloorLines) {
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
            bandColor: MID_BAND_COLOR,
            bandOpacity: MID_BAND_OPACITY,
          },
          geometry: { type: "Polygon", coordinates: [bandRing] },
        });
      }
    }

    // Ground-contact edge: the other "extreme boundary" line, at the
    // building's own real base. Small buildings that are too short for any
    // mid-band still get this (and the parapet cap below), so they're no
    // longer left with literally nothing.
    bands.push({
      type: "Feature",
      properties: {
        base: minHeight,
        top: Math.min(minHeight + BAND_THICKNESS_M, maxHeight),
        bandColor: EXTREME_EDGE_COLOR,
        bandOpacity: EXTREME_EDGE_OPACITY,
      },
      geometry: { type: "Polygon", coordinates: [bandRing] },
    });
    // Parapet/coping line right at the roof edge — the roofline stays the
    // same prominent, dedicated cap color/opacity it already had.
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

    bands.push(...mullionRibsForBuilding(bandRing, minHeight, maxHeight));
    return bands;
  }

  // Same reasoning as recolorContextBuildings' assignVisibleBuildingColors:
  // different tiles load as the user pans, so this re-runs on every `idle`;
  // the Set keeps it cheap by skipping buildings already banded. Each new
  // building's bands get this own GeoJSON source's own `id` field (required
  // for setFeatureState on a geojson source) plus a `buildingId` property, and
  // bandIdsByBuildingId records which band ids belong to which real building
  // so installSiteClearance can hide/show them together with the wall.
  function refreshFacadeBands(): void {
    const features = map.queryRenderedFeatures(undefined, { layers: ["building-3d"] });
    let changed = false;
    for (const feature of features) {
      if (typeof feature.id !== "number" || processedIds.has(feature.id)) continue;
      processedIds.add(feature.id);
      const newBands = bandsForBuilding(feature);
      if (newBands.length) {
        const ids: number[] = [];
        for (const band of newBands) {
          const id = bandIdCounter++;
          band.id = id;
          band.properties = { ...band.properties, buildingId: feature.id };
          ids.push(id);
        }
        bandIdsByBuildingId.set(feature.id, ids);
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
  return bandIdsByBuildingId;
}

// ---------------------------------------------------------------------------
// Site clearance — feedback (2026-12-07, paraphrased): the example plots
// visibly collide with real OSM roads/buildings in the basemap under them,
// which isn't something to show a client. The presets' plot coordinates were
// chosen only to keep the 4 presets apart from EACH OTHER (see presets.ts'
// own comment) — nothing here ever checked them against the real building/
// road data in this dense, real Phrom Phong tile set, so some overlap was
// never actually prevented. Rather than hand-pick "probably empty" real-world
// coordinates (unverifiable without satellite/survey access this session
// doesn't have, and still wrong the moment someone draws their own plot
// anywhere else), this clears the SITE itself: any real building footprint
// that falls inside the drawn plot (+ a small buffer) is hidden outright
// (feature-state, same mechanism recolorContextBuildings/addBuildingFacadeBands
// already use), and a flat "cleared site" pad + crisp property-boundary line
// stand in for whatever was really there. That's accurate framing for a
// concept tool anyway — it's showing what's LEGALLY BUILDABLE on a given
// plot, not an as-built survey of today's occupants.
// ---------------------------------------------------------------------------

// Widened 2.5 -> 4 -> 6m across two rounds of feedback ("still on the road,
// still on the pavement, no clear boundary separating it from other
// buildings") — more breathing room between the cleared pad's edge and
// whatever real geometry used to be there, so a nearby tower or road reads as
// clearly separated rather than right at the boundary line.
const SITE_CLEAR_BUFFER_M = 6;
/** Exported so resultRenderer.ts's open-space-ring layer can sit its base
 * exactly on top of this pad's surface instead of guessing a matching value. */
export const SITE_PAD_HEIGHT_M = 0.35;
// Feedback (2026-12-07, two rounds): the pad's original near-black
// (#1f1a16), then a violet (#6c5f99) boundary, both read as mismatched once
// combined with the rest of the UI. Settled on one blue family (see
// ./plotPalette.ts, shared with drawing.ts's Terra Draw styling): the pad
// uses the palette's dark navy shade (recedes as "ground", not black), the
// boundary uses the mid-tone (the primary line, same color the drawing tool
// itself uses while drawing/selected) — wider and more opaque than before so
// the boundary itself reads as an unmistakable edge, not a thin line lost
// against the pad.
const SITE_PAD_COLOR = PLOT_BLUE_DARK;
const SITE_BOUNDARY_COLOR = PLOT_BLUE;
const SITE_PAD_SOURCE = "site-pad-source";
const SITE_PAD_LAYER = "site-pad-layer";
const SITE_BOUNDARY_SOURCE = "site-boundary-source";
const SITE_BOUNDARY_LAYER = "site-boundary-layer";

// Perimeter hoarding wall — feedback (2026-12-07, repeated across several
// rounds): even with the flat pad clearing buildings/roads directly under
// the plot, a real adjacent building just OUTSIDE the clearance buffer (a
// separately-mapped neighbor, not a fragment of the same OSM way) could
// still loom into frame from an oblique camera angle, reading as "still
// touching". Rather than keep chasing per-fragment intersection edge cases,
// this adds a real, tall, opaque wall right at the buffer's outer edge — the
// same thing a real Bangkok construction site has (solid perimeter hoarding
// around an active plot) — which blocks the sightline to anything outside
// it from any reasonable viewing angle, regardless of what that neighbor's
// own footprint data looks like. Built the same way as the open-space ring
// in resultRenderer.ts: an annulus between two buffers of the same base
// polygon (turf.difference), not a hand-rolled offset.
const SITE_WALL_SOURCE = "site-wall-source";
const SITE_WALL_LAYER = "site-wall-layer";
// 35m fully opaque was the first pass — verified it solved the "touching
// other buildings" problem completely, but also fully entombed the user's
// OWN proposed building when its target height was under ~35m (defeats the
// tool's whole purpose: showing the massing clearly). Lowered to a height
// that still blocks typical ground-level clutter/low-rise neighbors, and
// made translucent so even where it's taller than a short proposed design,
// the massing still reads through rather than being hidden outright.
const SITE_WALL_HEIGHT_M = 18;
const SITE_WALL_THICKNESS_M = 1;

type ClearancePolygon = Feature<Polygon | GeoJSON.MultiPolygon>;

function buildingHiddenByClearance(
  feature: GeoJSON.Feature,
  clearance: ClearancePolygon | null,
): boolean {
  if (!clearance) return false;
  try {
    return booleanIntersects(feature, clearance);
  } catch {
    // A handful of tile-clipped fragments are self-intersecting slivers that
    // trip turf's own robustness checks (not a plot-drawing bug) — treat as
    // "doesn't intersect" rather than letting one bad fragment throw and skip
    // every other building's clearance check for this pass.
    return false;
  }
}

/**
 * Owns the "cleared site" pad + property-boundary line, and hides any real
 * building (walls + facade bands together) whose footprint falls inside the
 * drawn plot's clearance buffer. Returns setSiteClearance(ringLngLat), called
 * from main.ts on every plot change (drawn, edited, preset-loaded, or
 * cleared). bandIdsByBuildingId comes straight from addBuildingFacadeBands so
 * a hidden building's bands hide with it instead of floating on their own.
 */
function installSiteClearance(
  map: MapLibreMap,
  bandIdsByBuildingId: Map<number, number[]>,
): MapHandle["setSiteClearance"] {
  const EMPTY_FC: FeatureCollection = { type: "FeatureCollection", features: [] };

  if (!map.getSource(SITE_PAD_SOURCE)) {
    map.addSource(SITE_PAD_SOURCE, { type: "geojson", data: EMPTY_FC });
  }
  if (!map.getLayer(SITE_PAD_LAYER)) {
    map.addLayer({
      id: SITE_PAD_LAYER,
      type: "fill-extrusion",
      source: SITE_PAD_SOURCE,
      paint: {
        "fill-extrusion-base": 0,
        "fill-extrusion-height": SITE_PAD_HEIGHT_M,
        "fill-extrusion-color": SITE_PAD_COLOR,
        "fill-extrusion-opacity": 0.97,
      },
    });
  }
  if (!map.getSource(SITE_BOUNDARY_SOURCE)) {
    map.addSource(SITE_BOUNDARY_SOURCE, { type: "geojson", data: EMPTY_FC });
  }
  if (!map.getLayer(SITE_BOUNDARY_LAYER)) {
    map.addLayer({
      id: SITE_BOUNDARY_LAYER,
      type: "line",
      source: SITE_BOUNDARY_SOURCE,
      // Widened 3 -> 5 (2026-12-07 feedback: no clear boundary separating
      // the plot from its surroundings) so the property line itself is
      // unmistakable, not just a thin stroke easy to miss against the pad.
      paint: { "line-color": SITE_BOUNDARY_COLOR, "line-width": 5, "line-opacity": 1 },
    });
  }
  if (!map.getSource(SITE_WALL_SOURCE)) {
    map.addSource(SITE_WALL_SOURCE, { type: "geojson", data: EMPTY_FC });
  }
  if (!map.getLayer(SITE_WALL_LAYER)) {
    map.addLayer({
      id: SITE_WALL_LAYER,
      type: "fill-extrusion",
      source: SITE_WALL_SOURCE,
      paint: {
        "fill-extrusion-base": 0,
        "fill-extrusion-height": SITE_WALL_HEIGHT_M,
        "fill-extrusion-color": SITE_BOUNDARY_COLOR,
        "fill-extrusion-opacity": 0.5,
      },
    });
  }

  let clearance: ClearancePolygon | null = null;
  const hiddenBuildingIds = new Set<number>();

  function setBuildingHidden(buildingId: number, hidden: boolean): void {
    const layer = map.getLayer("building-3d");
    if (layer) {
      map.setFeatureState(
        { source: layer.source, sourceLayer: layer.sourceLayer, id: buildingId },
        { hidden },
      );
    }
    for (const bandId of bandIdsByBuildingId.get(buildingId) ?? []) {
      map.setFeatureState({ source: FACADE_SOURCE, id: bandId }, { hidden });
    }
  }

  function refresh(): void {
    const features = map.queryRenderedFeatures(undefined, { layers: ["building-3d"] });
    for (const feature of features) {
      if (typeof feature.id !== "number") continue;
      const shouldHide = buildingHiddenByClearance(feature, clearance);
      const wasHidden = hiddenBuildingIds.has(feature.id);
      if (shouldHide === wasHidden) continue;
      setBuildingHidden(feature.id, shouldHide);
      if (shouldHide) hiddenBuildingIds.add(feature.id);
      else hiddenBuildingIds.delete(feature.id);
    }
  }
  map.on("idle", refresh);

  return function setSiteClearance(plotRingLngLat: [number, number][] | null): void {
    if (!plotRingLngLat || plotRingLngLat.length < 3) {
      clearance = null;
      (map.getSource(SITE_PAD_SOURCE) as GeoJSONSource).setData(EMPTY_FC);
      (map.getSource(SITE_BOUNDARY_SOURCE) as GeoJSONSource).setData(EMPTY_FC);
      (map.getSource(SITE_WALL_SOURCE) as GeoJSONSource).setData(EMPTY_FC);
      refresh();
      return;
    }

    const closedRing = ensureClosedRing(plotRingLngLat) as [number, number][];
    const basePolygon = turfPolygon([closedRing]);
    clearance = turfBuffer(basePolygon, SITE_CLEAR_BUFFER_M, { units: "meters" }) ?? null;

    const padRing = clearance ? outerRing(clearance.geometry) : null;
    (map.getSource(SITE_PAD_SOURCE) as GeoJSONSource).setData({
      type: "FeatureCollection",
      features: padRing
        ? [{ type: "Feature", properties: {}, geometry: { type: "Polygon", coordinates: [padRing] } }]
        : [],
    });
    (map.getSource(SITE_BOUNDARY_SOURCE) as GeoJSONSource).setData({
      type: "FeatureCollection",
      features: [
        { type: "Feature", properties: {}, geometry: { type: "Polygon", coordinates: [closedRing] } },
      ],
    });

    // Wall footprint: a thin annulus right at the clearance buffer's outer
    // edge (outer buffer minus a slightly smaller inner buffer of the same
    // base polygon) — turf.difference can return null/undefined for a
    // degenerate input, so this falls back to no wall rather than throwing.
    let wallFeatures: Feature<Polygon | GeoJSON.MultiPolygon>[] = [];
    try {
      const innerBuffer = turfBuffer(basePolygon, SITE_CLEAR_BUFFER_M - SITE_WALL_THICKNESS_M, {
        units: "meters",
      });
      if (clearance && innerBuffer) {
        const band = turfDifference(turfFeatureCollection([clearance, innerBuffer]));
        if (band) wallFeatures = [{ ...band, properties: {} }];
      }
    } catch {
      wallFeatures = [];
    }
    (map.getSource(SITE_WALL_SOURCE) as GeoJSONSource).setData({
      type: "FeatureCollection",
      features: wallFeatures,
    });

    refresh();
  };
}
