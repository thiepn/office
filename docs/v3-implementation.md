# Office V3 — consolidated development candidate
Baseline: b3d39c0b64a92f3e52d20132352e72498ff48695 (qualified V2).
One principal draft PR. No merge, deployment, credential provisioning or live Account changes.

## Current foundation implementation
- OF-01/02/03: isolated, opt-in reversible legacy bridge. Existing validated V1/V2 records are converted into an asset-referenced bridge envelope with preserved historical snapshots and SHA-256 integrity. The bridge is **not the final V3 editor schema**. V2 validators and the Account contract remain unchanged.
- Additive IndexedDB version 2 storage, preserving the original documents store, separate V3 documents/assets/revisions/journal. Source comparison inside the write transaction; assets and migration metadata committed together. Existing V2 runtime does not call this API. Old V2 cannot open an upgraded database; before runtime integration a V3-capable recovery route, version-change handling and explicit compatibility UI are required.
- OC-04: pure measured-fragment planner with page geometry, atomic units, row-group continuation/header reservation, footnote reservation, explicit page breaks, overflow diagnostics. Not yet connected to the editor. Widow/orphan/keep-with-next, mixed-section rendering, footnote splitting and DOM measurement integration remain outstanding.
- New pure unit tests and actual browser IndexedDB migration fixture. CI must establish their outcomes.
- PS-03: isolated CI probe pins typst.ts and web compiler 0.7.0 (Apache-2.0), disables default remote fonts, uses local font files and restricted CSP, compiles in Chromium/Firefox/WebKit, verifies actual PDF text, page-level footnotes and A4/Letter geometry, produces raster evidence. The probe does not alter production dependencies or CSP. First unmodified probe failed under the intended CSP: wasm-bindgen's generated Function constructor is blocked (Chromium, run 46541081576). Current probe tests a strictly guarded build-time replacement of the single global-discovery import: only `return this` / `return this;` are permitted and represented by a constant function; any other string or changed upstream pattern fails closed. No general evaluation permission. Outcome pending; conversion of canonical Office content and offline worker architecture remain open. Experimental transitive dependency lock not yet accepted for production.
- OF-09: read-only exact-SHA manifest/asset/header smoke verifier with mocked tests. Deployment workflow, protected credentials, immutable preview and production promotion remain open. No credential or deployment actions.

- AS-04: initial usable Document Doctor integrated into the modern guest academic inspector, with read-only checks for dangling academic/citation IDs, heading jumps, missing image descriptions, normalized DOI/ISBN duplicates, uncited sources and structural validation. Navigation uses current editor node positions, not persisted positions. V3 project-wide diagnostics, layout and publication checks remain open.
- OC-03: strict typed named-style registry with defaults, same-kind inheritance, cycle rejection and local override precedence; editor and exporter integration remain open.

## Workstream status
| ID | Status |
|---|---|
| OC-01/02/05 | Open; existing V2 functionality retained |
| OC-03 | Typed style resolver foundation; not integrated |
| OC-04 | Pure planner foundation; not integrated |
| AS-01 through AS-03 | Open |
| AS-04 | Initial guest UI and deterministic checks; project/layout scope open |
| PS-01/02/04 | Open |
| PS-03 | Feasibility open |
| OF-01/02/03 | Reversible bridge and migration transaction; final editable schema and runtime integration open |
| OF-04/05/06/07/08 | Open |
| OF-09 | Read-only verifier; protected deployment pipeline open |

No V3 release qualification until complete agreed P0/P1 implementation, including actual rendered and exported evidence. Do not mark the draft ready or deploy this foundation.
