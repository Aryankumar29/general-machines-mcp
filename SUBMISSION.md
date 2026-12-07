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

I chose zone พ.3 (city-centre commercial) over ย.9, ย.10 and ย.7 after reading 15 other candidates' public submissions across different zones first, to see what "done properly" actually looks like before committing. พ.3 gave the deepest primary-source-verifiable data, the richest size-gate mechanics to demonstrate, and native support for all four building types. I didn't trust any competitor's citations, so I went to the primary sources myself: the Royal Gazette Comprehensive Plan B.E. 2556, the BMA Building Control Ordinance, Ministerial Regulations 33/39/55, and the current EIA notification, OCR'ing the Thai text directly where needed.

Once the plan was locked, I built the engine with a main-orchestrator and expert-sub-agent pattern: the work was split along natural module boundaries (geometry, rules, envelope, concept designs, checklist, pipeline, frontend), each piece built by a dedicated sub-agent and then independently re-verified by me, re-running the tests myself and reproducing any claimed bug rather than accepting a sub-agent's own claim that something was done. I built the engine fully before touching the UI, since the "we will try to break it" bar is mostly a correctness bar, and that's cheapest to get right early.

### Technical decisions, and why

Stack: Vite and TypeScript, Vitest for tests. MapLibre GL JS with OpenFreeMap vector tiles for the basemap and real 3D surrounding buildings, so the plot sits in actual site context instead of an empty grid. Terra Draw for drawing the plot as any polygon shape, not just rectangles. clipper2-js and Turf.js for the geometry operations. No backend at all, so the whole tool runs client-side and every edit recomputes instantly.

The allowed space comes out of three stages. First, a setback footprint: a per-edge variable-distance inset, using the road width for the front setback, the building height for side and rear, and a flat override for highrise or extra-large buildings, all through one shared geometry primitive so a fix to it applies everywhere. Second, a height envelope: a stepped-terrace approximation of the sky-exposure plane rule, deliberately built to under-promise rather than over-promise buildable volume, since over-claiming is the dangerous direction for a tool a developer will actually rely on. Third, two concept-design generators that stack floors until the FAR cap is hit by construction, so they never produce an oversized design and then reject it.

Site data comes from OpenFreeMap's own OSM-derived building and road layers. It stays smooth because the entire engine is one pure function from inputs to a result, so every change triggers a full, cheap recompute, debounced slightly while dragging, rather than incremental-diff logic that would have been easy to get subtly wrong in 48 hours.

Known limitations: the Comprehensive Plan's public-open-space FAR bonus doesn't apply to any of the four modeled building types, so it's deliberately not offered rather than risk overclaiming it; a separate site-area open-space minimum for highrise and extra-large buildings isn't implemented yet; road width is entered directly rather than auto-estimated; and fire-lane clearance is surfaced as an info-only "confirm manually" check, since a 2D footprint can't actually certify truck access.

### What's still wrong, and what you'd do next

The tool assumes every plot you draw is in zone พ.3 and says so, but it has no way to check that against where you actually drew it, so that's on the user to confirm against the real zoning map. The example-plot overlap with real buildings and roads took several rounds to properly fix, and the fix (a cleared ground pad plus a translucent perimeter wall) is a reasonable visual compromise, not a geometric guarantee for every possible real-world location. A few rule paths, MR33's separate highrise open-space minimum and Overpass-based road-width estimation, are out of scope for this pass.

Next: add the missing MR33 open-space check, auto-suggest road widths from OSM as a confirmable default instead of a blank input, add a zone-switching UX so a live demo could move beyond พ.3 on the spot, and add a proper click-to-inspect view of the proposed building with its edges and road faces labeled directly in 3D.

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
3. **Roughly how many tokens, or how much money, you spend a month.** A Claude Pro subscription that I max out most days, plus free-tier OpenAI and DeepSeek usage that I also run through every few hours, plus a friend's Claude Pro/Max access for overflow. So the hard cash spend is modest (~$20/month on my own Pro plan), but the actual usage volume is well past what one Pro plan covers — closer to running multiple accounts at their limits daily than a single light subscription.
4. **Most ambitious thing built mostly with AI, with a link, and where AI broke.** This assignment itself — a full Bangkok zoning-rules engine and 3D massing tool built in 48 hours (live: https://general-machines-mcp.vercel.app, repo: https://github.com/Aryankumar29/general-machines-mcp). Where AI broke is the half-plane-intersection algorithm bug described in Part 4 above — specific, checkable, and caught before it shipped.
5. **How you get up to speed on a codebase or domain you've never seen.** For this assignment (Thai building law, which I'd never touched) I read 15 other candidates' public submissions across different Bangkok zones first, to see what "done properly" actually looks like before committing to one. Then straight to primary sources — the Royal Gazette Comprehensive Plan, the Ministerial Regulations, OCR'ing the Thai-language EIA notification myself — rather than trusting any secondary summary, with every regulatory number tracing to one file with its exact clause citation.
6. **Experience with 3D, vision, diffusion, local or open-source models.** Most of my hands-on 3D/geospatial work has been on the remote-sensing side — rasterio/GDAL/GeoPandas, NDVI/EVI analysis on Sentinel/Landsat imagery for carbon-MRV work (Verra VM0047 ARR methodology) — closer to vision-on-imagery than graphics. This project was my first real end-to-end dive into interactive 3D web graphics specifically (MapLibre GL's fill-extrusion, Turf.js geometry ops). I haven't worked hands-on with diffusion models or local/open-source model fine-tuning.

## 6. Your best project

Link: https://general-machines-mcp.vercel.app (repo: https://github.com/Aryankumar29/general-machines-mcp)

Parts that were mine: the scope decision (picking พ.3 over the more crowded zones after reviewing competitor submissions), reading and verifying the primary Thai legal sources myself, directing the build as an orchestrator (splitting the engine into pieces, assigning them, and independently re-verifying each one rather than trusting a single pass's own claim of "done"), every round of UI/UX feedback and the iteration that followed it, and the final call on every ambiguous spot the brief left open.

## 7. About you

**Who you are.** I'm Aryan Kumar, a 2025 Mechanical Eng. graduate from IIT Bombay, and I spend most of my time building agents and workflows for automations.

I started as an Actuarial Analyst at ICICI Lombard, analysing cohort loss ratios and building claim frequency and severity models in SQL, R and Power BI, which sales used to target healthier segments. I left because I wanted to build products and have ownership. After that I joined Arthum.

At Arthum, an early-stage startup formalizing India's contract workforce, I was an APM. I turned client feedback into specs for tech, rebuilt user flows and wireframes, and built automations for GTM and invoice processing, plus analytics funnels to decide what to fix first, and shipped a contractor app for real-time attendance and disbursement approvals.

In college I co-founded Hizen AI, a job-specific hiring assessment tool with camera proctoring. We ran a pilot with real candidates, and I owned product and design. I shut it down in final year when coursework got too heavy.

On the side I build agents: a GTM outreach engine on LangGraph, an expense-tracking agent over bank emails, a self-hosted voice assistant, and an invoice-matching agent. I'm looking for a generalist role where I take projects from messy start to shipped, close to founders. Based in Bengaluru, can join immediately.

**Links**

- Résumé: https://github.com/Aryankumar29/general-machines-mcp/raw/master/public/resume.pdf
- LinkedIn: https://www.linkedin.com/in/arynxkumar/
- GitHub: https://github.com/Aryankumar29
- Portfolio / personal site: https://aryankumar.sbs
- Projects: https://aryankumar.sbs (portfolio with the rest of what I've built)

**Anything else.** Outside of building, I play guitar, listen to a lot of music, travel and hike, and care a lot about sustainability and staying active. I want to work on things that create real impact and outlast me, not just ship features. I've been building things on my own since school and college, through competitions, case studies and hackathons, long before "agents" was the word for it.
