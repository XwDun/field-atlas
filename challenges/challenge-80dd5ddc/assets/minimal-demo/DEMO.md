# Minimal synthetic demo (示意)

This directory is a **synthetic illustrative example**, not an official evaluation case.
All files and numbers here are invented to demonstrate the workflow of `kb_repair.py`.

Contents:
- `case.json` - a synthetic `output_contract`, material root `library`, and 8 questions covering content QA, version identity, numeric conflict, unanswerable question, aliases, duplicates, permissions and inventory.
- `library/` - 11 tiny files including a duplicate copy, an administrative version note, a CSV metadata register, an existing defective `catalog.json`, a conflicting pair of validation notes, an empty file and a corrupt DOCX.

Run from the repository root:

```bash
python3 submission/scripts/kb_repair.py start \
  --case submission/assets/minimal-demo/case.json \
  --root submission/assets/minimal-demo --work /tmp/kb-demo-work --out /tmp/kb-demo-out
python3 submission/scripts/kb_repair.py finalize \
  --case submission/assets/minimal-demo/case.json \
  --work /tmp/kb-demo-work --out /tmp/kb-demo-out
python3 submission/scripts/check_result_contract.py \
  --case submission/assets/minimal-demo/case.json \
  --result /tmp/kb-demo-out/result.json --check-files
```

Schematic (illustrative only, NOT a formal answer):
- `protocol_v2.md` and `archive/protocol_v2_copy.md` share SHA-256 and form an exact-duplicate alias group; the canonical file is `protocol_v2.md`.
- `protocol_v2.md` is current and supersedes `protocol_v1.md` (explicit version note + CSV metadata).
- `validation_a.md` says 73.5% and `validation_b.md` says 68.0% for compound X yield -> conflicting evidence, both sides preserved.
- Q4 has no supporting passage -> `not_found` with missing-evidence notes.
- `empty.txt` is skipped as empty and `corrupt_notes.docx` is reported as corrupt; no content is fabricated.
- A question about restricted/unreadable content is answered from `derived_permission` filesystem metadata only, never from file content.