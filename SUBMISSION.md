# General Machines — Generalist Assignment Submission

## 1. Live link

https://general-machines-mcp.vercel.app

## 2. Repo

https://github.com/Aryankumar29/general-machines-mcp

## 3. One-pager

### What you understood

I understood this as a modeling and rendering problem as much as a legal one: turning Bangkok's zoning rules into an actual 3D city model, with enough architecture understanding to make the massing believable, built by using Claude on a domain I had zero background in, and by wiring together several existing tools, MCPs and libraries carefully rather than writing everything from scratch. The brief itself maps directly to that: a real plot, its road frontage and a building type in; the applicable พ.3 rules, the legal buildable envelope, and two clause-cited pass/fail concept designs out, sited among the real surrounding buildings, updating live as any input changes.

I also understood the risk that comes with working this way: AI hallucinates, so nothing gets trusted on the first pass. You keep prompting, testing, and comparing against the real source until the output actually matches what you asked for, and only then decide if it's something you'd put in front of a client. A tool like this only matters if someone who knows nothing about Thai building law can actually use it, so the UX had to carry as much weight as the engine. None of that starts with code: I couldn't touch the build until I'd actually understood the assignment's intricacies, because delivering something unexpected is worse than delivering something smaller but correct, and every ambiguous call the brief left open had to be made deliberately and written down, not guessed past. I tried to stay harsh on my own output throughout, since going easy on it is how you end up with something that isn't actually useful.

### What you did, and why

*[Aryan: your own account of scope choice, research, build and verification. Raw material exists, but the final words are yours.]*

### Technical decisions, and why

*[Aryan: cover stack, how allowed space is worked out, site data, smoothness, limitations.]*

### What's still wrong, and what you'd do next

*[Aryan: confirm known limitations and next steps.]*

## 4. Transcripts

*[Draft below from session logs — read it over, it should sound like you, not like a report.]*

What the AI missed, and how I caught it: an early planning pass specified the setback/terrace offset as "intersect every edge's half-plane together," calling it robust on concave plots. That's mathematically wrong — an intersection of half-planes is always convex, so it silently collapses a concave (L-shaped) plot instead of correctly insetting it. I caught it by numerically testing the claim before building on it: a test L-shape collapsed to a tiny, unrelated square. Rebuilt it on the correct variable-offset algorithm instead.

Two more real bugs turned up in that same geometry primitive, found by deliberately sweeping a wide range of inputs instead of trusting a few hand-picked cases: one where a large inset could overshoot past the true collapse point and wrongly return a plausible-but-invalid shape instead of reporting "no footprint left"; another where one short, legitimately-collapsing edge next to a long setback edge wrongly rejected an otherwise huge, valid plot. Both are now permanent regression tests.

I also caught a primary-source correction against a competitor's public submission: the EIA trigger threshold is 50 units/rooms or 5,000m², not 80 rooms/4,000m² as their submission stated — verified directly against the actual 2024 Thai notification via OCR, not trusted from any secondary citation. And one smaller catch: the Comprehensive Plan's public-open-space FAR bonus (cl.53) is legally scoped to "public buildings" only, which was missing from an earlier clause summary and only surfaced by re-reading the primary source directly.

The pattern in all four: don't trust a claim (an algorithm, a competitor's number, a clause summary) until it's independently verified — numerically, against the actual primary-source text, or with a real test in the running tool — and have a second pass check every piece before calling it done.

1. https://github.com/Aryankumar29/general-machines-mcp/blob/master/transcripts/session-1-start-assignment.md
2. https://github.com/Aryankumar29/general-machines-mcp/blob/master/transcripts/session-2-research-and-planning.md

## 5. Your setup

*[Draft below — read it over, especially #3 which I left blank since I don't have that number.]*

1. **Tools, models, agents used day to day, and for what.** Claude Code is my main daily driver, for building (including this project) and for automations — product UI screens from Figma/PNG references, venture and market research with citations, and agents built in Python, Streamlit, n8n and Docker on a small VPS (Telegram bots, a Kite/Zerodha trading agent, Notion/Google Sheets syncs). I also use OpenCode as a portable client for the same MCP servers when I need a different environment.
2. **How you run them: parallel sessions, rules files, skills, MCP servers, automations.** Per-project CLAUDE.md rules files nested under one workspace root, so each project only loads the MCP servers and context it actually needs, enforced by a hook rather than just convention — GitHub, Figma, Notion and Google Workspace are the main ones, plus a security stack (Trivy, Gitleaks, Semgrep) through OpenCode. For anything substantial, I run Claude Code as a main orchestrator that plans, delegates scoped pieces to sub-agents as domain experts, and treats verification as its own separate pass rather than trusting a sub-agent's own "done" claim — that's exactly how this assignment's engine got built and independently bug-checked.
3. **Roughly how many tokens, or how much money, you spend a month.** *[Aryan: fill in — I don't have this number.]*
4. **Most ambitious thing built mostly with AI, with a link, and where AI broke.** This assignment itself — a full Bangkok zoning-rules engine and 3D massing tool built in 48 hours (live: https://general-machines-mcp.vercel.app, repo: https://github.com/Aryankumar29/general-machines-mcp). Where AI broke is the half-plane-intersection algorithm bug described in Part 4 above — specific, checkable, and caught before it shipped.
5. **How you get up to speed on a codebase or domain you've never seen.** For this assignment (Thai building law, which I'd never touched) I read 15 other candidates' public submissions across different Bangkok zones first, to see what "done properly" actually looks like before committing to one. Then straight to primary sources — the Royal Gazette Comprehensive Plan, the Ministerial Regulations, OCR'ing the Thai-language EIA notification myself — rather than trusting any secondary summary, with every regulatory number tracing to one file with its exact clause citation.
6. **Experience with 3D, vision, diffusion, local or open-source models.** Most of my hands-on 3D/geospatial work has been on the remote-sensing side — rasterio/GDAL/GeoPandas, NDVI/EVI analysis on Sentinel/Landsat imagery for carbon-MRV work (Verra VM0047 ARR methodology) — closer to vision-on-imagery than graphics. This project was my first real end-to-end dive into interactive 3D web graphics specifically (MapLibre GL's fill-extrusion, Turf.js geometry ops). I haven't worked hands-on with diffusion models or local/open-source model fine-tuning.

## 6. Your best project

Link: *[Aryan]*

Parts that were mine: *[Aryan]*

## 7. About you

**Who you are.** *[Aryan]*

**Links**

- Résumé: https://github.com/Aryankumar29/general-machines-mcp/raw/master/public/resume.pdf
- LinkedIn: https://www.linkedin.com/in/arynxkumar/
- GitHub: https://github.com/Aryankumar29
- Portfolio / personal site: https://aryankumar.sbs
- Projects: *[Aryan, optional.]*

**Anything else.** *[Aryan, optional.]*
