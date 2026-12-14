# Edge cases and degradation policy

| Situation | Detection | Action / output |
|---|---|---|
| No material files (only `case.json`/`task.md`) | inventory empty | `status=failed` or `unable`; state what is missing; do not invent library |
| Empty file (0 bytes) | size == 0 | `status=empty`; skipped; recovery `skip_empty_file`; no chunks |
| Corrupt DOCX/XLSX/PPTX/ZIP | ZIP/XML test fails | `status=corrupt`; try external converter if available; else log failure, do not fabricate |
| Corrupt PDF / no text layer | `%PDF` header but no extractable text | try libraries/OCR; else `no_text_layer`; if external OCR text exists use `ingest-text` and mark low OCR confidence |
| Encrypted PDF/Office | `pdfinfo` Encrypted: yes / reader needs password | report `encrypted`; do not guess content |
| Unsupported binary/archive | magic + extension unknown | `unsupported_binary` / `unsupported_archive`; skipped and logged |
| Legacy `.doc/.xls/.ppt` | OLE header or extension | try `antiword`/`catdoc`/`pandoc`/`libreoffice`; else `unsupported_legacy_office` |
| Encoding not UTF-8 | strict decode fails | fallback encodings with recovery log; lossy decode tagged |
| File has no POSIX read bit | mode & 0o444 == 0 | `permission_restricted`; never read/quote content, even as root |
| `os.access(R_OK)` false / parent dir no execute bit | access check | `permission_denied` / `parent_directory_restricted` |
| Symlink escapes input root | resolved target outside root | `blocked_symlink_escape`; do not follow |
| Broken symlink | target stat fails | `broken_symlink`; skipped |
| Duplicate copies | equal SHA-256 | alias of canonical; inherits canonical version status; no fake version edges |
| Metadata register points to missing file | reference matching fails | `missing_references` in index audit + recovery `resolve_register_reference` unresolved |
| Register hash disagrees with file | SHA-256 comparison | `hash_mismatches` + `flag_hash_mismatch`; actual file hash is authoritative |
| Two similar current sources disagree on a number | masked-template Jaccard ≥0.72 + different numbers | `conflicting_evidence` (`numeric_disagreement`), both quotes preserved |
| Two similar sources disagree by negation | high template similarity + polarity difference | `conflicting_evidence` (`polarity_disagreement`), both quotes preserved |
| Only superseded/draft version answers | no current hit | `answered_with_version_caveat` with version warning |
| Question has no supporting passage | low/no coverage, no barrier | `not_found` with `missing_evidence` (unmatched terms, needed document) |
| Likely file is restricted/unreadable | metadata/title match in `access_barriers` | `permission_denied` / `unreadable`; list barrier files and what is needed |
| `output_contract` field unknown | contract resolver returns unmapped | leave `null`, list in `contract_coverage.missing`, set `partial`; fill real value via `answers.json.contract_fields` |
| No questions in `case.json` | question extractor empty | follow explicit operations in `task.md`; write answers manually if needed; result remains valid with `answers=[]` |
| Multiple current versions in one group | >1 current member | record uncertainty + `multiple_current_versions` conflict; do not silently choose |
| `answers.json` malformed | JSON parse error | finalize exits 2; fix JSON and rerun |
| Citation quote not found | verbatim check fails | citation marked unverified; result downgraded to `partial`; replace with exact quote from `search`/`ask` |
| Restricted file cited from content | citation on unreadable doc non-derived | rejected as invalid; only `derived_permission` metadata may be cited |
| Running low on time/calls | near budget | stop expanding; run `finalize` + `check_result_contract.py`; keep honest `partial` with `status_reason` |

## Cost / budget discipline

- `start` performs deterministic scan/extraction/indexing in one command; avoid re-running it unnecessarily.
- Use `brief.md`, `search`, `ask`, `show` rather than reading large files in full into context.
- Batch multiple questions into one `answers.json` edit and run `finalize` once.
- The evaluator records actual model calls and runtime; never fabricate benchmark scores or claim checks that were not run.