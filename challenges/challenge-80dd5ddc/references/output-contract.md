# Output contract, status, and result.json

## 1. `output_contract` shapes supported

`kb_contract.extract_contract` accepts:

1. dict of field name → description/schema, e.g.
   `{"inventory": "list of files", "versions": {...}, "answers": [...]}`
2. list of field names: `["inventory", "metadata", "versions", "answers", "uncertainty"]`
3. list of objects: `[{"name": "inventory", "type": "array"}, ...]`
4. wrapper: `{"fields": [...], "required_fields": [...]}` or `{"properties": {...}}`

All original field names are preserved **exactly** as top-level keys of `/app/output/result.json`.
`result.json` also always includes `case_id`, `status`, `status_reason`, `summary`, canonical sections, `checks`, `contract_coverage`, and artifact paths.

## 2. Deterministic field mapping

Common contract names are mapped to real result sections (table below). CamelCase, hyphenated, and snake_case names are normalised. Unknown names are **not fabricated**: `finalize` leaves them `null`, lists them under `contract_coverage.missing`, and marks the result `partial` unless the agent supplies them.

| Contract field names (examples) | Result source |
|---|---|
| `inventory`, `file_inventory`, `files`, `catalog`, `manifest` | `inventory` / `files` |
| `directories`, `directory_tree` | `directories` |
| `metadata`, `document_metadata`, `metadata_table` | `metadata` |
| `duplicates`, `duplicate_files`, `duplicate_groups` | `duplicates` |
| `aliases`, `alias_groups` | `aliases` |
| `versions`, `version_graph`, `version_relations`, `version_relationships` | `versions` / `version_graph` |
| `permissions`, `permission_status`, `access_control` | `permissions` |
| `answers`, `questions`, `qa`, `qa_pairs`, `answers_by_id` | `answers` / `questions` |
| `searches`, `search_results`, `retrieval` | `searches` |
| `operations`, `operations_log`, `change_log` | `operations` |
| `recovery`, `recovery_log`, `recoveries` | `recovery` |
| `failures`, `skipped`, `conflicts`, `uncertainty`, `limitations` | corresponding sections |
| `sources`, `provenance`, `evidence`, `evidence_index`, `citations` | `sources` / `evidence_index` |
| `hashes`, `checksums`, `integrity` | `hashes` |
| `summary`, `report`, `overview` | `summary` |
| `artifacts`, `outputs`, `deliverables` | `artifacts` |
| `status`, `status_reason`, `case_id` | core fields |

## 3. Filling unknown contract fields

If a contract field has no deterministic mapping, put its real value in `/app/work/answers.json`:

```json
{
  "contract_fields": {
    "custom_field_from_contract": {"...": "actual content"}
  }
}
```

`finalize` applies `contract_fields` last and marks the field under `contract_coverage.agent_filled`.
Never fill a field with an invented number or "TODO".

## 4. Status decision rules

Allowed top-level `status` values: `success`, `success_with_warnings`, `partial`, `failed`, `unable`, `cannot_determine`, `refused`.
Per-answer status values: `answered`, `answered_with_caveat`, `answered_with_version_caveat`, `conflicting_evidence`, `insufficient_evidence`, `not_found`, `permission_denied`, `unreadable`.

| Evidence state | Result status |
|---|---|
| all requested outputs complete; all claims cited & verified; no warnings | `success` |
| complete but documented skips/restrictions/uncertainty/conflicts (or non-`answered` answer due to genuine evidence gap) | `success_with_warnings` |
| missing contract field, invalid/unverified citation, some question unanswered | `partial` |
| no usable material at all, or task cannot be executed | `failed` / `unable` |
| input is not a readable document and can be refused explicitly | `refused` |

The checker downgrades `success`/`success_with_warnings` to `partial` when self-check finds errors; do not fight the checker.

## 5. Required `/app/output` artifacts

All are written by `start`/`finalize`; keep them consistent:

- `result.json` — main structured result (must exist).
- `inventory.json` — documents, directories, controls, digest.
- `metadata.json`, `metadata.csv` — canonical metadata with provenance/conflicts.
- `duplicates.json`, `version_graph.json`, `permissions.json`.
- `evidence_index.json` — every verified citation with doc/path/SHA-256/locator/quote/quote_sha256.
- `search_index.sqlite` — queryable SQLite index (`documents`, `chunks`, optional `chunks_fts`).
- `index_manifest.json`, `organization_plan.json`, `searches.json`.
- `operations_log.jsonl` — ordered operations with timestamps/status/details.
- `recovery_log.json` — skips, fallbacks, conflicts, index rebuilds.
- `REPORT.md` — human-readable survey.
- `self_check.json` — independent validation output.
- `run_manifest.json` — SHA-256/size of inputs and generated outputs.

## 6. Re-running / reproducibility

- Original inputs under `/input` are never modified.
- Existing indexes/registers are copied to `/app/work/backups/` before rebuilding.
- `library_digest = sha256(sorted(rel_path | sha256 | size))` identifies the scanned library state.
- `operations_log.jsonl` + `recovery_log.json` + `search_index.sqlite` + `run_manifest.json` let another person re-run the same queries and compare hashes/citations.
- `check_result_contract.py --case ... --result ... --check-files` is the final gate.