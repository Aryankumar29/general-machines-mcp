import type { Ring } from "../geo/polygonUtils";

/**
 * Fixed step height for the stepped-terrace sky-exposure approximation
 * (MR55 cl.44). Conservative default — terraces must UNDER-approximate the
 * true sloped plane, and a smaller step hugs that plane more tightly.
 */
export const DEFAULT_STEP_HEIGHT_M = 3;

/** One stepped-terrace band, 0-indexed from the setback footprint upward. */
export interface Terrace {
  level: number;
  /** Elevation (meters above grade) at the top of this terrace's band. */
  elevationTop: number;
  ring: Ring;
}

/** N = ceil(maxHeight / step). 0 if maxHeightM is not positive. */
export function terraceCount(maxHeightM: number, stepHeightM: number = DEFAULT_STEP_HEIGHT_M): number {
  if (!(stepHeightM > 0)) {
    throw new Error("terraceCount: stepHeightM must be positive");
  }
  if (!(maxHeightM > 0)) return 0;
  return Math.ceil(maxHeightM / stepHeightM);
}
