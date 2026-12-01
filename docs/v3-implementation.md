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

## Native runtime integration (development candidate)
- Active guest store now uses the additive IndexedDB version 2 storage, preserving V1/V2 original records unchanged. New records and successful edits use a normalized V3 native persistence envelope with asset references, separate revisions, validated named-style registry and metadata, plus checksum of the exact legacy projection. Existing editor accesses the lossless V1/V2 profile through the same guest API; V3-only content grammar and style controls are not yet integrated. Old V2 builds cannot read schema version 2, so the rollback reader and native archive remain release blockers.
- Lazy edit migration compares the complete stored source inside the transaction; current-native CAS checks envelope and revision bundle; backup restore refuses all collisions and preserves original imported records. No asset garbage collection enabled. Compatibility revision retention remains 12; protected original migrated records retain imported histories, but full V3 history/snapshot UI and archive are unfinished.
- Added native roundtrip, metadata preservation, corruption, real browser runtime, legacy migration and native atomic rollback tests. No weakened content preservation assertions. The release allowlist includes the runtime modules. No production deployment.

## Guest durability and independent recovery reader
- Guest draft journal is connected to ordinary typing and conflict recovery. Per-tab draft IDs, strict bounded validation and checksums; latest pending guest snapshot wins within each tab; committed clean saves clear only their own journal. No automatic overwrite of a saved document. Draft writing remains best effort across abrupt process termination until measured crash tests are completed.
- /recovery/ is a standalone read-only application that opens an existing database without version changes; it exports verified compatibility records from the native profile, protected V1/V2 originals and unsaved drafts. It does not depend on mounting the main editor. This is not yet a full V3 native archive; metadata/styles and asset/revision corruption diagnostics require the full archive and reader qualification. Existing V1/V2 guest backup remains available.
- PDF feasibility: exact bundled import match confirmed in run 46542200565; strict replacement revealed actual function source 'return 0', then 'return true' in run 46542703671. Current probe permits only these two constants, with optional trailing semicolon, and supplies constant functions without evaluation. Pending actual compiler/PDF results.

## Native ZIP workspace archive
- Native ZIP export/import is connected to modern guest library and read-only recovery. Snapshot includes original records, native documents, binary assets, revision bundles, draft journals and migration journals, with per-file SHA-256, strict entry identities, bounded size/count, full validation and transactional restore. Existing guest JSON backup is retained. Current archive profile excludes only rebuildable index and refuses nonempty unsupported projects/sources/settings until those schemas are implemented. No claim of future V3 archive completeness; existing 12-revision compatibility limit remains.

## Editor-integrated measured fragmentation and presets
- OC-04: existing editor now uses the pure measured PagePlan algorithm for paragraph line fragmentation (integer millipoints, occupied first page, two-line widow/orphan protection when possible). Existing decoration renderer and page-cap fallback remain. Table/section/footnote planning integration, complex inline measurement and full print parity remain open.
- OC-03: validated paragraph/heading presets are applied by real undoable ProseMirror transactions, preserving the existing compatible editor schema and persistence/export paths. They are explicitly flattened into supported formatting; persistent style references, editable document-global style registry and cross-export semantic style application remain open.

- Measured table row groups now also use the shared planner with repeated-header height accounting, an initial header/body minimum, preserved rowspan group boundaries and explicit overflow diagnostics. Existing table decoration renderer remains. Footnote placement and mixed-geometry planning still use the existing incomplete editor path.
- Secure PDF probe progressed past generated WASM constant/identity/throwing fallbacks. The latest failing probe (46562799779) reached the upstream ComponentBuilder's Node-specific dynamic import. The isolated fixture now provides a verified v0.7.0 custom font-loader stage that adds same-origin raw font bytes directly and disables default assets. CSP and production dependencies remain unchanged. Actual PDF output remains unverified.

## Native revision retention and linked paragraph styles
- Native guest history retains the most recent 100 prior snapshots with deduplicated binary assets, archived and restored transactionally. Existing Account contract and 12-entry compatibility projection are unchanged. Earlier history is seeded from snapshots still available; revisions already discarded before upgrade cannot be recovered. The modern revision panel opens any retained revision as a separate document. Rolling retention is explicitly shown in the UI.
- Guest structured format v3 explicitly introduced by linking/creating/updating paragraph styles. Root registry and persistent block style IDs participate in real editor transactions (including undo). Existing V1/V2 documents are not upgraded merely by opening them. Style definition changes propagate to linked blocks; differing concrete direct overrides are retained. Current UI supports paragraph/heading style definitions, custom paragraph styles, font, size, color, line spacing and bold. Character/table/academic style linking and exporter-level native style definitions remain open. Compatible Word/PDF projections retain concrete formatting rather than editable Office style links. Account validation remains version 1 only. Native ZIP preserves V3 style references and registry; older Office versions cannot read new V3 structured records.

## Office-to-Typst publication project
- Exact revision 3c51a3e passed secure compiler feasibility across all three browser engines. Downloaded evidence independently inspected: 2 pages, three embedded Unicode-capable fonts, identical raster output per page across engines, working internal links, equation, Korean text and native page footnote. Poppler emits a tagged-PDF Suspects metadata warning; accessibility conformance remains unqualified.
- Added user-facing Typst project ZIP export from Academic publication. Generated source quotes all literal user text and contains bounded TeX math translation, local images, page settings and section changes, native footnotes, table span validation/repeating headers, academic targets and references, source citations/bibliography. Unsupported math constructs and missing targets reject explicitly. Local system fonts and some layout metrics are normalized with warnings. Direct browser PDF production dependency/worker, complete math grammar, manuscript multi-document project management and full print parity remain open. The isolated browser compiler now also tests generated Office source and image shadow files; outcome pending.

- Linked paragraph style layout controls now feed the actual measured editor planner (keep-with-next when a pair fits, keep-together when the paragraph fits, configurable widow/orphan limits). Complex inline fragments and true editor page-footnote layout remain open.
- Actual Office projection run 46612626959 reached image decoding and exposed the deliberately inherited legacy PNG fixture's bad IDAT CRC. Corrected fixture with valid raster bytes; publisher now validates PNG chunk checksums and fails explicitly rather than changing original records. No legacy storage validator tightened. Also scoped paragraph settings and corrected fixed math-symbol mappings.

## Manuscript projects
- Guest library now manages persistent manuscript records with ordered structured-document references, title/author/abstract/template, CAS updates, chapter reordering/removal and project-only deletion. The manuscript snapshot reads all chapter records in one readonly transaction; export deterministically namespaces academic, equation, footnote and source identities, assembles one bibliography and records exact source revisions and hashes. Original documents are unchanged. Aggregate existing structured-profile limits apply; cross-document references and full large-manuscript compilation remain open.
- Native archive v2 includes project records and validates all chapter references. Legacy archive v1 remains accepted with an empty project store. Restores remain atomic and collision-protected. Compatibility JSON remains a limited document interchange format, not a full native backup.
