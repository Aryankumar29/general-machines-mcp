/**
 * One shared monochromatic BLUE palette for everything that represents the
 * drawn plot itself (its outline while drawing/selected, its map boundary
 * line, and its ground plinth). History: started as the app's orange/rust UI
 * accent (#c1542c) for the boundary and near-black for the pad; a 2026-12-07
 * pass moved both to a violet (#6c5f99); later the same day, feedback said
 * the orange/blue/black/violet mix across the drawn plot "still looks
 * terrible" and asked for one blue family instead — light, dark navy, no
 * black. This is that family, and `style.css`'s own `--color-accent` is
 * repointed to the same mid-tone so the sidebar's active/selected states
 * and the map's plot geometry read as one deliberate scheme, not two.
 *
 * Built by varying LIGHTNESS only within one hue (~215°, a clean mid blue) —
 * a monochromatic scheme: a very dark navy recedes as "ground", the mid-tone
 * carries the primary lines/walls, and a light tint pops forward for
 * interactive accents. Kept deliberately distinct from resultRenderer.ts's
 * own massing gradient (which goes darker still at its base and lighter at
 * its top, for an actual "glass catching light" read) — this palette is for
 * the PLOT itself, not the proposed building.
 */
export const PLOT_BLUE_DARK = "#16233d";
export const PLOT_BLUE = "#2f5fb3";
export const PLOT_BLUE_LIGHT = "#8fb8ea";
