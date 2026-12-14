# Evidence, locators, retrieval, and source-linked QA

## 1. What the toolkit extracts

For every readable file the toolkit records:
- absolute/relative path, basename, extension, detected MIME/type, role, size, mtime;
- SHA-256 of raw bytes;
- POSIX mode bits, read/execute bits, symlink and root-containment status;
- extracted paragraphs with exact character/line offsets, Markdown/PDF/Office section, PDF page, and table/sheet/record coordinates;
- metadata inferred from frontmatter, document properties, first heading, filename and sidecar registers, with provenance entries.

Supported extractors: plain text/Markdown/reStructuredText/TeX/HTML/CSV/TSV/JSON/JSONL/YAML/XML/BibTeX/RIS/log/code; DOCX/XLSX/PPTX via ZIP+XML; PDF via `pdftotext`/`pdfinfo` then Python PDF libraries (PyMuPDF/pypdf/pdfplumber), then optional OCR (`pdftoppm`+`tesseract`). Unsupported/old Office formats use `antiword`/`catdoc`/`pandoc`/`libreoffice` if present.

No extractor result is fabricated: empty files, corrupt ZIP/PDF, encrypted PDFs, unsupported binaries, images without OCR, and permission-restricted files are explicitly marked and logged.

## 2. Chunk and locator format

Each paragraph becomes a chunk (overlong paragraphs split on sentence boundaries). A locator is human-readable and machine-checkable:

`<rel_path> :: p.<page> | <section> | ¶<paragraph> | L<start>-L<end>`

Not all components exist for every format. For records, sheets, tables, and derived metadata, `<section>` carries the column/sheet/table context and the locator says `derived`.

The citation object is:

```json
{
  "doc_id": "D007",
  "path": "library/protocol_v2.md",
  "sha256": "720b90e7…",
  "version": "v2",
  "version_status": "current",
  "locator": "library/protocol_v2.md :: Assay Protocol v2.0 > 1. Sample preparation ¶3 L11",
  "section": "Assay Protocol v2.0 > 1. Sample preparation",
  "page": null,
  "paragraph": 3,
  "line_start": 11,
  "line_end": 11,
  "char_start": 141,
  "char_end": 188,
  "quote": "The main assay uses a sample size of 144 wells.",
  "quote_sha256": "…"
}
```

Rules:
- `quote` is a verbatim substring of the cited extracted paragraph (whitespace-normalised comparison).
- `sha256` pins the file version.
- `version` / `version_status` tell the reader whether this is a current or superseded source.
- If you change a citation, keep the quote exact or rerun `search`/`ask` to get a valid one.

## 3. Using `search` and `ask`

```bash
python3 /skills/weekly-skill/scripts/kb_repair.py search \
  --db /app/output/search_index.sqlite --query "sample size current protocol" --topk 8
python3 /skills/weekly-skill/scripts/kb_repair.py ask \
  --db /app/output/search_index.sqlite --question "What sample size does the current protocol require?"
python3 /skills/weekly-skill/scripts/kb_repair.py show --work /app/work --doc-id D007
```

`search` uses a custom BM25-style scorer over words and CJK bigrams, with exact-phrase, title/section, authority-status and role boosts. Superseded copies are down-weighted unless the query asks for historical versions; exact duplicate copies are down-weighted so the canonical file wins.

`ask` returns a provisional answer object with `status`, `claims`, `citations`, `confidence`, `conflicts`, `access_barriers`, `file_matches` and a `retrieval_trace`. Treat it as a **verified starting point**, not as ground truth for a hidden case: confirm the quote and version status against the actual file when stakes are high.

## 4. Derived metadata records (`derived_*` chunks)

Library-management questions (permissions, duplicates, version graph, inventory counts, aliases, register audit) are often answered by computed metadata rather than by a prose paragraph. `build_derived_chunks` creates explicitly labelled records with `kind` values:
`derived_metadata`, `derived_permission`, `derived_duplicate`, `derived_version`, `derived_alias`, `derived_inventory`, `derived_index`.

- They are excluded from ordinary content search unless the question intent is permissions/duplicates/versions/inventory/metadata.
- Their `locator` and `quote` state that they are derived from file hashes/metadata/version notes, so no reader mistakes them for source prose.
- A restricted/unreadable document may **only** be cited through `derived_permission` metadata (access class/mode/status). Its content is never read or quoted.
- A source-prose claim must still cite a real extracted paragraph, not a derived record.

## 5. Question status and evidence logic

- `answered`: strongest hits are current (or non-versioned readable) and query-term coverage is adequate; claims have verified citations.
- `answered_with_caveat`: coverage is low or evidence is weak; explain the caveat.
- `answered_with_version_caveat`: best evidence is superseded/draft; state that no current support was found.
- `conflicting_evidence`: two current sources have similar templates with different numeric values (`numeric_disagreement`) or opposite polarity (`polarity_disagreement`). Both quotes are preserved; do not pick one silently.
- `insufficient_evidence` / `not_found`: no adequate passage; populate `missing_evidence` (e.g. unmatched query terms, missing document type).
- `permission_denied` / `unreadable`: relevant file is restricted or unextractable; list the barrier file(s) and what would be needed (e.g. readable copy, OCR text).

## 6. Writing verified answers to `answers.json`

Start from `/app/work/answers_template.json`. Keep the `id` and `question` fields, replace or extend `claims`/`citations`, and set `status`/`confidence` honestly. You may omit questions you agree with: `finalize` merges by `id` or question text and keeps the draft for omitted entries.

Checklist before finalizing:
- [ ] Every `answered*` or `conflicting_evidence` answer has at least one claim and every claim has at least one citation.
- [ ] Every quote appears verbatim in the cited document (or in a `derived_*` metadata record).
- [ ] The cited version status is appropriate for the question (current for current facts; superseded only with caveat/history intent).
- [ ] Duplicate copies cite the canonical file where possible.
- [ ] Non-answers (`not_found`, `permission_denied`, etc.) state what evidence is missing.
- [ ] Conflicts list both sides with citations.
- [ ] No credential, API key, or invented benchmark score is present anywhere.