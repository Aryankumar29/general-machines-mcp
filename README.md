# พ.3 Buildable Envelope — Bangkok zoning and massing tool

A browser tool for a real-estate developer in Bangkok. Draw any plot on a real map, mark the road frontage(s) and their widths, pick a building type, and see:

- the rules that apply, each with its clause citation (FAR, open space, setbacks, height, parking, room-level daylighting);
- the legal 3D buildable envelope, derived from the plot's actual outline;
- two concept designs that fit, each with a pass/fail checklist;
- the plot in 3D among the actual surrounding buildings and roads.

Built for the General Machines "Founding Team Engineer, Generalist" assignment. Scope: **one Bangkok zone, พ.3 (city-centre commercial)**, done properly.

**Live:** https://general-machines-mcp.vercel.app

## Stack

- Vite + TypeScript, Vitest (233 engine tests).
- MapLibre GL JS + OpenFreeMap vector tiles — keyless basemap, real surrounding 3D buildings and roads.
- Terra Draw for plot drawing (any polygon shape, not just rectangles).
- clipper2-js and Turf.js for geometry operations.
- No backend: the whole engine is a pure TypeScript function, so every edit recomputes in the browser.

## How the allowed space is computed

- **Setback footprint** — per-edge variable-distance polygon inset. Front setback comes from MR55 cl.41 (road-width tiers); side/rear from cl.50 (height-dependent); MR33's flat 6 m rule overrides for highrise/extra-large buildings. One shared geometry primitive handles every inset in the engine.
- **Height envelope** — a stepped-terrace approximation of MR55 cl.44's sky-exposure plane (height at any point is capped at 2× horizontal distance to the far edge of the nearest road). Terraces are designed to under-approximate the plane rather than over-promise buildable volume.
- **Concept designs** — a podium + setback-stepped tower and a uniform setback slab. Floors are added until the FAR cap is reached by construction, so a design is never generated oversized and then rejected.
- **Rules layer** — regulatory numbers live in one file, each with its clause citation, checked against the primary-source text.

## Run locally

```bash
npm install
npm run dev        # Vite dev server
npx vitest run     # engine test suite (233 tests)
npx tsc --noEmit   # type check
npm run build      # production build
```

## Repository layout

```
engine/
  geo/          projection, polygon validation/utilities, variable-distance offset primitive
  rules/        FAR, open space, setbacks, height classification, parking, room-level checks, พ.3 numbers
  envelope/     road-edge resolution, setback footprint, stepped-terrace height envelope
  designs/      podium+tower and uniform-slab concept generators
  checklist/    clause-cited pass/fail evaluation
  pipeline/     the pure inputs → result function the UI calls
src/            MapLibre map, drawing, program form, result renderer, presets, UI state
transcripts/    redacted raw AI sessions from the research and planning phase
```

## Sources and scope notes

The regulatory numbers were extracted from primary Thai sources, not secondary summaries: the Royal Gazette Comprehensive Plan B.E. 2556, BMA Building Control Ordinance B.E. 2544, Ministerial Regulations 33/39/55, MR7 (parking), the Town Planning Act, and the current EIA notification (Thai OCR where needed).

Known limitations, surfaced in the tool where they apply:

- The Comprehensive Plan cl.53 public-open-space FAR bonus is legally scoped to "public buildings"; none of the four modeled uses qualifies, so the bonus is deliberately not offered.
- MR33 cl.6's separate site-area open-space minimum for highrise/extra-large buildings is not implemented in v1.
- Road widths are entered by the user, not auto-estimated from OSM.
- The shophouse 15 m frontage cap is a caller-supplied flag, not auto-detected.
- Fire-lane clearance (MR33 cl.3) is surfaced as an info-only "confirm manually" check; a 2D footprint cannot certify truck access.

The tool always computes against พ.3's rules. It does not detect the zone from the drawn location; confirm the plot is coded พ.3 on Bangkok's official zoning map before relying on a result.
