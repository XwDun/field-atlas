# Evaluation checklist (16 rubric items + reproducibility)

This checklist maps the fixed rubric dimensions to concrete artifacts produced by the Skill.
It is a **self-check aid**, not a claim of official scores; official comparison and scoring are produced by the platform.

## A. Actual effect (40)

| Rubric point | Where to verify |
|---|---|
| Task completion (15) | `result.json`: `status`, `answers` covering every case question, all `output_contract` fields present; `REPORT.md` mirrors the result |
| Result correctness (15) | Every claim has citations with exact `quote` verified against extracted text; `checks.citations.invalid == 0`; version status correct (current vs superseded); conflicts preserved |
| Result completeness (5) | Six dimensions covered: file types (`inventory.documents[].file_type`), metadata fields (`metadata[]` with provenance), directory hierarchy (`directories[]`), duplicates (`duplicates[]`), version differences (`versions.groups/edges`), permissions/source (`permissions[]`, `sources`) |
| Verifiability (5) | `sha256`, `quote_sha256`, `library_digest`, `evidence_index.json`, `search_index.sqlite`, `operations_log.jsonl`, `recovery_log.json`, `run_manifest.json`; `check_result_contract.py --check-files` |

## B. Usage gain (25)

- The Skill prescribes one deterministic `start` → targeted `search`/`ask` → `finalize` loop, reducing retrieval rounds and manual cross-checking compared with ad-hoc file reading.
- Quality mechanisms: permission-aware search, canonical-vs-duplicate ranking, version-status filtering, quote verification, conflict detection, explicit gap statuses.
- Gain verifiability: the platform runs base vs Skill Agent on the same fixed cases; this Skill additionally keeps `operations_log.jsonl`, `self_check.json`, `contract_coverage`, and per-answer `retrieval_trace` so every step is inspectable.
- Do not write invented comparison scores into the submission.

## C. Innovation gain (15)

- New capabilities: deterministic permission/version/duplicate graph; file-hash/line-span anchored citations; `derived_*` metadata evidence separated from prose; conservative numeric/polarity conflict detection; honest `not_found`/`permission_denied` decisions; index audit + rebuild with original backup.
- Method improvements: CJK bigram + English stem BM25, exact-phrase and section/title boosts, duplicate-copy suppression, version-aware authority weighting, sentence-level quote extraction.
- Innovation boundary: clearly stated non-goals (no numerical reproduction, no fabricated OCR, no bypassing permissions, no unsupported visual claims).

## D. Reliability / experience (10)

| Point | Where to verify |
|---|---|
| Invocation & ease (3) | `SKILL.md` provides exact commands; `brief.md` lists next steps; `answers_template.json` is editable; unknown contract fields readable via `contract` command |
| Stability (4) | Standard-library fallbacks; PDF/Office/text extractors; SQLite index rebuild; deterministic sort/IDs; failing extractor caught per-file without crashing the run |
| Exception handling (3) | `references/edge-cases.md`, `recovery_log.json`, `skipped`/`failures`, `permission_denied`/`unreadable` statuses, `ingest-text` for OCR text, honest `partial` downgrade |

## E. Ecosystem contribution (10)

| Point | Where to verify |
|---|---|
| Documentation completeness (3) | `SKILL.md` + `references/output-contract.md`, `evidence-and-qa.md`, `version-permissions-recovery.md`, `edge-cases.md`, `evaluation-checklist.md`, `SUBMISSION.md` |
| Reusability (4) | Self-contained scripts, generic `output_contract` mapping, synthetic `assets/minimal-demo/`, explicit dependencies and exit codes |
| Shareability (3) | `SUBMISSION.md` explains real problem, solution and verification; `GITHUB_URL.txt` points to a public copy when available |

## F. Final gate

1. `result.json` has `case_id` and every `output_contract` field (non-empty where expected).
2. `status` is honest; `status_reason` explains gaps; `success` is not used with unresolved errors/uncertainties.
3. Every answered claim has at least one verified citation with file/version/locator/verbatim quote.
4. Non-answers state `missing_evidence`.
5. Restricted/unreadable files were not read/bypassed; they appear in permissions/recovery.
6. `check_result_contract.py --case ... --result ... --check-files` exits 0 (or any remaining error is explicitly documented as `partial`).
7. No credentials, API keys, or fabricated scores appear in any submission file.