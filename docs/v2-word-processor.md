# THIEPN Office V2 draft

This branch implements a light-only, WYSIWYG-first guest workspace using the established V1 structured document envelope. No IndexedDB upgrade, destructive migration, live infrastructure change or Account activation. Existing records, original Markdown, revision IDs and history remain in the same database. Legacy Markdown workspace is explicitly reachable at /?legacy=1; older Markdown documents still open without automatic conversion. Account runtime fixture remains compatible and is disabled in production.

## Implemented candidate
- New guest documents begin in structured authoring; existing structured records open in the modern layout. Compact commands, page-width writing canvas, outline, light-only design, file tools, current text/native JSON export and existing academic commands.
- Local workspace snapshot and atomic collision-rejecting restore, checksummed saved records including trash/history. This is a saved-record backup, not unsaved-draft recovery. Limits: 500 documents, 64 MB total.
- Bounded native DOCX ZIP/OOXML reader and writer, paragraph styles 1–3, direct supported typography, links, flat lists, simple tables, A4/Letter and supported equal margins. Import/export rejects unsupported structures. No promise of arbitrary DOCX layout parity, custom styles, images, footnotes, equations, complex/merged tables, page/section breaks, headers or footers. Style defaults/table geometry may be normalized. No remote conversion.
- Existing browser Print / Save PDF path and academic LaTeX export retained. Test verifies Chromium print PDF output and text. Canvas is continuous, **not genuine page pagination**.

## Outstanding release blockers (do not merge or deploy as completed V2)
Full document schema v2 with assets, comprehensive formatting (highlight, superscript/subscript, richer type controls, custom paragraphs), safe rich clipboard, true editable page layout and section model, headers/footers/page numbers/footnotes, complex DOCX fidelity, image support, PDF import, full library organization, comprehensive modern-screen accessibility and visual QA are not delivered by this initial candidate. Word support is bounded and must not be advertised as arbitrary full-fidelity conversion. Existing source and cloud validators are unchanged; no need to migrate existing records until a separately qualified document format is implemented.

Original regression tests explicitly use the legacy Markdown route where they assert Markdown-first workflow, not weaker assertions. New tests exercise the actual new guest default. Existing CI runs on all three browsers and captures screenshots plus sample exported files. Final visual review and integrated qualification required.
