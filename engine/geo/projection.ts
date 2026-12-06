import proj4 from "proj4";

// Bangkok sits in UTM zone 47N. proj4 ships this EPSG code's definition built in,
// but we define it explicitly so projection.ts never depends on proj4's internal
// defaults catalogue silently changing between versions.
const WGS84 = "EPSG:4326";
const UTM47N = "EPSG:32647";
proj4.defs(UTM47N, "+proj=utm +zone=47 +datum=WGS84 +units=m +no_defs +type=crs");

/** [lng, lat] (degrees, WGS84) -> [x, y] (meters, UTM zone 47N). */
export function toUtm47N(lngLat: [number, number]): [number, number] {
  const [x, y] = proj4(WGS84, UTM47N, lngLat);
  return [x, y];
}

/** [x, y] (meters, UTM zone 47N) -> [lng, lat] (degrees, WGS84). */
export function toWgs84(utm: [number, number]): [number, number] {
  const [lng, lat] = proj4(UTM47N, WGS84, utm);
  return [lng, lat];
}

/** Projects every vertex of a lng/lat ring into UTM47N meters. */
export function projectRing(ring: [number, number][]): [number, number][] {
  return ring.map(toUtm47N);
}

/** Inverse of projectRing: UTM47N meters ring -> lng/lat ring. */
export function unprojectRing(ring: [number, number][]): [number, number][] {
  return ring.map(toWgs84);
}
