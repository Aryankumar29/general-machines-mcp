/**
 * One shared monochromatic violet palette for everything that represents the
 * drawn plot itself (its outline while drawing/selected, its map boundary
 * line, and its ground plinth) — requested 2026-12-07 to replace a prior mix
 * of the app's orange/rust UI accent (#c1542c, still fine for buttons) and a
 * near-black pad color, which read as three unrelated colors rather than one
 * deliberate scheme.
 *
 * Built from one given base (#6c5f99, a muted blue-violet — HSL ~255°, 27%,
 * 49%) by varying LIGHTNESS only (a monochromatic scheme), not introducing
 * new hues: a dark shade recedes as "ground", the given mid-tone carries the
 * primary lines/walls, and a light tint pops forward for interactive
 * accents. Kept deliberately distinct from resultRenderer.ts's own
 * blue-to-violet massing gradient (which leans bluer and is per-floor data,
 * not a flat UI color) — this palette is for the PLOT itself, not the
 * proposed building.
 */
export const PLOT_VIOLET = "#6c5f99";
export const PLOT_VIOLET_DARK = "#2b2640";
export const PLOT_VIOLET_LIGHT = "#b9aed6";
