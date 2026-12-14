#!/usr/bin/env python3
"""Validate /app/output/result.json against case.json's output_contract.

Usage:
  python3 check_result_contract.py --case /input/case.json --result /app/output/result.json --check-files

Exit codes: 0 = no errors (warnings allowed), 2 = validation errors, 3 = input error.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import sys
from pathlib import Path
from typing import Any, Dict, List, Optional

for _stream in (sys.stdout, sys.stderr):
    try:
        _stream.reconfigure(encoding="utf-8")
    except Exception:
        pass
sys.path.insert(0, str(Path(__file__).resolve().parent))
import kb_core as core
import kb_contract as contract_lib


ALLOWED_STATUSES = {"success", "success_with_warnings", "partial", "failed", "unable", "cannot_determine", "refused"}
ANSWER_OK_STATUSES = {"answered", "answered_with_caveat", "answered_with_version_caveat", "conflicting_evidence"}
ANSWER_NULL_STATUSES = {"not_found", "insufficient_evidence", "permission_denied", "unreadable"}


def _check_artifacts(result: Dict[str, Any], result_path: Path, errors: List[Dict[str, Any]], warnings: List[Dict[str, Any]]) -> int:
    artifacts = result.get("artifacts")
    checked = 0
    if not isinstance(artifacts, dict):
        return 0
    out_dir = result_path.parent
    for name, val in artifacts.items():
        paths: List[str] = []
        if isinstance(val, str):
            paths = [val]
        elif isinstance(val, list):
            paths = [str(x) for x in val if isinstance(x, str)]
        elif isinstance(val, dict):
            for k in ("path", "file", "output"):
                if isinstance(val.get(k), str):
                    paths.append(val[k])
        for raw in paths:
            if not raw or raw.startswith(("http://", "https://")):
                continue
            p = Path(raw)
            if raw.startswith("/app/output/"):
                p = out_dir / raw[len("/app/output/"):]
            elif raw.startswith("/app/output"):
                p = out_dir
            elif not p.is_absolute():
                p = out_dir / p
            # only check files claimed as output artifacts
            if str(p).startswith(("/input", "/app/work", "/skills")):
                continue
            checked += 1
            if not p.exists():
                errors.append({"code": "artifact_missing", "message": f"artifact '{name}' path does not exist: {raw}"})
            elif p.is_file() and p.stat().st_size == 0:
                warnings.append({"code": "artifact_empty", "message": f"artifact '{name}' is empty: {raw}"})
    return checked


def _verify_citations(result: Dict[str, Any], errors: List[Dict[str, Any]], warnings: List[Dict[str, Any]]) -> Dict[str, Any]:
    inv = result.get("inventory")
    docs: Dict[str, Dict[str, Any]] = {}
    if isinstance(inv, dict):
        for d in inv.get("documents") or []:
            if isinstance(d, dict) and d.get("doc_id"):
                docs[d["doc_id"]] = d
    if not docs:
        for d in result.get("files") or []:
            if isinstance(d, dict) and d.get("doc_id"):
                docs[d["doc_id"]] = d
    answers = result.get("answers")
    if answers is None:
        answers = result.get("questions")
    if not isinstance(answers, list):
        answers = []
    total = 0
    valid = 0
    invalid = 0
    missing_cite_claims = 0
    null_without_reason = 0
    for a in answers:
        if not isinstance(a, dict):
            continue
        qid = a.get("id") or a.get("question_id") or "?"
        status = str(a.get("status") or "").lower()
        claims = a.get("claims") or []
        if status in ANSWER_OK_STATUSES:
            if not isinstance(claims, list) or not claims:
                errors.append({"code": "answer_without_claims", "message": f"answer {qid} status={status} has no claims"})
            else:
                for cl in claims:
                    if not isinstance(cl, dict):
                        continue
                    cits = cl.get("citations") or []
                    if not cits:
                        missing_cite_claims += 1
                        errors.append({"code": "claim_without_citation", "message": f"answer {qid} claim {cl.get('claim_id', '?')} has no citation"})
                    for cit in cits:
                        total += 1
                        ok = True
                        if not isinstance(cit, dict):
                            ok = False
                        else:
                            if not cit.get("doc_id") or not cit.get("quote") or not cit.get("locator"):
                                ok = False
                            if docs and cit.get("doc_id") and cit["doc_id"] not in docs:
                                ok = False
                            if cit.get("quote") and cit.get("quote_sha256"):
                                actual = hashlib.sha256(str(cit["quote"]).encode("utf-8")).hexdigest()
                                if actual != cit["quote_sha256"]:
                                    ok = False
                            if cit.get("doc_id") in docs and cit.get("sha256"):
                                if docs[cit["doc_id"]].get("sha256") and docs[cit["doc_id"]]["sha256"] != cit["sha256"]:
                                    ok = False
                        if ok:
                            valid += 1
                        else:
                            invalid += 1
                            errors.append({"code": "invalid_citation", "message": f"answer {qid} has an invalid/uncorroborated citation: {str(cit)[:160]}"})
        elif status in ANSWER_NULL_STATUSES:
            if a.get("answer") not in (None, "") and not a.get("claims"):
                null_without_reason += 1
                warnings.append({"code": "null_status_has_text", "message": f"answer {qid} status={status} has text but no claims/citations"})
            if not (a.get("missing_evidence") or a.get("uncertainty") or a.get("reason")):
                errors.append({"code": "non_answer_without_gap", "message": f"answer {qid} status={status} does not state what evidence is missing"})
        elif not status:
            warnings.append({"code": "answer_status_missing", "message": f"answer {qid} has no status"})
    checks = result.get("checks") or {}
    reported_invalid = None
    if isinstance(checks, dict):
        reported_invalid = (checks.get("citations") or {}).get("invalid")
    if reported_invalid not in (None, 0) and invalid == 0:
        errors.append({"code": "reported_invalid_citations", "message": f"result.checks reports {reported_invalid} invalid citation(s)"})
    return {"total": total, "valid": valid, "invalid": invalid, "missing_cite_claims": missing_cite_claims, "answers": len(answers)}


def check(case_path: Path, result_path: Path, check_files: bool = False) -> Dict[str, Any]:
    errors: List[Dict[str, Any]] = []
    warnings: List[Dict[str, Any]] = []
    checks: List[Dict[str, Any]] = []
    stats: Dict[str, Any] = {}

    def add(check_id: str, ok: bool, message: str, severity: str = "error") -> None:
        checks.append({"id": check_id, "ok": bool(ok), "message": message})
        if not ok:
            bucket = errors if severity == "error" else warnings
            bucket.append({"code": check_id, "message": message})

    if not case_path.exists():
        return {"ok": False, "errors": [{"code": "case_missing", "message": f"case.json not found: {case_path}"}], "warnings": [], "checks": [], "stats": {}}
    try:
        case_data = core.read_json(case_path)
    except Exception as exc:
        return {"ok": False, "errors": [{"code": "case_invalid", "message": f"case.json could not be parsed: {exc}"}], "warnings": [], "checks": [], "stats": {}}
    if not result_path.exists():
        return {"ok": False, "errors": [{"code": "result_missing", "message": f"result.json not found: {result_path}"}], "warnings": [], "checks": [], "stats": {}}
    try:
        result = core.read_json(result_path)
    except Exception as exc:
        return {"ok": False, "errors": [{"code": "result_invalid", "message": f"result.json could not be parsed: {exc}"}], "warnings": [], "checks": [], "stats": {}}
    if not isinstance(result, dict):
        return {"ok": False, "errors": [{"code": "result_shape", "message": "result.json root must be a JSON object"}], "warnings": [], "checks": [], "stats": {}}

    # case_id
    expected_case_id = core.extract_case_id(case_data, case_path) if isinstance(case_data, dict) else None
    actual_case_id = result.get("case_id")
    if expected_case_id:
        add("case_id_matches", actual_case_id is not None and str(actual_case_id) == str(expected_case_id),
            f"result.case_id={actual_case_id!r} must match case.case_id={expected_case_id!r}")
    else:
        add("case_id_present", bool(actual_case_id), "result.case_id is required")
    stats["case_id"] = actual_case_id

    # status
    status = result.get("status")
    add("status_valid", isinstance(status, str) and status in ALLOWED_STATUSES,
        f"status must be one of {sorted(ALLOWED_STATUSES)}; got {status!r}")

    # output contract fields
    cv = contract_lib.validate_contract_fields(result, case_data)
    stats["contract"] = cv
    add("contract_fields_present", len(cv["missing"]) == 0,
        "missing output_contract fields: " + (", ".join(cv["missing"]) if cv["missing"] else "none"))
    if cv["empty"]:
        sev = "error" if status in ("success",) else "warning"
        add("contract_fields_nonempty", False, "empty output_contract fields: " + ", ".join(cv["empty"]), severity=sev)
    if isinstance(result.get("contract_coverage"), dict):
        cm = result["contract_coverage"].get("missing") or []
        if cm:
            add("contract_coverage_complete", False, "contract_coverage reports unmapped fields: " + ", ".join(map(str, cm)), severity="error" if status == "success" else "warning")

    # inventory & core structures
    inv = result.get("inventory") or {}
    inv_docs = inv.get("documents") if isinstance(inv, dict) else None
    if inv_docs is None:
        inv_docs = result.get("files") or []
    add("inventory_present", isinstance(inv_docs, list) and len(inv_docs) > 0, "inventory.documents/files must be a non-empty list")
    stats["documents"] = len(inv_docs) if isinstance(inv_docs, list) else 0
    for field in ("directories", "metadata", "versions", "permissions"):
        val = result.get(field)
        present = isinstance(val, (list, dict)) and len(val) > 0
        add(f"section_{field}", present, f"top-level section '{field}' should be present and non-empty", severity="warning")
    for field in ("duplicates", "aliases", "uncertainty", "conflicts", "operations", "recovery"):
        add(f"section_{field}_present", field in result and isinstance(result.get(field), (list, dict)), f"top-level section '{field}' should be present", severity="warning")
    add("status_reason_present", isinstance(result.get("status_reason"), str) and bool(result.get("status_reason", "").strip()), "status_reason should explain the outcome", severity="warning")
    add("sources_present", isinstance(result.get("sources"), dict) and len(result.get("sources") or {}) > 0, "sources section should record input provenance", severity="warning")
    if isinstance(result.get("uncertainty"), list) and len(result["uncertainty"]) > 0 and status == "success":
        add("status_honesty", False, "uncertainty is non-empty but status is 'success'; prefer 'success_with_warnings' or 'partial'", severity="warning")

    # answers / citations
    cit_stats = _verify_citations(result, errors, warnings)
    stats["citations"] = cit_stats
    add("citations_valid", cit_stats["invalid"] == 0, f"{cit_stats['invalid']} invalid citation(s) found")
    add("claims_cited", cit_stats["missing_cite_claims"] == 0, f"{cit_stats['missing_cite_claims']} claim(s) lack citations")

    # case questions coverage
    questions = core.extract_questions(case_data if isinstance(case_data, dict) else {}, "")
    answers = result.get("answers") or result.get("questions") or []
    if isinstance(answers, list) and questions:
        answered_ids = {str(a.get("id") or a.get("question_id")) for a in answers if isinstance(a, dict)}
        expected_ids = [str(q["id"]) for q in questions]
        missing_q = [qid for qid in expected_ids if qid not in answered_ids]
        if missing_q:
            # also match by text when IDs differ across agents
            ans_texts = {core.norm_text(str(a.get("question") or "")) for a in answers if isinstance(a, dict)}
            missing_q = [qid for qid in missing_q if core.norm_text(next((q["question"] for q in questions if str(q["id"]) == qid), "")) not in ans_texts]
        add("questions_covered", len(missing_q) == 0, "case questions missing from answers: " + (", ".join(missing_q) if missing_q else "none"), severity="error")
        stats["questions"] = {"expected": len(expected_ids), "answers": len(answers), "missing": missing_q}
    else:
        stats["questions"] = {"expected": len(questions), "answers": len(answers) if isinstance(answers, list) else 0}

    # artifacts
    checked_artifacts = 0
    if check_files:
        checked_artifacts = _check_artifacts(result, result_path, errors, warnings)
    stats["artifacts_checked"] = checked_artifacts
    add("artifacts_present", True if not check_files else True, "artifact file checks completed" if check_files else "artifact existence checking skipped (pass --check-files)")

    ok = len(errors) == 0
    return {
        "ok": ok,
        "errors": errors,
        "warnings": warnings,
        "checks": checks,
        "stats": stats,
        "case": str(case_path),
        "result": str(result_path),
    }


def main(argv: Optional[List[str]] = None) -> int:
    parser = argparse.ArgumentParser(description="Check result.json against case.json output contract")
    parser.add_argument("--case", required=True, help="Path to /input/case.json")
    parser.add_argument("--result", required=True, help="Path to /app/output/result.json")
    parser.add_argument("--check-files", action="store_true", help="Verify artifact paths listed in result.json exist")
    parser.add_argument("--out", help="Optional path to write JSON report")
    parser.add_argument("--json", action="store_true", help="Print only JSON")
    args = parser.parse_args(argv)
    case_path = Path(args.case)
    result_path = Path(args.result)
    if not case_path.exists() or not result_path.exists():
        report = check(case_path, result_path, args.check_files)
        if args.out:
            core.json_dump(Path(args.out), report)
        print(json.dumps(report, ensure_ascii=False, indent=2))
        return 3
    report = check(case_path, result_path, args.check_files)
    if args.out:
        core.json_dump(Path(args.out), report)
    if args.json:
        print(json.dumps(report, ensure_ascii=False, indent=2))
    else:
        print(f"contract check: {'PASS' if report['ok'] else 'FAIL'} | errors={len(report['errors'])} warnings={len(report['warnings'])}")
        for e in report["errors"]:
            print(f"  ERROR [{e['code']}] {e['message']}")
        for w in report["warnings"]:
            print(f"  WARN  [{w['code']}] {w['message']}")
        print(f"  stats: documents={report['stats'].get('documents')} citations={report['stats'].get('citations')} contract={report['stats'].get('contract', {}).get('contract_keys')}")
    return 0 if report["ok"] else 2


if __name__ == "__main__":
    raise SystemExit(main())