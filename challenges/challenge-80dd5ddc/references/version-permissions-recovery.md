# Version, permission, duplicate, index and recovery rules

## 1. Metadata and provenance

Each document gets a canonical metadata record: `title`, `authors`, `year`, `date`, `doi`, `arxiv_id`, version fields, `language`, `tags`, `source`, `document_type`, `aliases`, `sha256`.
Every field records where it came from in `metadata_provenance` (`frontmatter`, `document_properties`, `first_heading`, `filename_stem`, `metadata_record`, ...).
When a sidecar register (CSV/JSON/XLSX/YAML) or `case.json` supplies a conflicting value, **both values are preserved** in `metadata_conflicts`; no silent overwrite or averaging.

## 2. Duplicates and aliases

- **Exact duplicate**: identical SHA-256 (and non-empty). A canonical document is chosen preferring current status, highest version, non-copy filename, shallower path, then lexicographic path. Other members get `duplicate_of=<canonical>` and inherit the canonical version status. Exact duplicates never create version-order edges.
- **Alias group**: normalised filename/title (after stripping `vN`, `rev`, `final`, `draft`, `copy`, `(1)`, `副本` etc.) or sidecar `alias`/`aliases` fields. Alias groups are merged when they describe the same member set.
- **Near duplicate**: content 5-shingle Jaccard ≥ 0.82 (reported but does not silently merge content).
- A symlink is recorded with its target and `inside_root` flag; escaping symlinks are blocked, broken symlinks are reported missing.

## 3. Version resolution

1. **Explicit metadata**: `version`, `revision`, `status`, `supersedes`, `superseded_by`, `effective_date` from sidecar register or `case.json`.
2. **Administrative version notes**: paragraphs in files whose name/role indicates version notes/README/changelog/admin notes (or explicit `supersedes`/`replaces` statements anywhere). Recognised patterns include:
   - `X supersedes Y`, `X replaces Y`, `X 替代 Y`, `X 取代 Y`
   - `Y is superseded by X`, `Y was replaced by X`, `Y 被 X 替代`, `Y 由 X 替代`
   - `current/latest/authoritative version is X`, `X 为现行/最新版本`
   - `obsolete/deprecated/archived/withdrawn`, `已作废/已废弃/旧版/停止使用`
   Status keywords are matched only outside the mentioned filenames/aliases (so a directory named `archive/` does not make a current file superseded).
3. **Filename/metadata inference**: `v1`/`v2.1`/`rev3`, ISO-like dates, `draft`/`final`/`published` stages. If no explicit current designation exists, the highest version/date is selected as `current` with `version_confidence=inferred_most_recent` and an `uncertainty` entry.
4. Multiple current members in one group are **not silently resolved**: recorded in `uncertainty` and `conflicts` (`multiple_current_versions`).

Version graph output:
- `groups[]`: `group_id`, `current_doc_id`, `current_doc_ids`, sorted `members` with `version_label`, `version_status`, `duplicate_of`, `status_evidence`.
- `edges[]`: `{from, to, relation: "supersedes", explicit: true|false, evidence: [...]}`.
- `current_documents`, `superseded_documents`, `draft_documents`, `unknown_documents`, `ungrouped_unreadable`.
- Every status/edge that came from a note carries a verbatim quote and locator in `evidence`.

## 4. Permission model

`file_access_info` records:
- `mode_octal`, `read_bits`/`write_bits`/`execute_bits`;
- `process_readable` via `os.access(path, os.R_OK)`;
- symlink, target, `inside_root`;
- parent directory execute/search-bit check (on POSIX);
- `access_class`:
  - `public_read`, `group_or_other_read`, `owner_only_read` — readable;
  - `permission_restricted` (no POSIX read bit), `permission_denied` (`os.access` fails), `parent_directory_restricted`;
  - `blocked_symlink_escape`, `broken_symlink`;
  - `missing`.

Policy:
- If not readable/restricted, the file is **not opened for content extraction** (even if the process runs as root). Only size/mode/symlink metadata is recorded.
- Restricted/unreadable files appear in `permissions` and `skipped` with reasons and in `recovery.actions` (`skip_permission_restricted` / `skip_unreadable`, outcome `skipped_not_bypassed`).
- A question about their content returns `permission_denied`/`unreadable` with `access_barriers`.
- A question about access/permissions may cite the machine-derived `derived_permission` record (path, mode, access class, readable=false); never content.
- If sidecar metadata declares an `access`/`permissions` policy, it is recorded as metadata and reported alongside actual filesystem permissions; actual filesystem permission is never overridden by a label.

## 5. Existing index / register audit and recovery

For any readable file whose role/name suggests an index, catalog, manifest, registry or metadata register:
1. Back up original bytes to `/app/work/backups/<rel_path>` with SHA-256.
2. Inspect records: match references to actual files; report `missing_references`, `unindexed_documents`, `hash_mismatches`, `duplicate_register_entries`.
3. If SQLite/binary index: inspect tables and row counts read-only, then rebuild.
4. Rebuild `/app/output/search_index.sqlite` deterministically from current readable source files + labelled derived metadata records.
5. Log `rebuild_binary_index` / `resolve_register_reference` / `flag_hash_mismatch` etc. in `recovery.actions` and `operations_log.jsonl`.

Other recovery actions:
- **Encoding fallback**: UTF-8 → BOM/UTF-16 → GB18030/Big5/Shift-JIS/EUC-KR → CP1252/Latin-1; recorded with encoding and lossiness.
- **PDF no text layer**: try OCR (`pdftoppm`+`tesseract`) when available; otherwise status `no_text_layer`. If the harness provides external OCR/render text, use `kb_repair.py ingest-text` to add paragraphs, rebuild the index, and record `ingest_external_text` with low OCR confidence.
- **Corrupt ZIP/Office/PDF/empty file**: skipped, logged, never fabricated.
- **External converter** for legacy Office if available; otherwise `unsupported_legacy_office`.
- **Metadata conflicts**: both values kept; logged.
- **Missing declared material**: listed in `sources.missing_declared_materials` and recovery log.

## 6. Physical organization

`organization_plan.json` always maps every document to a proposed path (`current/`, `versions/<group>/`, `duplicates/`, `administration/`, `registers/`) with `copy_allowed`, version status, duplicate relationship and reason.
`kb_repair.py organize` materializes `/app/output/organized_library/` **only for readable allowed files**, copies originals unchanged, creates `manifest.json`/`aliases.json`/`README.md`, skips restricted files without copying content, and records an `organize_library` operation.
The original `/input` tree is never modified.