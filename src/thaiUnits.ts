/** Thai land-measurement units, standardized to metric since 1923: 1 Rai = 4 Ngan =
 * 400 Wah^2 = 1600 m^2, 1 Ngan = 100 Wah^2 = 400 m^2, 1 Wah^2 = 4 m^2 (a wah is a 2m
 * length). Verified against "Rai, ngan, and tarang wa" (en.wikipedia.org) and
 * Thai real-estate land-measurement references (siam-legal.com, thailawonline.com),
 * which all agree on these exact metric figures. Display-only — never fed back
 * into the engine, which works in m^2 throughout. */
export const SQ_M_PER_RAI = 1600;
export const SQ_M_PER_NGAN = 400;
export const SQ_M_PER_WAH2 = 4;

export function toThaiUnits(areaM2: number): { rai: number; ngan: number; wah2: number } {
  let remaining = Math.max(areaM2, 0);
  const rai = Math.floor(remaining / SQ_M_PER_RAI);
  remaining -= rai * SQ_M_PER_RAI;
  const ngan = Math.floor(remaining / SQ_M_PER_NGAN);
  remaining -= ngan * SQ_M_PER_NGAN;
  const wah2 = remaining / SQ_M_PER_WAH2;
  return { rai, ngan, wah2 };
}

function formatThaiUnits(areaM2: number): string {
  const { rai, ngan, wah2 } = toThaiUnits(areaM2);
  const wahStr = Number.isInteger(wah2) ? String(wah2) : wah2.toFixed(1);
  const parts: string[] = [];
  if (rai > 0) parts.push(`${rai} Rai`);
  if (rai > 0 || ngan > 0) parts.push(`${ngan} Ngan`);
  parts.push(`${wahStr} Wah²`);
  return parts.join(" ");
}

/** e.g. "2,500.0 m² (1 Rai 2 Ngan 25 Wah²)" — the m² figure stays primary since
 * that's what every rule clause is actually written against. */
export function areaWithThaiUnits(areaM2: number): string {
  const m2Str = areaM2.toLocaleString("en-US", { maximumFractionDigits: 1 });
  return `${m2Str} m² (${formatThaiUnits(areaM2)})`;
}
