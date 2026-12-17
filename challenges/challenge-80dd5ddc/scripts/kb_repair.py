#!/usr/bin/env python3
"""Versioned research-library QA skill: start / finalize / search / ask / show / contract / organize.

Run `start` first, inspect /app/work/brief.md, optionally edit /app/work/answers.json,
then run `finalize`.  Standard-library only; optional external converters for PDF/OCR/legacy Office.
"""
from __future__ import annotations

import argparse
import copy
import csv
import datetime as _dt
import hashlib
import json
import os
import re
import shutil
import sqlite3
import sys
import textwrap
import time
from pathlib import Path
from typing import Any, Dict, Iterable, List, Optional, Tuple

for _stream in (sys.stdout, sys.stderr):
    try:
        _stream.reconfigure(encoding="utf-8")
    except Exception:
        pass
sys.path.insert(0, str(Path(__file__).resolve().parent))
import kb_core as core
import kb_index as idx
import kb_contract as contract_lib


SKILL_ROOT = Path(__file__).resolve().parent.parent


def _default_root(case_path: Path) -> Path:
    if Path("/input").exists():
        return Path("/input")
    return case_path.parent if case_path.parent.exists() else Path.cwd()


def _load_case_and_task(args: argparse.Namespace) -> Tuple[Path, Dict[str, Any], Path, str, str]:
    case_path = Path(args.case)
    root = Path(args.root) if getattr(args, "root", None) else _default_root(case_path)
    work = Path(args.work) if getattr(args, "work", None) else Path("/app/work")
    out = Path(args.out) if getattr(args, "out", None) else Path("/app/output")
    if not case_path.exists():
        alt = root / "case.json"
        if alt.exists():
            case_path = alt
    case_data: Dict[str, Any] = {}
    case_parse_error = None
    if case_path.exists():
        try:
            loaded = core.read_json(case_path)
            if isinstance(loaded, dict):
                case_data = loaded
        except Exception as exc:
            case_parse_error = str(exc)
    task_path = Path(args.task) if getattr(args, "task", None) else (case_path.parent / "task.md")
    if not task_path.exists() and root.exists():
        alt_task = root / "task.md"
        if alt_task.exists():
            task_path = alt_task
    task_md = ""
    if task_path.exists():
        try:
            task_md = task_path.read_text(encoding="utf-8", errors="replace")
        except Exception:
            task_md = ""
    if case_parse_error:
        case_data["_parse_error"] = case_parse_error
    return case_path, case_data, task_path, task_md, str(root)


def _kind_from_ext(ext: str) -> str:
    ext = ext.lower()
    if ext == ".pdf": return "pdf"
    if ext == ".docx": return "docx"
    if ext == ".xlsx": return "xlsx"
    if ext == ".pptx": return "pptx"
    if ext in (".md", ".markdown"): return "markdown"
    if ext == ".csv": return "csv"
    if ext == ".tsv": return "tsv"
    if ext in (".json", ".ipynb"): return "json"
    if ext in (".jsonl", ".ndjson"): return "jsonl"
    if ext in (".yaml", ".yml"): return "yaml"
    if ext in (".html", ".htm"): return "html"
    if ext == ".xml": return "xml"
    if ext in (".tex", ".latex"): return "tex"
    if ext == ".bib": return "bib"
    if ext == ".ris": return "ris"
    if ext in core.INDEX_EXTS: return "index_binary"
    if ext in core.IMAGE_EXTS: return "image"
    if ext in (".zip", ".tar", ".gz", ".tgz", ".7z", ".rar"): return "archive"
    if ext in core.LEGACY_OFFICE_EXTS: return "legacy_" + ext.lstrip(".")
    if ext in core.TEXT_EXTS: return "text"
    return "binary"


def _iso_mtime(st: os.stat_result) -> Optional[str]:
    try:
        return _dt.datetime.fromtimestamp(st.st_mtime, _dt.timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z")
    except Exception:
        return None


def _op(ops: List[Dict[str, Any]], op: str, target: Any, status: str, details: Optional[Dict[str, Any]] = None) -> None:
    ops.append({
        "seq": len(ops) + 1,
        "timestamp": core.utc_now(),
        "op": op,
        "target": str(target),
        "status": status,
        "details": details or {},
    })


def _doc_title_fallback(doc: Dict[str, Any]) -> str:
    stem = doc.get("stem") or doc.get("name") or doc.get("doc_id") or "Untitled"
    return re.sub(r"[_\-]+", " ", stem).strip().title()


def mime_guess(name: str) -> str:
    import mimetypes
    return mimetypes.guess_type(name)[0] or "application/octet-stream"


def build_documents(
    discovery: Dict[str, Any],
    root: Path,
    work: Path,
    out: Path,
    case_data: Dict[str, Any],
) -> Tuple[List[Dict[str, Any]], List[Dict[str, Any]], List[Dict[str, Any]], List[Dict[str, Any]]]:
    """Return (docs, control_records, operations, recovery_actions)."""
    docs: List[Dict[str, Any]] = []
    ops: List[Dict[str, Any]] = []
    recovery: List[Dict[str, Any]] = []
    tmpdir = work / "tmp"
    tmpdir.mkdir(parents=True, exist_ok=True)

    material_paths: List[Path] = discovery.get("material_paths") or []
    for i, p in enumerate(material_paths, 1):
        doc_id = f"D{i:03d}"
        rel = p.as_posix()
        try:
            rel = p.resolve(strict=False).relative_to(root.resolve()).as_posix()
        except Exception:
            pass
        name = p.name
        stem = Path(name).stem
        ext = p.suffix.lower()
        mime = "text/markdown" if ext in (".md", ".markdown") else mime_guess(name)
        perms = core.file_access_info(p, root)
        try:
            st = p.stat()
            size_bytes = st.st_size
            modified = _iso_mtime(st)
        except OSError:
            size_bytes = None
            modified = None
        doc: Dict[str, Any] = {
            "doc_id": doc_id, "id": doc_id, "path": str(p), "rel_path": rel, "name": name, "stem": stem,
            "extension": ext, "mime": mime, "file_type": _kind_from_ext(ext), "role": "document", "roles": ["document"],
            "is_declared_material": True,
            "size_bytes": size_bytes, "sha256": None, "modified_time": modified,
            "permissions": perms, "status": "pending", "readable": bool(perms.get("readable")),
            "extractor": None, "encoding": None, "encoding_recovered": False, "lossy": False,
            "ocr_used": False, "ocr_confidence": None, "extraction_warnings": [], "extraction_reason": None,
            "raw_text": "", "paragraphs": [], "records": [], "extracted_metadata": {},
            "metadata": {}, "metadata_provenance": [], "metadata_conflicts": [],
            "aliases": [], "title": None, "authors": [], "year": None, "date": None,
            "doi": None, "arxiv_id": None,
            "explicit_version": None, "explicit_status": None, "explicit_group": None, "explicit_date": None,
            "supersedes_refs": [], "superseded_by_refs": [],
            "sidecar_records": [], "metadata_conflict_values": {},
            "status_evidence": [], "version_label": None, "version_number": [], "version_date": None,
            "version_status": None, "version_confidence": None, "version_group": None,
            "duplicate_of": None, "content_similarity": {}, "chunk_count": 0, "paragraph_count": 0,
        }
        head = b""
        if perms.get("readable"):
            try:
                with open(p, "rb") as fh:
                    head = fh.read(4096)
            except PermissionError as exc:
                perms["readable"] = False
                perms["access_class"] = "permission_denied"
                perms["reason"] = str(exc)
                doc["readable"] = False
        if not perms.get("readable"):
            doc["status"] = perms.get("access_class") or "permission_denied"
            doc["extraction_reason"] = perms.get("reason") or "file is not readable"
            doc["role"], doc["roles"] = core.classify_role(name, doc["file_type"], "")
            doc["title"] = _doc_title_fallback(doc)
            doc["aliases"] = core.dedupe_preserve([name, stem, doc["title"]])
            _op(ops, "skip_unreadable_or_restricted", rel, "skipped", {"doc_id": doc_id, "status": doc["status"], "reason": doc["extraction_reason"]})
            recovery.append({
                "action": "skip_permission_restricted" if doc["status"] in ("permission_restricted", "permission_denied") else "skip_unreadable",
                "target": rel, "outcome": "skipped_not_bypassed",
                "reason": doc["extraction_reason"], "evidence": {"doc_id": doc_id, "mode_octal": perms.get("mode_octal"), "access_class": perms.get("access_class")},
            })
            docs.append(doc)
            continue
        sha = core.sha256_file(p) if size_bytes != 0 else core.sha256_bytes(b"")
        doc["sha256"] = sha
        kind = core.detect_kind(p, head, ext) if ext else doc["file_type"]
        doc["file_type"] = kind
        _op(ops, "hash_and_inventory", rel, "ok", {"doc_id": doc_id, "sha256": sha, "bytes": size_bytes, "mode_octal": perms.get("mode_octal")})
        if size_bytes == 0:
            doc["status"] = "empty"
            doc["extraction_reason"] = "file is empty (0 bytes)"
            doc["role"], doc["roles"] = core.classify_role(name, kind, "")
            doc["title"] = _doc_title_fallback(doc)
            doc["aliases"] = core.dedupe_preserve([name, stem, doc["title"]])
            recovery.append({"action": "skip_empty_file", "target": rel, "outcome": "skipped", "reason": doc["extraction_reason"], "evidence": {"doc_id": doc_id, "sha256": sha}})
            _op(ops, "extract_text", rel, "skipped", {"doc_id": doc_id, "reason": doc["extraction_reason"]})
            docs.append(doc)
            continue
        try:
            extracted = core.extract_document(p, kind, ext, tmpdir)
        except Exception as exc:
            extracted = {"status": "error", "reason": f"extractor exception: {exc}", "raw_text": "", "paragraphs": [], "metadata": {}, "records": [], "extractor": "exception", "warnings": [], "ocr_used": False}
        doc["status"] = extracted.get("status") or "error"
        doc["extraction_reason"] = extracted.get("reason")
        doc["extractor"] = extracted.get("extractor")
        doc["encoding"] = extracted.get("encoding")
        doc["encoding_recovered"] = bool(extracted.get("encoding_recovered"))
        doc["lossy"] = bool(extracted.get("lossy"))
        doc["ocr_used"] = bool(extracted.get("ocr_used"))
        doc["ocr_confidence"] = extracted.get("ocr_confidence")
        doc["extraction_warnings"] = extracted.get("warnings") or []
        doc["raw_text"] = extracted.get("raw_text") or ""
        doc["paragraphs"] = extracted.get("paragraphs") or []
        doc["records"] = extracted.get("records") or []
        doc["extracted_metadata"] = extracted.get("metadata") or {}
        preview = (doc["raw_text"] or "")[:6000]
        doc["role"], doc["roles"] = core.classify_role(name, kind, preview)
        if doc.get("status") == "ok" and doc.get("paragraphs") and doc["role"] == "other":
            doc["role"] = "document"
            if "document" not in doc["roles"]:
                doc["roles"].append("document")
        meta_res = core.infer_source_metadata(extracted, doc)
        doc["metadata"] = meta_res["metadata"]
        doc["metadata_provenance"] = meta_res["provenance"]
        _m = doc["metadata"]
        if _m.get("version_label"):
            doc["explicit_version"] = str(_m.get("version_label"))
        if _m.get("version_status"):
            doc["explicit_status"] = str(_m.get("version_status"))
        if _m.get("version_group"):
            doc["explicit_group"] = str(_m.get("version_group"))
        if _m.get("supersedes"):
            doc["supersedes_refs"] = core.dedupe_preserve(list(doc.get("supersedes_refs") or []) + core._as_list(_m.get("supersedes")))
        if _m.get("superseded_by"):
            doc["superseded_by_refs"] = core.dedupe_preserve(list(doc.get("superseded_by_refs") or []) + core._as_list(_m.get("superseded_by")))
        doc["title"] = doc["metadata"].get("title") or _doc_title_fallback(doc)
        doc["authors"] = doc["metadata"].get("authors") or []
        doc["year"] = doc["metadata"].get("year")
        doc["date"] = doc["metadata"].get("date")
        doc["doi"] = doc["metadata"].get("doi")
        doc["arxiv_id"] = doc["metadata"].get("arxiv_id")
        base_aliases = [name, stem, doc["title"]]
        nstem = core.norm_stem_name(name)
        if nstem:
            base_aliases.append(nstem)
        doc["aliases"] = core.dedupe_preserve(a for a in base_aliases if a)
        doc["paragraph_count"] = len(doc["paragraphs"])
        _op(ops, "extract_text", rel, "ok" if doc["status"] == "ok" else doc["status"], {
            "doc_id": doc_id, "extractor": doc["extractor"], "paragraphs": len(doc["paragraphs"]),
            "chars": len(doc["raw_text"]), "warnings": doc["extraction_warnings"],
        })
        if doc["encoding_recovered"]:
            recovery.append({
                "action": "encoding_fallback", "target": rel, "outcome": "recovered_with_warning" if not doc["lossy"] else "recovered_lossy",
                "reason": f"decoded using {doc['encoding']} after UTF-8 failed", "evidence": {"doc_id": doc_id, "encoding": doc["encoding"], "lossy": doc["lossy"]},
            })
        if doc["ocr_used"]:
            recovery.append({
                "action": "ocr_fallback", "target": rel, "outcome": "recovered_low_confidence",
                "reason": "no usable text layer; OCR applied", "evidence": {"doc_id": doc_id, "extractor": doc["extractor"], "ocr_confidence": doc["ocr_confidence"]},
            })
        if doc["status"] != "ok":
            recovery.append({
                "action": "extract_failed_or_skipped", "target": rel, "outcome": "skipped",
                "reason": doc["extraction_reason"] or doc["status"], "evidence": {"doc_id": doc_id, "status": doc["status"], "extractor": doc["extractor"]},
            })
        docs.append(doc)
    controls = [dict(c) for c in (discovery.get("control_files") or [])]
    dirs = core.build_directory_tree(root, docs, work, out)
    return docs, controls, ops, recovery


def audit_existing_index(docs: List[Dict[str, Any]], work: Path, recovery: List[Dict[str, Any]], ops: List[Dict[str, Any]]) -> Dict[str, Any]:
    audit: Dict[str, Any] = {"registers_checked": [], "issues": [], "backups": [], "sqlite_files": []}
    backup_root = work / "backups"
    backup_root.mkdir(parents=True, exist_ok=True)
    candidates = [d for d in docs if d.get("readable") and d.get("status") == "ok" and (
        d.get("role") == "index_or_register" or d.get("role") == "metadata_register"
        or re.search(r"(?i)(index|catalog|registry|manifest|metadata|inventory|清单|元数据)", d.get("name") or "")
        or d.get("file_type") in ("sqlite", "index_binary")
    )]
    content_docs = [d for d in docs if d.get("role") == "document" and d.get("readable")]
    for d in candidates:
        rel = d["rel_path"]
        target = backup_root / rel
        try:
            target.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(d["path"], target)
            bsha = core.sha256_file(target)
            audit["backups"].append({"source": rel, "backup": str(target), "sha256": bsha})
            recovery.append({"action": "backup_existing_register", "target": rel, "outcome": "backed_up", "reason": "preserve original input before rebuilding derived index", "evidence": {"backup": str(target), "sha256": bsha}})
        except Exception as exc:
            recovery.append({"action": "backup_existing_register", "target": rel, "outcome": "failed", "reason": str(exc)})
        if d.get("file_type") in ("sqlite", "index_binary"):
            tables = []
            try:
                con = sqlite3.connect(f"file:{d['path']}?mode=ro", uri=True)
                for (tname,) in con.execute("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name"):
                    try:
                        cnt = con.execute(f'SELECT count(*) FROM "{tname}"').fetchone()[0]
                    except Exception:
                        cnt = None
                    tables.append({"table": tname, "rows": cnt})
                con.close()
            except Exception as exc:
                tables.append({"table": "<unreadable>", "error": str(exc)})
            audit["sqlite_files"].append({"rel_path": rel, "sha256": d.get("sha256"), "tables": tables})
            audit["issues"].append({"kind": "existing_binary_index", "source": rel, "detail": "binary index audited for schema/counts and rebuilt from current source files"})
            recovery.append({"action": "rebuild_binary_index", "target": rel, "outcome": "rebuilt", "reason": "derived index cannot be trusted as ground truth; rebuilt from readable source documents", "evidence": {"tables": tables}})
            continue
        records = d.get("records") or []
        if not records:
            for p in (d.get("paragraphs") or [])[:500]:
                if "=" in p.get("text", "") or ":" in p.get("text", ""):
                    records.append({"_row": p.get("paragraph_index"), "line": p.get("text")})
        refs_found: set = set()
        missing_refs: List[str] = []
        hash_mismatches: List[Dict[str, Any]] = []
        duplicates_in_register: List[str] = []
        seen_refs: set = set()
        for rec in records[:2000]:
            if not isinstance(rec, dict):
                continue
            ref = None
            for k in ("path", "file_path", "rel_path", "filename", "file", "document", "doc", "name", "title"):
                v = core._record_get_ci(rec, [k])
                if v not in (None, ""):
                    ref = v; break
            if ref is None:
                continue
            ref_s = str(ref)
            if ref_s in seen_refs:
                duplicates_in_register.append(ref_s)
            seen_refs.add(ref_s)
            ms = core.match_doc_by_reference(ref, content_docs)
            if not ms:
                missing_refs.append(ref_s)
                continue
            matched = ms[0][1]
            refs_found.add(matched["doc_id"])
            rec_hash = core._record_get_ci(rec, ["sha256", "hash", "checksum"])
            if isinstance(rec_hash, str) and re.fullmatch(r"[0-9a-fA-F]{64}", rec_hash.strip()):
                if matched.get("sha256") and rec_hash.strip().lower() != matched["sha256"]:
                    hash_mismatches.append({"reference": ref_s, "doc_id": matched["doc_id"], "register_hash": rec_hash, "actual_sha256": matched["sha256"]})
        unindexed = [d["doc_id"] for d in content_docs if d["doc_id"] not in refs_found]
        item = {
            "source": rel, "sha256": d.get("sha256"), "records_seen": len(records),
            "matched_documents": sorted(refs_found), "missing_references": core.dedupe_preserve(missing_refs)[:50],
            "unindexed_documents": unindexed, "hash_mismatches": hash_mismatches[:50],
            "duplicate_register_entries": core.dedupe_preserve(duplicates_in_register)[:50],
        }
        audit["registers_checked"].append(item)
        if missing_refs:
            audit["issues"].append({"kind": "dangling_register_reference", "source": rel, "detail": missing_refs[:50]})
            recovery.append({"action": "resolve_register_reference", "target": rel, "outcome": "unresolved", "reason": f"{len(missing_refs)} register reference(s) did not match any actual file", "evidence": {"missing_references": missing_refs[:20]}})
        if hash_mismatches:
            audit["issues"].append({"kind": "hash_mismatch", "source": rel, "detail": hash_mismatches[:20]})
            recovery.append({"action": "flag_hash_mismatch", "target": rel, "outcome": "recorded", "reason": "register hash disagrees with actual file hash", "evidence": {"mismatches": hash_mismatches[:20]}})
        if duplicates_in_register:
            audit["issues"].append({"kind": "duplicate_register_entry", "source": rel, "detail": duplicates_in_register[:20]})
        if unindexed:
            audit["issues"].append({"kind": "unindexed_documents", "source": rel, "detail": unindexed})
    _op(ops, "audit_existing_index", f"{len(candidates)} register/index candidate(s)", "ok" if not audit["issues"] else "warnings", {"issues": len(audit["issues"]), "backups": len(audit["backups"])})
    return audit


def _normalise_answers_payload(payload: Any) -> Dict[str, Any]:
    if payload is None:
        return {"answers": [], "contract_fields": {}}
    if isinstance(payload, list):
        return {"answers": payload, "contract_fields": {}}
    if not isinstance(payload, dict):
        return {"answers": [], "contract_fields": {}}
    out = dict(payload)
    ans = payload.get("answers")
    if ans is None:
        ans = payload.get("questions")
    if ans is None:
        ans = payload.get("qa")
    if isinstance(ans, dict):
        ans_list = []
        for k, v in ans.items():
            if isinstance(v, dict):
                item = dict(v); item.setdefault("id", k); ans_list.append(item)
            else:
                ans_list.append({"id": k, "question": k, "answer": v})
        ans = ans_list
    if not isinstance(ans, list):
        ans = []
    out["answers"] = ans
    cf = payload.get("contract_fields") or payload.get("contract_answers") or payload.get("output_contract_fields") or {}
    out["contract_fields"] = cf if isinstance(cf, dict) else {}
    return out


def _answer_id(a: Dict[str, Any]) -> str:
    return str(a.get("id") or a.get("question_id") or a.get("qid") or "")


def merge_answers(auto_answers: List[Dict[str, Any]], agent_payload: Optional[Dict[str, Any]]) -> List[Dict[str, Any]]:
    agent = _normalise_answers_payload(agent_payload)
    agent_answers = agent.get("answers") or []
    by_id: Dict[str, Dict[str, Any]] = {}
    agent_by_text: Dict[str, Dict[str, Any]] = {}
    for a in agent_answers:
        if not isinstance(a, dict):
            continue
        aid = _answer_id(a)
        if aid:
            by_id[aid] = a
        qtext = core.norm_text(str(a.get("question") or a.get("query") or ""))
        if qtext:
            agent_by_text[qtext] = a
    merged: List[Dict[str, Any]] = []
    used_agent_ids = set()
    for auto in auto_answers:
        aid = _answer_id(auto)
        agent_a = by_id.get(aid) or agent_by_text.get(core.norm_text(str(auto.get("question") or "")))
        if agent_a is not None:
            combined = copy.deepcopy(auto)
            combined.update({k: v for k, v in agent_a.items() if v is not None})
            if ("answer" in agent_a and "claims" not in agent_a and "citations" not in agent_a):
                combined["claims"] = []
                combined["citations"] = []
            elif "citations" in agent_a and "claims" not in agent_a and agent_a.get("citations"):
                combined["claims"] = [{
                    "claim_id": "CL1",
                    "text": str(agent_a.get("answer") or combined.get("answer") or ""),
                    "citations": agent_a.get("citations"),
                    "support_level": "direct",
                }]
            merged.append(combined)
            used_agent_ids.add(id(agent_a))
        else:
            merged.append(copy.deepcopy(auto))
    for a in agent_answers:
        if isinstance(a, dict) and id(a) not in used_agent_ids:
            merged.append(copy.deepcopy(a))
    for i, a in enumerate(merged, 1):
        if not _answer_id(a):
            a["id"] = f"Q{i:03d}"
        a["question_id"] = _answer_id(a)
    return merged


def _chunk_lookup(chunks: List[Dict[str, Any]]) -> Tuple[Dict[str, Dict[str, Any]], Dict[str, List[Dict[str, Any]]]]:
    by_id = {}
    by_doc: Dict[str, List[Dict[str, Any]]] = {}
    for c in chunks:
        by_id[c["chunk_id"]] = c
        by_doc.setdefault(c["doc_id"], []).append(c)
    return by_id, by_doc


def verify_and_enrich_answers(
    answers: List[Dict[str, Any]],
    docs: List[Dict[str, Any]],
    chunks: List[Dict[str, Any]],
) -> Tuple[List[Dict[str, Any]], List[Dict[str, Any]], Dict[str, Any]]:
    docs_by_id = {d["doc_id"]: d for d in docs}
    chunk_by_id, chunks_by_doc = _chunk_lookup(chunks)
    evidence_index: List[Dict[str, Any]] = []
    evidence_map: Dict[Tuple[str, str, str], str] = {}
    invalid: List[Dict[str, Any]] = []
    claims_without_citations = 0
    total_citations = 0
    valid_citations = 0

    def add_evidence(cit: Dict[str, Any], answer_id: str) -> str:
        key = (str(cit.get("doc_id") or ""), str(cit.get("locator") or ""), core.norm_ws(str(cit.get("quote") or "")))
        if key in evidence_map:
            return evidence_map[key]
        eid = f"E{len(evidence_index) + 1:04d}"
        evidence_map[key] = eid
        rec = dict(cit)
        rec["evidence_id"] = eid
        rec["answer_id"] = answer_id
        evidence_index.append(rec)
        return eid

    for a in answers:
        aid = _answer_id(a) or "Q?"
        if not a.get("claims") and isinstance(a.get("citations"), list) and a["citations"]:
            a["claims"] = [{
                "claim_id": "CL1",
                "text": str(a.get("answer") or ""),
                "citations": a["citations"],
                "support_level": "direct",
            }]
        claims = a.get("claims") or []
        if not isinstance(claims, list):
            claims = []
        all_answer_cits: List[Dict[str, Any]] = []
        for ci, cl in enumerate(claims, 1):
            if not isinstance(cl, dict):
                continue
            cl.setdefault("claim_id", f"CL{ci}")
            cits = cl.get("citations") or []
            if not isinstance(cits, list):
                cits = []
            if not cits:
                claims_without_citations += 1
                cl["citation_status"] = "missing"
                continue
            verified_cits: List[Dict[str, Any]] = []
            for cit in cits:
                if not isinstance(cit, dict):
                    invalid.append({"answer_id": aid, "claim_id": cl.get("claim_id"), "reason": "citation is not an object"})
                    continue
                total_citations += 1
                c = dict(cit)
                c["doc_id"] = c.get("doc_id") or c.get("document_id") or c.get("doc")
                c["path"] = c.get("path") or c.get("rel_path") or c.get("file")
                c["quote"] = c.get("quote") or c.get("sentence") or c.get("evidence_quote") or ""
                c["locator"] = c.get("locator") or c.get("location") or ""
                doc = docs_by_id.get(str(c.get("doc_id"))) if c.get("doc_id") else None
                if doc is None and c.get("path"):
                    ms = core.match_doc_by_reference(c["path"], docs)
                    if ms:
                        doc = ms[0][1]
                        c["doc_id"] = doc["doc_id"]
                c["path"] = doc.get("rel_path")
                c["rel_path"] = doc.get("rel_path")
                if doc.get("sha256") and c.get("sha256") and c["sha256"] != doc["sha256"]:
                    c["verified"] = False
                    c["verification_error"] = "provided sha256 does not match inventory hash"
                    invalid.append({"answer_id": aid, "claim_id": cl.get("claim_id"), "reason": c["verification_error"], "citation": c})
                    verified_cits.append(c)
                    continue
                c["sha256"] = doc.get("sha256")
                supplied_version = {}
                for fld, doc_fld in (("version", "version_label"), ("version_status", "version_status")):
                    supplied = c.get(fld)
                    authoritative = doc.get(doc_fld)
                    if supplied not in (None, "") and authoritative not in (None, "") and str(supplied) != str(authoritative):
                        supplied_version[fld] = supplied
                    if authoritative is not None:
                        c[fld] = authoritative
                if supplied_version:
                    c["supplied_version_values"] = supplied_version
                qnorm = core.norm_ws(c.get("quote"))
                if not qnorm:
                    c["verified"] = False
                    c["verification_error"] = "empty quote"
                    invalid.append({"answer_id": aid, "claim_id": cl.get("claim_id"), "reason": c["verification_error"], "citation": c})
                    verified_cits.append(c)
                    continue
                match_chunk = None
                restricted_doc = doc.get("status") in ("permission_restricted", "permission_denied") or not doc.get("readable")
                if restricted_doc:
                    # Only machine-derived access/metadata records may be cited for a restricted document;
                    # source content is never read or verified.
                    for cand in chunks_by_doc.get(doc["doc_id"], []):
                        if str(cand.get("kind") or "").startswith("derived_") and qnorm in core.norm_ws(cand.get("text") or ""):
                            match_chunk = cand
                            c["metadata_only"] = True
                            c["support_kind"] = "derived_from_inventory"
                            break
                    if match_chunk is None:
                        c["verified"] = False
                        c["verification_error"] = "citation points to restricted/unreadable document; only derived metadata records (not source content) may be cited"
                        invalid.append({"answer_id": aid, "claim_id": cl.get("claim_id"), "reason": c["verification_error"], "citation": c})
                        verified_cits.append(c)
                        continue
                else:
                    if c.get("chunk_id") and c["chunk_id"] in chunk_by_id:
                        cand = chunk_by_id[c["chunk_id"]]
                        if cand["doc_id"] == doc["doc_id"] and qnorm in core.norm_ws(cand.get("text") or ""):
                            match_chunk = cand
                    if match_chunk is None:
                        candidates = [cand for cand in chunks_by_doc.get(doc["doc_id"], []) if qnorm in core.norm_ws(cand.get("text") or "")]
                        if candidates:
                            def _coord_rank(cand):
                                rank = 0
                                for supplied_key, cand_key in (("page", "page"), ("paragraph", "paragraph_no"), ("section", "section")):
                                    sv = c.get(supplied_key)
                                    cv = cand.get(cand_key)
                                    if sv is not None and cv is not None and str(sv) == str(cv):
                                        rank += 1
                                if c.get("locator") and c.get("locator") == cand.get("locator"):
                                    rank += 2
                                return rank
                            candidates.sort(key=_coord_rank, reverse=True)
                            match_chunk = candidates[0]
                if match_chunk is None:
                    c["verified"] = False
                    c["verification_error"] = "quote not found verbatim in any extracted paragraph of the cited document"
                    invalid.append({"answer_id": aid, "claim_id": cl.get("claim_id"), "reason": c["verification_error"], "citation": c})
                    verified_cits.append(c)
                    continue
                if str(match_chunk.get("kind") or "").startswith("derived_"):
                    c["metadata_only"] = True
                    c["support_kind"] = "derived_from_inventory"
                # Coordinates come from the matched chunk, never from an unverified agent-supplied locator.
                supplied_coords = {}
                coord_map = (("locator", "locator"), ("section", "section"), ("page", "page"), ("paragraph", "paragraph_no"), ("line_start", "line_start"), ("line_end", "line_end"), ("char_start", "char_start"), ("char_end", "char_end"))
                for fld, mfld in coord_map:
                    supplied = c.get(fld)
                    actual = match_chunk.get(mfld)
                    if supplied not in (None, "") and actual not in (None, "") and str(supplied) != str(actual):
                        supplied_coords[fld] = supplied
                if supplied_coords:
                    c["supplied_coordinates"] = supplied_coords
                c["locator"] = match_chunk.get("locator") or c.get("locator")
                c["section"] = match_chunk.get("section")
                c["page"] = match_chunk.get("page")
                c["paragraph"] = match_chunk.get("paragraph_no")
                c["line_start"] = match_chunk.get("line_start")
                c["line_end"] = match_chunk.get("line_end")
                c["char_start"] = match_chunk.get("char_start")
                c["char_end"] = match_chunk.get("char_end")
                c["chunk_id"] = match_chunk.get("chunk_id")
                c["quote"] = qnorm
                c["quote_sha256"] = core.sha256_bytes(qnorm.encode("utf-8"))
                if c.get("quote_sha256_original") and c["quote_sha256_original"] != c["quote_sha256"]:
                    c["verified"] = False
                    c["verification_error"] = "provided quote_sha256 does not match quote"
                    invalid.append({"answer_id": aid, "claim_id": cl.get("claim_id"), "reason": c["verification_error"], "citation": c})
                else:
                    c["verified"] = True
                    valid_citations += 1
                c["evidence_id"] = add_evidence(c, aid)
                verified_cits.append(c)
                all_answer_cits.append(c)
            cl["citations"] = verified_cits
            if verified_cits and all(x.get("verified") for x in verified_cits):
                cl["citation_status"] = "verified"
            else:
                cl["citation_status"] = "unverified"
        a["claims"] = claims
        a["citations"] = all_answer_cits
        st = str(a.get("status") or "").lower()
        if st in ("answered", "answered_with_caveat", "answered_with_version_caveat", "conflicting_evidence"):
            if not claims or any(not (cl.get("citations") or []) for cl in claims if isinstance(cl, dict)):
                a["verification_warning"] = "answer status requires citations for every key claim"
        elif st in ("not_found", "insufficient_evidence", "permission_denied", "unreadable"):
            if not (a.get("missing_evidence") or a.get("uncertainty") or a.get("reason")):
                a["missing_evidence"] = ["explicit gap statement was not supplied; see retrieval trace"]
    stats = {
        "total": total_citations,
        "valid": valid_citations,
        "invalid": len(invalid),
        "claims_without_citations": claims_without_citations,
        "answers": len(answers),
        "evidence_records": len(evidence_index),
        "invalid_detail": invalid[:100],
    }
    return answers, evidence_index, stats


def _compact_doc(d):
    keep = [
        "doc_id", "path", "rel_path", "name", "stem", "extension", "mime", "file_type", "role", "roles",
        "is_declared_material", "size_bytes", "sha256", "modified_time", "permissions", "status", "readable",
        "extractor", "encoding", "encoding_recovered", "lossy", "ocr_used", "ocr_confidence",
        "extraction_warnings", "extraction_reason", "title", "authors", "year", "date", "doi", "arxiv_id",
        "aliases", "explicit_version", "explicit_status", "version_label", "version_number", "version_date",
        "stage", "stage_rank", "version_status", "version_confidence", "version_group", "status_evidence",
        "duplicate_of", "content_similarity", "paragraph_count", "chunk_count", "metadata",
        "metadata_provenance", "metadata_conflicts", "metadata_conflict_values", "sidecar_records",
    ]
    out = {k: d.get(k) for k in core.dedupe_preserve(keep) if k in d}
    if isinstance(out.get("sidecar_records"), list) and len(out["sidecar_records"]) > 20:
        out["sidecar_records"] = out["sidecar_records"][:20]
    return out


def _metadata_summary_doc(d):
    m = d.get("metadata") or {}
    return {
        "doc_id": d["doc_id"], "rel_path": d.get("rel_path"),
        "title": d.get("title") or m.get("title"),
        "authors": d.get("authors") or m.get("authors") or [],
        "year": d.get("year") or m.get("year"),
        "date": m.get("date") or d.get("date"),
        "doi": d.get("doi") or m.get("doi"),
        "arxiv_id": d.get("arxiv_id") or m.get("arxiv_id"),
        "version_label": d.get("version_label") or m.get("version_label"),
        "version_status": d.get("version_status") or m.get("version_status"),
        "language": m.get("language"), "tags": m.get("tags") or [],
        "source": m.get("source"), "document_type": m.get("document_type"),
        "permissions_policy": m.get("permissions_policy"),
        "aliases": d.get("aliases") or [], "sha256": d.get("sha256"),
        "provenance": d.get("metadata_provenance") or [],
        "conflicts": d.get("metadata_conflicts") or [],
    }


def _permission_summary(docs):
    files, restricted, inaccessible = [], [], []
    for d in docs:
        p = d.get("permissions") or {}
        item = {
            "doc_id": d["doc_id"], "rel_path": d.get("rel_path"),
            "access_class": p.get("access_class"), "mode_octal": p.get("mode_octal"),
            "readable": bool(p.get("readable")), "symlink": bool(p.get("symlink")),
            "symlink_target": p.get("symlink_target"), "inside_root": p.get("inside_root", True),
            "reason": p.get("reason"),
        }
        files.append(item)
        if p.get("access_class") in ("permission_restricted", "permission_denied"):
            restricted.append(item)
        elif not p.get("readable"):
            inaccessible.append(item)
    return {
        "summary": {"total": len(files), "readable": sum(1 for x in files if x["readable"]),
                    "restricted": len(restricted), "inaccessible": len(inaccessible)},
        "files": files, "restricted": restricted, "inaccessible": inaccessible,
    }


def _write_metadata_csv(path, metadata_list):
    cols = ["doc_id", "rel_path", "title", "authors", "year", "date", "version_label", "version_status", "language", "doi", "arxiv_id", "document_type", "source", "sha256", "aliases"]
    path.parent.mkdir(parents=True, exist_ok=True)
    with open(path, "w", encoding="utf-8-sig", newline="") as fh:
        w = csv.DictWriter(fh, fieldnames=cols, extrasaction="ignore")
        w.writeheader()
        for m in metadata_list:
            row = dict(m)
            if isinstance(row.get("authors"), list):
                row["authors"] = "; ".join(map(str, row["authors"]))
            if isinstance(row.get("aliases"), list):
                row["aliases"] = " | ".join(map(str, row["aliases"]))
            if isinstance(row.get("tags"), list):
                row["tags"] = "; ".join(map(str, row["tags"]))
            w.writerow(row)


def render_report(result):
    lines = []
    lines.append(f"# Research Library QA Report - {result.get('case_id')}")
    lines.append("")
    lines.append(f"- **Status**: `{result.get('status')}` - {result.get('status_reason')}")
    lines.append(f"- **Library digest**: `{result.get('library_digest')}`")
    inv = result.get("inventory") or {}
    perms_sum = (result.get("permissions") or {}).get("summary", {})
    lines.append(f"- **Documents**: {len(inv.get('documents') or [])} | readable: {perms_sum.get('readable')} | restricted: {perms_sum.get('restricted')}")
    lines.append("")
    lines.append("## 1. Inventory")
    lines.append("")
    lines.append("| doc_id | path | type | status | version | version_status | SHA-256 (12) | bytes |")
    lines.append("|---|---|---|---|---|---|---|---|")
    for d in inv.get("documents") or []:
        lines.append(f"| {d.get('doc_id')} | `{d.get('rel_path')}` | {d.get('file_type')} | {d.get('status')} | {d.get('version_label') or '-'} | {d.get('version_status') or '-'} | `{(d.get('sha256') or '-')[:12]}` | {d.get('size_bytes')} |")
    lines.append("")
    dirs = result.get("directories") or []
    if dirs:
        lines.append(f"Directories: {len(dirs)} (empty: {sum(1 for x in dirs if x.get('empty'))})")
        lines.append("")
    lines.append("## 2. Duplicates and aliases")
    lines.append("")
    dups = result.get("duplicates") or []
    if dups:
        for g in dups:
            members = ", ".join(f"{m.get('doc_id')} {m.get('rel_path')}" for m in g.get("members", []))
            lines.append(f"- `{g.get('group_id')}` ({g.get('kind')}): {members} - {g.get('reason')}")
    else:
        lines.append("- No byte-identical or near-duplicate groups detected.")
    lines.append("")
    lines.append("## 3. Version relationships")
    lines.append("")
    versions = result.get("versions") or {}
    groups = versions.get("groups") or []
    if groups:
        for g in groups:
            if g.get("single_member"):
                continue
            members = ", ".join(f"{m['doc_id']} {m.get('version_label')} [{m.get('version_status')}]" for m in g.get("members", []))
            lines.append(f"- `{g['group_id']}` current={g.get('current_doc_id')}: {members}")
    else:
        lines.append("- No multi-version groups detected.")
    for e in versions.get("edges") or []:
        kind = "explicit" if e.get("explicit") else "inferred"
        lines.append(f"  - {e.get('from')} supersedes {e.get('to')} ({kind})")
    lines.append("")
    lines.append("## 4. Permissions, failures and recovery")
    lines.append("")
    perms = result.get("permissions") or {}
    if perms.get("restricted"):
        for x in perms["restricted"]:
            lines.append(f"- RESTRICTED `{x['rel_path']}` ({x.get('access_class')}): {x.get('reason')}")
    else:
        lines.append("- No permission-restricted files detected.")
    for f in result.get("failures") or []:
        lines.append(f"- FAILURE/SKIP `{f.get('rel_path')}`: {f.get('status')} - {f.get('reason')}")
    lines.append("")
    lines.append("## 5. Questions and evidence")
    lines.append("")
    answers = result.get("answers") or []
    if not answers:
        lines.append("- No questions were declared in case.json/task.md.")
    for a in answers:
        lines.append(f"### {a.get('id')} - {a.get('status')} ({a.get('confidence')})")
        lines.append(f"**Q**: {a.get('question')}")
        lines.append("")
        ans_text = a.get("answer")
        lines.append(f"**A**: {ans_text if ans_text else '_No supported answer found._'}")
        if a.get("reason") and a.get("status") != "answered":
            lines.append(f"**Reason**: {a.get('reason')}")
        for cl in a.get("claims") or []:
            for c in cl.get("citations") or []:
                quote = c.get("quote") or ""
                lines.append(f"- [{c.get('citation_id') or c.get('evidence_id')}] `{c.get('rel_path')}` | {c.get('locator')} | sha256 `{(c.get('sha256') or '')[:12]}` - \"{quote}\"")
        if a.get("missing_evidence"):
            lines.append(f"- Missing evidence: {'; '.join(map(str, a.get('missing_evidence')))}")
        lines.append("")
    lines.append("## 6. Uncertainty and conflicts")
    lines.append("")
    unc = result.get("uncertainty") or []
    if unc:
        for u in unc[:100]:
            lines.append(f"- {u.get('kind') or u.get('type') or 'uncertainty'}: {u.get('reason') or u.get('what') or u}")
    else:
        lines.append("- None recorded.")
    lines.append("")
    lines.append("## 7. Reproducibility")
    lines.append("")
    lines.append(f"- Input root: `{result.get('sources', {}).get('root')}`")
    lines.append(f"- case.json SHA-256: `{result.get('sources', {}).get('case_sha256')}`")
    lines.append(f"- Search index: `{result.get('artifacts', {}).get('search_index')}`")
    lines.append(f"- Operations log: `{result.get('artifacts', {}).get('operations_log')}`")
    lines.append(f"- Recovery log: `{result.get('artifacts', {}).get('recovery_log')}`")
    lines.append("- Result SHA-256 is recorded in `run_manifest.json` after self-check.")
    lines.append("")
    return "\n".join(lines)


def assemble_result(analysis, docs, chunks, answers, searches, evidence_index, citation_stats, extra, out, status_override=None, reason_override=None):
    versions = analysis.get("versions") or {}
    metadata_list = [_metadata_summary_doc(d) for d in docs]
    inv_docs = [_compact_doc(d) for d in docs]
    dirs = analysis.get("directory_tree") or []
    perms = _permission_summary(docs)
    dups = analysis.get("duplicates") or []
    aliases = analysis.get("alias_groups") or []
    md_conflicts = analysis.get("metadata_conflicts") or []
    recovery = analysis.get("recovery") or []
    recovery_actions = list(recovery.get("actions") or []) if isinstance(recovery, dict) else list(recovery)
    if extra.get("recovery_actions"):
        recovery_actions.extend(extra["recovery_actions"] if isinstance(extra["recovery_actions"], list) else [extra["recovery_actions"]])
    ops = list(analysis.get("operations") or [])
    if extra.get("operations"):
        ops.extend(extra["operations"] if isinstance(extra["operations"], list) else [extra["operations"]])

    uncertainty = []
    for u in versions.get("uncertainties") or []:
        uncertainty.append(u if isinstance(u, dict) else {"what": u})
    for c in md_conflicts:
        uncertainty.append({"kind": c.get("kind"), "doc_id": c.get("doc_id"), "reason": c.get("resolution") or c.get("message"), "detail": c})
    for d in docs:
        if d.get("status") not in ("ok",):
            uncertainty.append({"kind": "document_" + str(d.get("status")), "doc_id": d["doc_id"], "rel_path": d.get("rel_path"), "reason": d.get("extraction_reason") or d.get("status")})
        if d.get("version_confidence") in ("inferred_most_recent", "inferred_from_group_current", "inferred_single_document") and d.get("role") == "document":
            uncertainty.append({"kind": "inferred_version_status", "doc_id": d["doc_id"], "version_status": d.get("version_status"), "confidence": d.get("version_confidence"), "reason": "version lifecycle inferred; see status_evidence"})
    for a in answers:
        if a.get("uncertainty"):
            uncertainty.append({"kind": "answer_uncertainty", "question_id": a.get("id"), "reason": a.get("uncertainty")})
    if extra.get("uncertainty"):
        uncertainty.extend(extra["uncertainty"] if isinstance(extra["uncertainty"], list) else [extra["uncertainty"]])

    conflicts = []
    for a in answers:
        for c in a.get("conflicts") or []:
            c2 = dict(c); c2["question_id"] = a.get("id"); conflicts.append(c2)
    for c in md_conflicts:
        conflicts.append(c)
    for g in versions.get("groups") or []:
        if len(g.get("current_doc_ids") or []) > 1:
            conflicts.append({"type": "multiple_current_versions", "group_id": g.get("group_id"), "doc_ids": g.get("current_doc_ids")})
    if extra.get("conflicts"):
        conflicts.extend(extra["conflicts"] if isinstance(extra["conflicts"], list) else [extra["conflicts"]])

    failures, skipped = [], []
    for d in docs:
        if d.get("status") == "ok":
            continue
        item = {"doc_id": d["doc_id"], "rel_path": d.get("rel_path"), "status": d.get("status"), "reason": d.get("extraction_reason") or d.get("status")}
        if d.get("status") in ("permission_restricted", "permission_denied", "blocked_symlink_escape", "broken_symlink", "empty"):
            skipped.append(item)
        else:
            failures.append(item)
    if extra.get("failures"):
        failures.extend(extra["failures"] if isinstance(extra["failures"], list) else [extra["failures"]])
    if extra.get("skipped"):
        skipped.extend(extra["skipped"] if isinstance(extra["skipped"], list) else [extra["skipped"]])

    src = analysis.get("sources") or {}
    sources = {
        "root": src.get("root"), "case_file": src.get("case_file"), "case_sha256": src.get("case_sha256"),
        "task_file": src.get("task_file"), "task_sha256": src.get("task_sha256"),
        "control_files": analysis.get("control_files") or [],
        "declared_materials": analysis.get("declared_materials") or [],
        "missing_declared_materials": analysis.get("missing_declared_materials") or [],
        "document_sources": [{
            "doc_id": d["doc_id"], "rel_path": d.get("rel_path"), "sha256": d.get("sha256"),
            "size_bytes": d.get("size_bytes"), "modified_time": d.get("modified_time"),
            "extractor": d.get("extractor"), "encoding": d.get("encoding"), "ocr_used": d.get("ocr_used"),
            "permissions": (d.get("permissions") or {}).get("access_class"),
        } for d in docs],
        "evidence_count": len(evidence_index),
    }
    searches_out = []
    for s in searches:
        s2 = dict(s)
        if isinstance(s2.get("hits"), list):
            s2["hits"] = s2["hits"][:10]
        searches_out.append(s2)
    answers_by_id = {str(a.get("id")): a for a in answers if a.get("id")}
    hashes = [{"doc_id": d["doc_id"], "rel_path": d.get("rel_path"), "sha256": d.get("sha256"), "size_bytes": d.get("size_bytes"), "readable": d.get("readable")} for d in docs]
    library_digest = analysis.get("library_digest") or core.compute_library_digest(docs)
    out_paths = {
        "result": str(out / "result.json"), "inventory": str(out / "inventory.json"),
        "metadata": str(out / "metadata.json"), "metadata_csv": str(out / "metadata.csv"),
        "duplicates": str(out / "duplicates.json"), "version_graph": str(out / "version_graph.json"),
        "permissions": str(out / "permissions.json"), "evidence_index": str(out / "evidence_index.json"),
        "search_index": str(out / "search_index.sqlite"), "index_manifest": str(out / "index_manifest.json"),
        "operations_log": str(out / "operations_log.jsonl"), "recovery_log": str(out / "recovery_log.json"),
        "searches": str(out / "searches.json"), "organization_plan": str(out / "organization_plan.json"),
        "report": str(out / "REPORT.md"), "self_check": str(out / "self_check.json"),
        "run_manifest": str(out / "run_manifest.json"),
    }
    org_plan = []
    for d in docs:
        if d.get("role") in ("metadata_register", "index_or_register"):
            category = "registers"
        elif d.get("role") == "administrative_note":
            category = "administration"
        elif d.get("version_status") == "superseded":
            category = f"versions/{d.get('version_group') or 'ungrouped'}"
        elif d.get("duplicate_of"):
            category = "duplicates"
        else:
            category = "current"
        org_plan.append({
            "doc_id": d["doc_id"], "source": d.get("rel_path"),
            "proposed_path": f"{category}/{d.get('name')}",
            "version_group": d.get("version_group"), "version_label": d.get("version_label"),
            "version_status": d.get("version_status"), "duplicate_of": d.get("duplicate_of"),
            "readable": d.get("readable"), "copy_allowed": bool(d.get("readable") and d.get("status") == "ok"),
            "reason": None if d.get("readable") else (d.get("extraction_reason") or d.get("status")),
        })

    if status_override and status_override in ("success", "success_with_warnings", "partial", "failed", "unable", "cannot_determine", "refused"):
        status = status_override
    else:
        if not docs:
            status = "failed"
        elif citation_stats.get("invalid", 0) > 0 or citation_stats.get("claims_without_citations", 0) > 0:
            status = "partial"
        elif any(d.get("status") not in ("ok",) for d in docs) or uncertainty or conflicts or skipped or failures:
            status = "success_with_warnings"
        else:
            status = "success"
    if status == "success" and (uncertainty or conflicts or skipped or failures or citation_stats.get("invalid", 0) > 0):
        status = "success_with_warnings"
    if citation_stats.get("invalid", 0) > 0 or citation_stats.get("claims_without_citations", 0) > 0:
        if status in ("success", "success_with_warnings"):
            status = "partial"
    reason = reason_override or ""
    if not reason:
        if not docs:
            reason = "No readable research materials were discovered under the declared input root."
        elif status == "partial":
            reason = f"Some evidence could not be verified: {citation_stats.get('invalid',0)} invalid citation(s), {citation_stats.get('claims_without_citations',0)} claim(s) without citations."
        elif status == "success_with_warnings":
            reason = f"Completed with documented warnings: {len(skipped)} skipped/restricted, {len(failures)} failed, {len(uncertainty)} uncertainty item(s), {len(conflicts)} conflict(s)."
        else:
            reason = "All declared questions answered from verified citations; inventory, metadata, versions, permissions and operations recorded."

    for _i, _o in enumerate(ops, 1):
        _o["seq"] = _i
    result = {
        "case_id": analysis.get("case_id"),
        "schema_version": core.SCHEMA_VERSION,
        "status": status,
        "status_reason": reason,
        "summary": {
            "documents": len(docs),
            "readable_documents": sum(1 for d in docs if d.get("status") == "ok"),
            "restricted_or_unreadable": sum(1 for d in docs if d.get("status") != "ok"),
            "duplicate_groups": len(dups), "alias_groups": len(aliases),
            "version_groups": len([g for g in (versions.get("groups") or []) if not g.get("single_member")]),
            "version_edges": len(versions.get("edges") or []),
            "questions": len(answers),
            "answered": sum(1 for a in answers if str(a.get("status", "")).startswith("answered")),
            "not_found_or_insufficient": sum(1 for a in answers if a.get("status") in ("not_found", "insufficient_evidence", "permission_denied", "unreadable")),
            "citations_valid": citation_stats.get("valid", 0), "citations_invalid": citation_stats.get("invalid", 0),
            "uncertainty_items": len(uncertainty), "conflicts": len(conflicts), "library_digest": library_digest,
        },
        "inventory": {
            "root": src.get("root"), "total_files": len(docs),
            "readable_files": sum(1 for d in docs if d.get("readable")),
            "documents": inv_docs, "directories": dirs,
            "control_files": analysis.get("control_files") or [],
            "declared_materials": analysis.get("declared_materials") or [],
            "missing_declared_materials": analysis.get("missing_declared_materials") or [],
            "library_digest": library_digest,
        },
        "files": [{
            "doc_id": d["doc_id"], "path": d.get("rel_path"), "rel_path": d.get("rel_path"),
            "name": d.get("name"), "file_type": d.get("file_type"), "role": d.get("role"),
            "status": d.get("status"), "readable": d.get("readable"), "size_bytes": d.get("size_bytes"),
            "sha256": d.get("sha256"), "permissions": d.get("permissions"),
            "version_label": d.get("version_label"), "version_status": d.get("version_status"),
            "aliases": d.get("aliases"), "title": d.get("title"),
        } for d in docs],
        "directories": dirs,
        "metadata": metadata_list,
        "metadata_conflicts": md_conflicts,
        "duplicates": dups,
        "aliases": aliases,
        "versions": versions,
        "version_graph": {"groups": versions.get("groups") or [], "edges": versions.get("edges") or []},
        "permissions": perms,
        "questions": answers,
        "answers": answers,
        "answers_by_id": answers_by_id,
        "searches": searches_out,
        "uncertainty": uncertainty,
        "conflicts": conflicts,
        "skipped": skipped,
        "failures": failures,
        "recovery": {
            "summary": {
                "actions": len(recovery_actions),
                "recovered": sum(1 for r in recovery_actions if str(r.get("outcome", "")).startswith("recovered")),
                "skipped_not_bypassed": sum(1 for r in recovery_actions if "not_bypassed" in str(r.get("outcome", ""))),
                "rebuilt": sum(1 for r in recovery_actions if r.get("outcome") == "rebuilt"),
            },
            "actions": recovery_actions,
            "existing_index_audit": analysis.get("index_audit") or {},
        },
        "operations": ops,
        "sources": sources,
        "evidence_index": evidence_index,
        "hashes": hashes,
        "index": analysis.get("index_stats") or {},
        "organization_plan": org_plan,
        "artifacts": out_paths,
        "checks": {
            "citations": citation_stats, "contract": {}, "documents": len(docs), "chunks": len(chunks),
            "questions": {
                "total": len(answers),
                "answered": sum(1 for a in answers if str(a.get("status", "")).startswith("answered")),
                "non_answer_with_gap": sum(1 for a in answers if a.get("status") in ("not_found", "insufficient_evidence", "permission_denied", "unreadable")),
            },
        },
        "library_digest": library_digest,
        "generated_at": core.utc_now(),
    }
    return result


def _write_artifacts(result, docs, analysis, out, chunks):
    out.mkdir(parents=True, exist_ok=True)
    core.json_dump(out / "inventory.json", result["inventory"])
    core.json_dump(out / "metadata.json", result["metadata"])
    _write_metadata_csv(out / "metadata.csv", result["metadata"])
    core.json_dump(out / "duplicates.json", result["duplicates"])
    core.json_dump(out / "version_graph.json", result["version_graph"])
    core.json_dump(out / "permissions.json", result["permissions"])
    core.json_dump(out / "evidence_index.json", result["evidence_index"])
    core.json_dump(out / "searches.json", result["searches"])
    core.json_dump(out / "organization_plan.json", result["organization_plan"])
    core.json_dump(out / "recovery_log.json", result["recovery"])
    core.jsonl_write(out / "operations_log.jsonl", result["operations"])
    core.json_dump(out / "index_manifest.json", result.get("index") or {})
    (out / "REPORT.md").write_text(render_report(result), encoding="utf-8", newline="\n")


def _build_sidecar_records(docs):
    records = []
    file_keys = {"path", "file", "file_path", "filename", "rel_path", "document", "doc", "doc_id", "name", "alias", "aliases", "title"}
    for d in docs:
        recs = d.get("records") or []
        if not recs:
            continue
        if d.get("role") not in ("metadata_register", "index_or_register"):
            # only treat tabular content as a metadata register when rows look like file records
            sample_keys = set()
            for r in recs[:5]:
                if isinstance(r, dict):
                    sample_keys.update(str(k).lower() for k in r.keys())
            if len(sample_keys & file_keys) < 1:
                continue
        for ri, rec in enumerate(recs[:1000]):
            if not isinstance(rec, dict):
                continue
            row = rec.get("_row", ri + 1)
            sheet = rec.get("_sheet")
            src = f"{d.get('rel_path')}#" + (f"{sheet}!" if sheet else "") + f"row{row}"
            records.append({"record": rec, "source": src, "source_type": "sidecar_file"})
    records.extend(core.collect_case_metadata_records({}))
    return records


def render_brief(analysis, result):
    lines = []
    lines.append(f"# Research-library brief - {analysis.get('case_id')}")
    lines.append("")
    s = analysis.get("summary") or {}
    lines.append(f"- Input root: `{analysis.get('root')}`")
    lines.append(f"- Documents: {len(analysis.get('docs_meta') or [])} | readable: {s.get('readable')} | duplicates: {s.get('duplicates')} | version groups: {s.get('version_groups')} | chunks: {s.get('chunks')}")
    lines.append(f"- Library digest: `{analysis.get('library_digest')}`")
    cc = (result.get("contract_coverage") or {})
    if cc.get("contract_present"):
        lines.append(f"- Output contract fields ({cc.get('fields_total')}): " + ", ".join(f"`{k}`" for k in cc.get("contract_keys") or []))
        if cc.get("missing"):
            lines.append(f"- **Contract fields needing manual fill**: " + ", ".join(f"`{k}`" for k in cc["missing"]))
    else:
        lines.append("- No explicit output_contract object found; standard result fields were produced. Read task.md for any extra instructions.")
    lines.append("")
    lines.append("## File inventory")
    lines.append("")
    lines.append("| id | path | type | status | version | version_status | sha256(12) | access |")
    lines.append("|---|---|---|---|---|---|---|---|")
    for d in analysis.get("docs_meta") or []:
        access = (d.get("permissions") or {}).get("access_class")
        lines.append(f"| {d.get('doc_id')} | `{d.get('rel_path')}` | {d.get('file_type')} | {d.get('status')} | {d.get('version_label') or '-'} | {d.get('version_status') or '-'} | `{(d.get('sha256') or '-')[:12]}` | {access} |")
    lines.append("")
    notes = analysis.get("analysis_notes") or []
    if notes:
        lines.append("## Issues to handle")
        for n in notes:
            lines.append(f"- {n}")
        lines.append("")
    lines.append("## Question drafts (UNVERIFIED - review before finalizing)")
    lines.append("")
    answers = result.get("answers") or []
    if not answers:
        lines.append("- No questions were declared in case.json/task.md. Follow any operation instructions in task.md and fill result.json.")
    for a in answers:
        lines.append(f"- **{a.get('id')}** [{a.get('status')}, {a.get('confidence')}]: {a.get('question')}")
        ans = (a.get("answer") or "").replace("\n", " ")
        if ans:
            lines.append(f"  - Draft: {ans[:240]}")
        if a.get("missing_evidence"):
            lines.append(f"  - Gaps: {'; '.join(map(str, a.get('missing_evidence')[:3]))}")
    lines.append("")
    lines.append("## How to inspect and finalize")
    lines.append("")
    lines.append("```bash")
    lines.append("SKILL=/skills/weekly-skill")
    lines.append("python3 $SKILL/scripts/kb_repair.py show --work /app/work --doc-id D001")
    lines.append("python3 $SKILL/scripts/kb_repair.py search --db /app/output/search_index.sqlite --query \"your query here\" --topk 8")
    lines.append("python3 $SKILL/scripts/kb_repair.py ask --db /app/output/search_index.sqlite --question \"your question here\"")
    lines.append("# edit /app/work/answers.json with verified answers, exact quotes and contract_fields")
    lines.append("python3 $SKILL/scripts/kb_repair.py finalize --case /input/case.json --work /app/work --out /app/output")
    lines.append("python3 $SKILL/scripts/check_result_contract.py --case /input/case.json --result /app/output/result.json --check-files")
    lines.append("```")
    lines.append("")
    lines.append("Rules: read actual files; every key claim needs a verifiable citation (doc_id + sha256 + locator + verbatim quote); never cite restricted/unreadable content; use `status` values `answered`, `answered_with_caveat`, `answered_with_version_caveat`, `conflicting_evidence`, `insufficient_evidence`, `not_found`, `permission_denied`, `unreadable`; do not fabricate values or evidence.")
    lines.append("If task.md asks for operations beyond QA (e.g. reorganize files, repair a register, rebuild an index), execute them and record actions in `operations` and `recovery_actions` in answers.json. `kb_repair.py organize` can materialize an organized copy.")
    lines.append("")
    return "\n".join(lines)


def write_run_manifest(case_path, task_path, docs_meta, out, work, analysis):
    outputs = []
    for p in sorted(out.rglob("*")):
        if not p.is_file() or p.name == "run_manifest.json" or p.name.endswith(".tmp"):
            continue
        outputs.append({"path": str(p.relative_to(out).as_posix()), "sha256": core.sha256_file(p), "bytes": p.stat().st_size})
    inputs = {
        "case": {"path": str(case_path), "sha256": core.sha256_file(case_path) if case_path.exists() else None},
        "task": {"path": str(task_path), "sha256": core.sha256_file(task_path) if task_path.exists() else None},
        "documents": [{"doc_id": d.get("doc_id"), "rel_path": d.get("rel_path"), "sha256": d.get("sha256"), "status": d.get("status")} for d in docs_meta],
        "library_digest": analysis.get("library_digest"),
    }
    manifest = {
        "case_id": analysis.get("case_id"),
        "generated_at": core.utc_now(),
        "inputs": inputs,
        "outputs": outputs,
        "tool_versions": {"python": sys.version.split()[0], "kb_repair": core.SCHEMA_VERSION},
    }
    core.json_dump(out / "run_manifest.json", manifest)
    return manifest


def cmd_start(args):
    case_path, case_data, task_path, task_md, root_str = _load_case_and_task(args)
    root = Path(root_str).resolve()
    work = Path(args.work).resolve()
    out = Path(args.out).resolve()
    work.mkdir(parents=True, exist_ok=True)
    out.mkdir(parents=True, exist_ok=True)
    started_at = core.utc_now()
    case_id = core.extract_case_id(case_data, case_path)
    discovery = core.discover_inputs(root, case_data, case_path, work, out)
    docs, controls, ops, recovery = build_documents(discovery, root, work, out, case_data)
    # Merge metadata from sidecar registers and case-provided records.
    meta_records = _build_sidecar_records(docs)
    meta_records.extend(core.collect_case_metadata_records(case_data))
    metadata_conflicts = core.apply_metadata_records(docs, meta_records)
    docs_by_id = {d["doc_id"]: d for d in docs}
    for c in metadata_conflicts:
        did = c.get("doc_id")
        if did and did in docs_by_id:
            docs_by_id[did].setdefault("metadata_conflicts", []).append(c)
    # Refresh canonical metadata fields after sidecar merge.
    for d in docs:
        m = d.get("metadata") or {}
        for fld in ("title", "authors", "year", "date", "doi", "arxiv_id"):
            if m.get(fld) not in (None, "", []):
                d[fld] = m[fld]
        aliases = list(d.get("aliases") or [])
        aliases.extend(core._as_list(m.get("aliases")))
        aliases.extend([d.get("name"), d.get("stem"), d.get("title")])
        if m.get("aliases"):
            d["aliases"] = aliases
        if m.get("version_label") and not d.get("explicit_version"):
            d["explicit_version"] = str(m.get("version_label"))
        if m.get("version_status") and not d.get("explicit_status"):
            d["explicit_status"] = str(m.get("version_status"))
        if m.get("version_group") and not d.get("explicit_group"):
            d["explicit_group"] = str(m.get("version_group"))
        if m.get("supersedes"):
            d["supersedes_refs"] = core.dedupe_preserve(list(d.get("supersedes_refs") or []) + core._as_list(m.get("supersedes")))
        if m.get("superseded_by"):
            d["superseded_by_refs"] = core.dedupe_preserve(list(d.get("superseded_by_refs") or []) + core._as_list(m.get("superseded_by")))
        d["aliases"] = core.dedupe_preserve(a for a in aliases if isinstance(a, str) and a.strip())
    _op(ops, "merge_metadata", f"{len(meta_records)} metadata record(s)", "ok" if not metadata_conflicts else "warnings", {"records": len(meta_records), "conflicts": len(metadata_conflicts)})
    # Version graph, then duplicate/alias analysis (uses canonical statuses).
    versions = idx.build_versions(docs)
    _op(ops, "build_version_graph", f"{len(versions.get('groups', []))} group(s)", "ok", {"groups": len(versions.get("groups", [])), "edges": len(versions.get("edges", [])), "uncertainties": len(versions.get("uncertainties", []))})
    duplicates, alias_groups = idx.build_duplicates(docs)
    _op(ops, "detect_duplicates_and_aliases", f"{len(duplicates)} duplicate group(s)", "ok", {"duplicates": len(duplicates), "alias_groups": len(alias_groups)})
    for d in docs:
        aliases = list(d.get("aliases") or [])
        aliases.extend([d.get("name"), d.get("stem"), d.get("title")])
        d["aliases"] = core.dedupe_preserve(a for a in aliases if isinstance(a, str) and a.strip())
    for d in docs:
        if d.get("role") in ("administrative_note", "metadata_register", "index_or_register") and not d.get("version_status"):
            d["version_status"] = "reference"
            d["version_confidence"] = "not_applicable_reference_document"
    # Audit any existing index/register and backup it before building derived facts.
    index_audit = audit_existing_index(docs, work, recovery, ops)
    # Chunking
    chunks = []
    for d in docs:
        if d.get("status") == "ok":
            cs = idx.chunk_document(d, d.get("paragraphs") or [])
            d["chunk_count"] = len(cs)
            chunks.extend(cs)
        else:
            d["chunk_count"] = 0
    # Add machine-derived metadata/version/duplicate/permission records as separately labelled chunks.
    derived_chunks = idx.build_derived_chunks(docs, versions, duplicates, alias_groups, index_audit, recovery)
    chunks.extend(derived_chunks)
    for d in docs:
        d["chunk_count"] = sum(1 for c in chunks if c.get("doc_id") == d["doc_id"])
    _op(ops, "build_derived_library_records", f"{len(derived_chunks)} derived record(s)", "ok", {"derived_chunks": len(derived_chunks)})
    # recovery entries for duplicates / version ambiguities
    for g in duplicates:
        recovery.append({"action": "deduplicate_copy" if g.get("kind") == "exact_hash" else "flag_near_duplicate", "target": g.get("canonical_doc_id"), "outcome": "recorded", "reason": g.get("reason"), "evidence": {"group_id": g.get("group_id"), "members": [m.get("doc_id") for m in g.get("members", [])]}})
    for g in alias_groups:
        recovery.append({"action": "link_alias_group", "target": g.get("group_id"), "outcome": "recorded", "reason": g.get("reason"), "evidence": {"members": [m.get("doc_id") for m in g.get("members", [])]}})
    for u in versions.get("uncertainties") or []:
        recovery.append({"action": "flag_version_uncertainty", "target": u.get("group_id") or u.get("doc_id"), "outcome": "requires_review", "reason": u.get("reason"), "evidence": u})
    library_digest = core.compute_library_digest(docs)
    # Build searchable SQLite index from readable extracted documents.
    index_stats = idx.build_sqlite(
        out / "search_index.sqlite", case_id, docs, chunks,
        {"root": str(root), "built_at": core.utc_now(), "library_digest": library_digest, "documents": len(docs), "chunks": len(chunks), "schema": core.SCHEMA_VERSION},
    )
    _op(ops, "build_search_index", str(out / "search_index.sqlite"), "ok", index_stats)
    # Questions and provisional extractive drafts.
    questions = core.extract_questions(case_data, task_md)
    auto_answers = []
    searches = []
    for q in questions:
        draft = idx.retrieve_for_question(out / "search_index.sqlite", q)
        auto_answers.append(draft)
        raw_search = idx.search_chunks(out / "search_index.sqlite", q.get("question") or "", topk=8)
        searches.append({
            "question_id": q.get("id"), "query": q.get("question"), "kind": q.get("kind", "question"),
            "tokens": raw_search.get("tokens") or [], "total_candidates": raw_search.get("total_candidates", 0),
            "total_scored": raw_search.get("total_scored", 0),
            "hits": [{
                "rank": i + 1, "chunk_id": h.get("chunk_id"), "doc_id": h.get("doc_id"), "rel_path": h.get("rel_path"),
                "locator": h.get("locator"), "version_status": h.get("version_status"), "score": h.get("score"),
                "coverage": h.get("coverage"), "snippet": h.get("snippet"), "matched_terms": h.get("matched_terms"),
            } for i, h in enumerate(raw_search.get("hits") or [])],
            "barriers": raw_search.get("barriers") or [],
        })
    _op(ops, "retrieval_smoke_test", f"{len(questions)} question(s)", "ok", {"questions": len(questions), "hit_questions": sum(1 for a in auto_answers if a.get("status", "").startswith("answered"))})
    auto_answers, evidence_index, cit_stats = verify_and_enrich_answers(auto_answers, docs, chunks)
    # Strip heavy extraction fields before persisting analysis metadata.
    docs_meta = []
    for d in docs:
        d2 = {k: v for k, v in d.items() if k not in ("raw_text", "paragraphs", "records")}
        docs_meta.append(d2)
    directory_tree = core.build_directory_tree(root, docs_meta, work, out)
    notes = []
    for d in docs_meta:
        if d.get("status") != "ok":
            notes.append(f"{d['doc_id']} {d.get('rel_path')}: {d.get('status')} - {d.get('extraction_reason') or d.get('status')}")
    for c in metadata_conflicts:
        notes.append(f"metadata conflict: {c.get('doc_id') or c.get('reference')} {c.get('field') or c.get('kind')}")
    for u in versions.get("uncertainties") or []:
        notes.append(f"version uncertainty: {u.get('kind')} {u.get('doc_id') or u.get('group_id') or ''} - {u.get('reason')}")
    for issue in index_audit.get("issues") or []:
        notes.append(f"index/register issue: {issue.get('kind')} in {issue.get('source')}")
    for m in discovery.get("missing_declared_materials") or []:
        notes.append(f"declared material not found: {m}")
    analysis = {
        "schema_version": core.SCHEMA_VERSION,
        "case_id": case_id,
        "started_at": started_at,
        "root": str(root), "work": str(work), "out": str(out),
        "sources": {
            "root": str(root), "case_file": str(case_path),
            "case_sha256": core.sha256_file(case_path) if case_path.exists() else None,
            "task_file": str(task_path) if task_path.exists() else None,
            "task_sha256": core.sha256_file(task_path) if task_path.exists() else None,
        },
        "docs_meta": docs_meta,
        "control_files": controls,
        "declared_materials": discovery.get("declared_materials") or [],
        "declared_materials_raw": discovery.get("declared_materials_raw") or [],
        "missing_declared_materials": discovery.get("missing_declared_materials") or [],
        "directory_tree": directory_tree,
        "duplicates": duplicates,
        "alias_groups": alias_groups,
        "versions": versions,
        "metadata_conflicts": metadata_conflicts,
        "index_audit": index_audit,
        "index_stats": index_stats,
        "recovery": {"actions": recovery},
        "operations": ops,
        "questions": questions,
        "auto_answers": auto_answers,
        "searches_auto": searches,
        "evidence_index_initial": evidence_index,
        "citation_stats_initial": cit_stats,
        "library_digest": library_digest,
        "summary": {
            "documents": len(docs), "readable": sum(1 for d in docs if d.get("status") == "ok"),
            "duplicates": len(duplicates), "version_groups": len([g for g in versions.get("groups", []) if not g.get("single_member")]),
            "chunks": len(chunks), "questions": len(questions),
        },
        "analysis_notes": notes,
    }
    # Human- and agent-readable intermediate files.
    core.json_dump(work / "analysis.json", analysis)
    core.jsonl_write(work / "chunks.jsonl", chunks)
    core.json_dump(work / "docs_meta.json", docs_meta)
    core.json_dump(work / "sources.json", {
        "root": str(root), "control_files": controls, "documents": [{"doc_id": d["doc_id"], "rel_path": d.get("rel_path"), "size_bytes": d.get("size_bytes"), "sha256": d.get("sha256"), "file_type": d.get("file_type"), "role": d.get("role"), "status": d.get("status")} for d in docs_meta],
    })
    core.json_dump(work / "questions.json", questions)
    core.json_dump(work / "answers_template.json", {"answers": auto_answers, "contract_fields": {}})
    # Provisional result.json draft written immediately.
    draft_status = "failed" if not docs else "partial"
    draft_reason = ("No material files were discovered under the declared input root." if not docs else "Draft generated by kb_repair.py start; agent verification pending.")
    result = assemble_result(analysis, docs_meta, chunks, auto_answers, searches, evidence_index, cit_stats, {}, out, status_override=draft_status, reason_override=draft_reason)
    _cov0 = contract_lib.apply_contract(result, case_data, {})
    result["checks"]["contract"] = {"contract_present": _cov0.get("contract_present"), "fields_total": _cov0.get("fields_total"), "mapped": _cov0.get("mapped"), "agent_filled": _cov0.get("agent_filled"), "missing": _cov0.get("missing")}
    _op(ops, "write_draft_result", str(out / "result.json"), "ok", {"question_drafts": len(auto_answers)})
    result["operations"] = ops
    result["checks"]["chunks"] = len(chunks)
    core.json_dump(out / "result.json", result)
    _write_artifacts(result, docs_meta, analysis, out, chunks)
    (work / "brief.md").write_text(render_brief(analysis, result), encoding="utf-8", newline="\n")
    if not (out / "self_check.json").exists():
        core.json_dump(out / "self_check.json", {"status": "pending"})
    if not (out / "run_manifest.json").exists():
        core.json_dump(out / "run_manifest.json", {"status": "pending"})
    import check_result_contract as checker
    self_check = checker.check(case_path, out / "result.json", True)
    core.json_dump(out / "self_check.json", self_check)
    result["checks"]["self_check"] = {"ok": self_check["ok"], "errors": len(self_check["errors"]), "warnings": len(self_check["warnings"])}
    core.json_dump(out / "result.json", result)
    _write_artifacts(result, docs_meta, analysis, out, chunks)
    write_run_manifest(case_path, task_path, docs_meta, out, work, analysis)
    summary = {
        "status": "started",
        "case_id": case_id,
        "root": str(root),
        "documents": len(docs_meta),
        "readable_documents": sum(1 for d in docs_meta if d.get("status") == "ok"),
        "chunks": len(chunks),
        "questions": len(questions),
        "contract_keys": (result.get("contract_coverage") or {}).get("contract_keys") or [],
        "unmapped_contract_fields": (result.get("contract_coverage") or {}).get("missing") or [],
        "outputs": {"result": str(out / "result.json"), "brief": str(work / "brief.md"), "answers_template": str(work / "answers_template.json"), "search_index": str(out / "search_index.sqlite")},
        "next": f"Read {work / 'brief.md'}, verify evidence, write {work / 'answers.json'} if changing drafts, then run: python3 {Path(__file__).resolve()} finalize --case {case_path} --work {work} --out {out}",
    }
    print(json.dumps(summary, ensure_ascii=False, indent=2))
    return 0


def cmd_finalize(args):
    case_path, case_data, task_path, task_md, root_str = _load_case_and_task(args)
    work = Path(args.work).resolve()
    out = Path(args.out).resolve()
    root = Path(root_str).resolve()
    analysis_path = work / "analysis.json"
    if not analysis_path.exists():
        rc = cmd_start(args)
        if rc != 0 or not analysis_path.exists():
            return rc or 2
    analysis = core.read_json(analysis_path)
    case_id = core.extract_case_id(case_data, case_path)
    analysis["case_id"] = case_id
    docs_meta = analysis.get("docs_meta") or []
    chunks = []
    chunks_path = work / "chunks.jsonl"
    if chunks_path.exists():
        with open(chunks_path, "r", encoding="utf-8") as fh:
            for line in fh:
                if line.strip():
                    chunks.append(json.loads(line))
    # optional refresh of case-derived questions if analysis had none
    if not analysis.get("questions"):
        questions = core.extract_questions(case_data, task_md)
        analysis["questions"] = questions
        if questions:
            auto_answers = [idx.retrieve_for_question(out / "search_index.sqlite", q) for q in questions]
            analysis["auto_answers"] = auto_answers
            analysis["searches_auto"] = [{
                "question_id": q.get("id"), "query": q.get("question"), "kind": q.get("kind"),
                "hits": [], "note": "generated during finalize",
            } for q in questions]
    # Load agent answers if provided, else keep the provisional auto drafts.
    answers_path = Path(args.answers) if getattr(args, "answers", None) else (work / "answers.json")
    agent_payload = None
    if answers_path.exists():
        try:
            agent_payload = core.read_json(answers_path)
        except Exception as exc:
            print(json.dumps({"status": "error", "error": f"cannot parse {answers_path}: {exc}"}, ensure_ascii=False))
            return 2
    # If the agent hand-edited result.json instead of writing answers.json, recover those edits.
    _result_path = out / "result.json"
    _result_is_newer = _result_path.exists() and analysis_path.exists() and (_result_path.stat().st_mtime > analysis_path.stat().st_mtime)
    if agent_payload is None and _result_is_newer:
        try:
            old_result = core.read_json(out / "result.json")
            old_answers = old_result.get("answers") if isinstance(old_result, dict) else None
            auto_answers = analysis.get("auto_answers") or []
            if isinstance(old_answers, list) and json.dumps(core.to_jsonable(old_answers), sort_keys=True, ensure_ascii=False) != json.dumps(core.to_jsonable(auto_answers), sort_keys=True, ensure_ascii=False):
                contract = contract_lib.extract_contract(case_data)
                cf = {k: old_result.get(k) for k in (contract.get("keys") or []) if k in old_result}
                agent_payload = {"answers": old_answers, "contract_fields": cf, "operations": [o for o in (old_result.get("operations") or []) if isinstance(o, dict) and o.get("op") in ("agent_review", "manual_edit", "organize_library")]}
        except Exception:
            pass
    agent_norm = _normalise_answers_payload(agent_payload) if agent_payload is not None else {"answers": [], "contract_fields": {}, "searches": []}
    agent_answers = agent_norm.get("answers") or []
    contract_fields = agent_norm.get("contract_fields") or {}
    merged = merge_answers(analysis.get("auto_answers") or [], {"answers": agent_answers} if agent_answers else None)
    # Fill question text and defaults where an agent supplied a bare answer.
    q_by_id = {str(q.get("id")): q for q in analysis.get("questions") or []}
    for a in merged:
        aid = str(a.get("id") or a.get("question_id") or "")
        if aid and aid in q_by_id:
            a.setdefault("question", q_by_id[aid].get("question"))
            a.setdefault("kind", q_by_id[aid].get("kind", "question"))
        if not a.get("answer") and a.get("text") is not None:
            a["answer"] = a.get("text")
        if not a.get("status"):
            if a.get("claims") or a.get("citations"):
                a["status"] = "answered"
            else:
                a["status"] = "insufficient_evidence"
        if not a.get("confidence"):
            a["confidence"] = "high" if a.get("status") == "answered" else "low"
        if not a.get("missing_evidence"):
            a["missing_evidence"] = []
    answers, evidence_index, cit_stats = verify_and_enrich_answers(merged, docs_meta, chunks)
    # Searches: agent overrides if supplied, else automatic search summaries.
    searches = agent_norm.get("searches") if isinstance(agent_norm.get("searches"), list) else None
    if searches is None:
        searches = analysis.get("searches_auto") or []
    # Extra records supplied by the agent.
    extra = {
        "operations": agent_norm.get("operations") if isinstance(agent_norm.get("operations"), list) else [],
        "recovery_actions": agent_norm.get("recovery_actions") if isinstance(agent_norm.get("recovery_actions"), list) else [],
        "uncertainty": agent_norm.get("uncertainty") if isinstance(agent_norm.get("uncertainty"), list) else [],
        "conflicts": agent_norm.get("conflicts") if isinstance(agent_norm.get("conflicts"), list) else [],
        "failures": agent_norm.get("failures") if isinstance(agent_norm.get("failures"), list) else [],
        "skipped": agent_norm.get("skipped") if isinstance(agent_norm.get("skipped"), list) else [],
    }
    for ops_name in ("organize_operations.jsonl", "agent_operations.jsonl"):
        ops_path = work / ops_name
        if ops_path.exists():
            try:
                with open(ops_path, "r", encoding="utf-8") as fh:
                    for line in fh:
                        if line.strip():
                            extra["operations"].append(json.loads(line))
            except Exception:
                pass
    # Finalization operations (append to both analysis copy and result)
    final_ops = []
    _op(final_ops, "verify_evidence_links", f"{cit_stats.get('total', 0)} citation(s)", "ok" if cit_stats.get("invalid", 0) == 0 else "warnings", cit_stats)
    _op(final_ops, "assemble_result", str(out / "result.json"), "ok", {"answers": len(answers), "evidence_records": len(evidence_index)})
    _op(final_ops, "apply_output_contract", (analysis.get("sources") or {}).get("case_file") or str(case_path), "ok", {"agent_contract_fields": list(contract_fields.keys())})
    _op(final_ops, "write_artifacts", str(out), "ok", {"artifacts": 14})
    extra["operations"].extend(final_ops)
    agent_status = None
    if agent_payload is not None:
        agent_status = agent_norm.get("status") or (agent_payload.get("status") if isinstance(agent_payload, dict) else None)
        if not isinstance(agent_status, str) or not agent_status.strip():
            agent_status = None
    agent_reason = None
    if agent_payload is not None:
        agent_reason = agent_norm.get("status_reason") or (agent_payload.get("status_reason") if isinstance(agent_payload, dict) else None)
        if not isinstance(agent_reason, str) or not agent_reason.strip():
            agent_reason = None
    result = assemble_result(analysis, docs_meta, chunks, answers, searches, evidence_index, cit_stats, extra, out, status_override=agent_status, reason_override=agent_reason)
    coverage = contract_lib.apply_contract(result, case_data, contract_fields)
    if coverage.get("missing") and result.get("status") in ("success", "success_with_warnings"):
        result["status"] = "partial"
        result["status_reason"] = f"Output contract fields unresolved: {', '.join(map(str, coverage.get('missing')))}. " + str(result.get("status_reason") or "")
    result["checks"]["contract"] = {
        "contract_present": coverage.get("contract_present"),
        "fields_total": coverage.get("fields_total"),
        "mapped": coverage.get("mapped"),
        "agent_filled": coverage.get("agent_filled"),
        "missing": coverage.get("missing"),
    }
    # Optional agent summary text is kept explicitly separate from computed counts.
    if isinstance(agent_norm.get("summary"), str) and agent_norm.get("summary").strip():
        result["summary"]["agent_summary"] = agent_norm["summary"].strip()
    elif isinstance(agent_norm.get("summary"), dict):
        result["summary"].update(agent_norm["summary"])
    # If an agent-supplied status was used but citations are unverified, force honest partial.
    if (cit_stats.get("invalid", 0) > 0 or cit_stats.get("claims_without_citations", 0) > 0) and result.get("status") in ("success", "success_with_warnings"):
        result["status"] = "partial"
        result["status_reason"] = f"Self-check downgraded status: {cit_stats.get('invalid',0)} invalid citation(s), {cit_stats.get('claims_without_citations',0)} claim(s) without citations."
    # Write result, artifacts, then run independent contract/evidence checker.
    core.json_dump(out / "result.json", result)
    _write_artifacts(result, docs_meta, analysis, out, chunks)
    if not (out / "self_check.json").exists():
        core.json_dump(out / "self_check.json", {"status": "pending"})
    if not (out / "run_manifest.json").exists():
        core.json_dump(out / "run_manifest.json", {"status": "pending"})
    import check_result_contract as checker
    self_check = checker.check(case_path, out / "result.json", True)
    if not self_check.get("ok") and result.get("status") in ("success", "success_with_warnings"):
        result["status"] = "partial"
        result["status_reason"] = "Self-check reported validation errors; status downgraded to partial: " + "; ".join(e.get("code", "?") for e in self_check.get("errors", [])[:4])
    result["checks"]["self_check"] = {"ok": self_check.get("ok"), "errors": len(self_check.get("errors") or []), "warnings": len(self_check.get("warnings") or [])}
    _op(result["operations"], "self_check", str(out / "self_check.json"), "ok" if self_check.get("ok") else "warnings", {"errors": len(self_check.get("errors") or []), "warnings": len(self_check.get("warnings") or [])})
    core.json_dump(out / "result.json", result)
    _write_artifacts(result, docs_meta, analysis, out, chunks)
    self_check = checker.check(case_path, out / "result.json", True)
    result["checks"]["self_check"] = {"ok": self_check.get("ok"), "errors": len(self_check.get("errors") or []), "warnings": len(self_check.get("warnings") or [])}
    core.json_dump(out / "result.json", result)
    core.json_dump(out / "self_check.json", self_check)
    write_run_manifest(case_path, task_path, docs_meta, out, work, analysis)
    summary = {
        "status": result.get("status"),
        "status_reason": result.get("status_reason"),
        "case_id": result.get("case_id"),
        "documents": len(docs_meta),
        "questions": len(answers),
        "citations": {"valid": cit_stats.get("valid", 0), "invalid": cit_stats.get("invalid", 0)},
        "contract_missing": coverage.get("missing") or [],
        "self_check": {"ok": self_check.get("ok"), "errors": len(self_check.get("errors") or []), "warnings": len(self_check.get("warnings") or [])},
        "outputs": {"result": str(out / "result.json"), "report": str(out / "REPORT.md"), "self_check": str(out / "self_check.json"), "search_index": str(out / "search_index.sqlite")},
    }
    print(json.dumps(summary, ensure_ascii=False, indent=2))
    return 0 if self_check.get("ok") else 2


def cmd_search(args):
    db_path = Path(args.db)
    if not db_path.exists() and getattr(args, "out", None):
        cand = Path(args.out) / "search_index.sqlite"
        if cand.exists():
            db_path = cand
    if not db_path.exists():
        print(json.dumps({"error": f"search index not found: {db_path}"}, ensure_ascii=False))
        return 2
    filters = {}
    if args.doc_id:
        filters["doc_id"] = args.doc_id
    if args.role:
        filters["role"] = args.role
    if args.file_type:
        filters["file_type"] = args.file_type
    if args.version_status:
        filters["version_status"] = args.version_status
    res = idx.search_chunks(db_path, args.query, topk=args.topk, filters=filters)
    print(json.dumps(core.to_jsonable(res), ensure_ascii=False, indent=2))
    return 0


def cmd_ask(args):
    db_path = Path(args.db)
    if not db_path.exists():
        print(json.dumps({"error": f"search index not found: {db_path}"}, ensure_ascii=False))
        return 2
    q = {"id": args.id or "ADHOC", "question": args.question, "kind": "question", "extra": {}}
    res = idx.retrieve_for_question(db_path, q, topk=args.topk)
    print(json.dumps(core.to_jsonable(res), ensure_ascii=False, indent=2))
    return 0


def cmd_show(args):
    work = Path(args.work).resolve()
    analysis_path = work / "analysis.json"
    if not analysis_path.exists():
        print(json.dumps({"error": f"analysis.json not found: {analysis_path}; run start first"}, ensure_ascii=False))
        return 2
    analysis = core.read_json(analysis_path)
    docs = analysis.get("docs_meta") or []
    if args.doc_id:
        matched = [d for d in docs if str(d.get("doc_id")).lower() == args.doc_id.lower() or args.doc_id.lower() in str(d.get("rel_path", "")).lower()]
        if not matched:
            print(json.dumps({"error": f"document not found: {args.doc_id}"}, ensure_ascii=False))
            return 2
        d = matched[0]
        chunks = []
        cp = work / "chunks.jsonl"
        if cp.exists():
            with open(cp, "r", encoding="utf-8") as fh:
                for line in fh:
                    if line.strip():
                        c = json.loads(line)
                        if c.get("doc_id") == d.get("doc_id"):
                            chunks.append(c)
        out = {"document": _compact_doc(d), "chunks": [{"chunk_id": c.get("chunk_id"), "locator": c.get("locator"), "section": c.get("section"), "page": c.get("page"), "text": c.get("text")} for c in chunks[:args.limit_chunks]]}
        print(json.dumps(core.to_jsonable(out), ensure_ascii=False, indent=2))
        return 0
    rows = [{"doc_id": d.get("doc_id"), "rel_path": d.get("rel_path"), "title": d.get("title"), "file_type": d.get("file_type"), "role": d.get("role"), "status": d.get("status"), "version_label": d.get("version_label"), "version_status": d.get("version_status"), "sha256": d.get("sha256"), "access": (d.get("permissions") or {}).get("access_class")} for d in docs]
    print(json.dumps({"documents": rows}, ensure_ascii=False, indent=2))
    return 0


def cmd_contract(args):
    case_path = Path(args.case)
    if not case_path.exists():
        print(json.dumps({"error": f"case.json not found: {case_path}"}, ensure_ascii=False))
        return 3
    case_data = core.read_json(case_path)
    c = contract_lib.extract_contract(case_data if isinstance(case_data, dict) else {})
    out = {"contract": c}
    if args.result and Path(args.result).exists():
        result = core.read_json(Path(args.result))
        out["validation"] = contract_lib.validate_contract_fields(result, case_data)
        out["coverage"] = result.get("contract_coverage")
    print(json.dumps(core.to_jsonable(out), ensure_ascii=False, indent=2))
    return 0


def cmd_organize(args):
    work = Path(args.work).resolve()
    out = Path(args.out).resolve()
    analysis_path = work / "analysis.json"
    if not analysis_path.exists():
        print(json.dumps({"error": f"analysis.json not found: {analysis_path}"}, ensure_ascii=False))
        return 2
    analysis = core.read_json(analysis_path)
    plan = []
    plan_path = out / "organization_plan.json"
    if plan_path.exists():
        plan = core.read_json(plan_path)
    else:
        plan = analysis.get("organization_plan") or []
    root = Path(analysis.get("root") or ".")
    dest_root = out / "organized_library"
    manifest = {"case_id": analysis.get("case_id"), "dry_run": bool(args.dry_run), "library_digest": analysis.get("library_digest"), "items": []}
    for item in plan:
        src = Path(item.get("source"))
        if not src.is_absolute():
            src = root / src
        dest = dest_root / str(item.get("proposed_path") or src.name)
        if not item.get("copy_allowed"):
            manifest["items"].append({**item, "outcome": "not_copied", "reason": item.get("reason") or "not readable or not allowed"})
            continue
        if args.dry_run:
            manifest["items"].append({**item, "outcome": "planned"})
            continue
        try:
            dest.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(src, dest)
            manifest["items"].append({**item, "outcome": "copied", "dest": str(dest), "sha256": core.sha256_file(dest), "bytes": dest.stat().st_size})
        except Exception as exc:
            manifest["items"].append({**item, "outcome": "failed", "reason": str(exc)})
    if not args.dry_run:
        dest_root.mkdir(parents=True, exist_ok=True)
        core.json_dump(dest_root / "manifest.json", manifest)
        try:
            core.append_jsonl(work / "organize_operations.jsonl", {
                "timestamp": core.utc_now(), "op": "organize_library", "target": str(dest_root),
                "status": "ok", "details": {"items": len(manifest["items"]), "copied": sum(1 for i in manifest["items"] if i.get("outcome") == "copied")},
            })
        except Exception:
            pass
        core.json_dump(dest_root / "aliases.json", analysis.get("alias_groups") or [])
        readme = ["# Organized research library", "", f"Case: {analysis.get('case_id')}", f"Library digest: {analysis.get('library_digest')}", "", "This directory is a derived copy. Original inputs were not modified. Restricted/unreadable files are listed in manifest.json but were not copied.", ""]
        for it in manifest["items"]:
            readme.append(f"- `{it.get('proposed_path')}` <- `{it.get('source')}` [{it.get('outcome')}]")
        (dest_root / "README.md").write_text("\n".join(readme) + "\n", encoding="utf-8", newline="\n")
    print(json.dumps({"status": "ok", "dest": str(dest_root), "dry_run": bool(args.dry_run), "items": len(manifest["items"]), "copied": sum(1 for i in manifest["items"] if i.get("outcome") == "copied")}, ensure_ascii=False, indent=2))
    return 0




def cmd_ingest_text(args):
    """Attach externally extracted text (e.g. from the harness OCR tool) to a document and rebuild the index."""
    work = Path(args.work).resolve()
    out = Path(args.out).resolve()
    analysis_path = work / "analysis.json"
    if not analysis_path.exists():
        print(json.dumps({"error": f"analysis.json not found: {analysis_path}; run start first"}, ensure_ascii=False))
        return 2
    analysis = core.read_json(analysis_path)
    docs_meta = analysis.get("docs_meta") or []
    target = None
    for d in docs_meta:
        if str(d.get("doc_id")) == str(args.doc_id) or (args.doc_id and args.doc_id.lower() in str(d.get("rel_path", "")).lower()):
            target = d
            break
    if target is None:
        print(json.dumps({"error": f"document not found: {args.doc_id}"}, ensure_ascii=False))
        return 2
    text = args.text or ""
    if args.text_file:
        p = Path(args.text_file)
        if not p.exists():
            print(json.dumps({"error": f"text file not found: {p}"}, ensure_ascii=False))
            return 2
        text = core.decode_bytes(p.read_bytes())["text"]
    if not text.strip():
        print(json.dumps({"error": "no text supplied"}, ensure_ascii=False))
        return 2
    paras = core.paragraph_split_generic(text, base_offset=0, page=args.page)
    paras = core.split_long_paragraphs(paras, text, 0)
    if args.section:
        for p in paras:
            p["section"] = args.section
    # update document record
    target["status"] = "ok"
    target["readable"] = True
    target["ocr_used"] = True
    target["ocr_confidence"] = "low"
    target["extractor"] = args.extractor
    target["encoding"] = "utf-8"
    target["extraction_reason"] = None
    target["paragraph_count"] = len(paras)
    target.setdefault("extraction_warnings", []).append("text supplied externally (e.g. OCR/render tool) and ingested by kb_repair.py ingest-text")
    if target.get("version_status") in (None, "unknown"):
        target["version_status"] = "current"
        target["version_confidence"] = "inferred_single_document"
    # load chunks, replace content chunks for target, regenerate derived chunks
    chunks = []
    cp = work / "chunks.jsonl"
    if cp.exists():
        with open(cp, "r", encoding="utf-8") as fh:
            for line in fh:
                if line.strip():
                    c = json.loads(line)
                    if c.get("doc_id") == target["doc_id"] or str(c.get("kind") or "").startswith("derived_"):
                        continue
                    chunks.append(c)
    doc_for_chunk = dict(target)
    doc_for_chunk["raw_text"] = text
    doc_for_chunk["paragraphs"] = paras
    new_content = idx.chunk_document(doc_for_chunk, paras)
    chunks.extend(new_content)
    derived = idx.build_derived_chunks(docs_meta, analysis.get("versions") or {}, analysis.get("duplicates") or [], analysis.get("alias_groups") or [], analysis.get("index_audit") or {}, analysis.get("recovery") or {})
    chunks.extend(derived)
    for d in docs_meta:
        d["chunk_count"] = sum(1 for c in chunks if c.get("doc_id") == d.get("doc_id"))
    # persist
    core.jsonl_write(work / "chunks.jsonl", chunks)
    core.json_dump(work / "docs_meta.json", docs_meta)
    analysis["docs_meta"] = docs_meta
    analysis.setdefault("recovery", {}).setdefault("actions", []).append({
        "action": "ingest_external_text", "target": target.get("rel_path"), "outcome": "recovered_with_warning",
        "reason": "external text extraction (OCR/render tool) supplied by agent", "evidence": {"doc_id": target["doc_id"], "chars": len(text), "paragraphs": len(paras), "ocr_confidence": "low"},
    })
    core.json_dump(analysis_path, analysis)
    # rebuild sqlite
    src = analysis.get("sources") or {}
    index_stats = idx.build_sqlite(
        out / "search_index.sqlite", analysis.get("case_id") or "case", docs_meta, chunks,
        {"root": src.get("root"), "built_at": core.utc_now(), "library_digest": analysis.get("library_digest"), "documents": len(docs_meta), "chunks": len(chunks), "schema": core.SCHEMA_VERSION},
    )
    analysis["index_stats"] = index_stats
    # Refresh provisional extractive answers against the rebuilt index so derived records are not stale.
    questions = analysis.get("questions") or []
    if questions:
        refreshed = []
        refreshed_searches = []
        for q in questions:
            refreshed.append(idx.retrieve_for_question(out / "search_index.sqlite", q))
            rs = idx.search_chunks(out / "search_index.sqlite", q.get("question") or "", topk=8)
            refreshed_searches.append({
                "question_id": q.get("id"), "query": q.get("question"), "kind": q.get("kind", "question"),
                "tokens": rs.get("tokens") or [], "total_candidates": rs.get("total_candidates", 0),
                "total_scored": rs.get("total_scored", 0),
                "hits": [{"rank": i + 1, "chunk_id": h.get("chunk_id"), "doc_id": h.get("doc_id"), "rel_path": h.get("rel_path"), "locator": h.get("locator"), "version_status": h.get("version_status"), "score": h.get("score"), "coverage": h.get("coverage"), "snippet": h.get("snippet"), "matched_terms": h.get("matched_terms")} for i, h in enumerate(rs.get("hits") or [])],
                "barriers": rs.get("barriers") or [],
            })
        analysis["auto_answers"] = refreshed
        analysis["searches_auto"] = refreshed_searches
        core.json_dump(work / "answers_template.json", {"answers": refreshed, "contract_fields": {}})
    core.json_dump(analysis_path, analysis)
    core.json_dump(out / "index_manifest.json", index_stats)
    try:
        core.append_jsonl(work / "agent_operations.jsonl", {"timestamp": core.utc_now(), "op": "ingest_external_text", "target": target.get("rel_path"), "status": "ok", "details": {"doc_id": target["doc_id"], "chars": len(text), "paragraphs": len(paras)}})
    except Exception:
        pass
    print(json.dumps({"status": "ok", "doc_id": target["doc_id"], "rel_path": target.get("rel_path"), "paragraphs": len(paras), "chunks": len(new_content), "index_chunks": len(chunks), "note": "run finalize to assemble the updated result.json"}, ensure_ascii=False, indent=2))
    return 0

def build_parser():
    p = argparse.ArgumentParser(description="Versioned research-library QA skill toolkit")
    sub = p.add_subparsers(dest="command", required=True)

    def add_common(sp):
        sp.add_argument("--case", default="/input/case.json", help="Path to case.json")
        sp.add_argument("--task", default=None, help="Path to task.md")
        sp.add_argument("--root", default=None, help="Input material root (default /input)")
        sp.add_argument("--work", default="/app/work", help="Working directory")
        sp.add_argument("--out", default="/app/output", help="Output directory")

    sp = sub.add_parser("start", help="Discover materials, extract text, build index and provisional result.json")
    add_common(sp)

    sp = sub.add_parser("finalize", help="Merge agent answers, verify citations, assemble final result.json and run self-check")
    add_common(sp)
    sp.add_argument("--answers", default=None, help="Path to answers.json (default <work>/answers.json)")

    sp = sub.add_parser("search", help="Search the built index and return evidence-coordinate hits")
    sp.add_argument("--db", default="/app/output/search_index.sqlite")
    sp.add_argument("--out", default=None)
    sp.add_argument("--query", required=True)
    sp.add_argument("--topk", type=int, default=8)
    sp.add_argument("--doc-id", default=None)
    sp.add_argument("--role", default=None)
    sp.add_argument("--file-type", default=None)
    sp.add_argument("--version-status", default=None)

    sp = sub.add_parser("ask", help="Run retrieval and produce a provisional evidence-anchored answer")
    sp.add_argument("--db", default="/app/output/search_index.sqlite")
    sp.add_argument("--question", required=True)
    sp.add_argument("--id", default=None)
    sp.add_argument("--topk", type=int, default=12)

    sp = sub.add_parser("show", help="Show document metadata or extracted chunks for an agent review")
    sp.add_argument("--work", default="/app/work")
    sp.add_argument("--doc-id", default=None)
    sp.add_argument("--limit-chunks", type=int, default=20)

    sp = sub.add_parser("contract", help="Show parsed output_contract keys and mapping validation")
    sp.add_argument("--case", default="/input/case.json")
    sp.add_argument("--result", default=None)

    sp = sub.add_parser("ingest-text", help="Attach externally extracted text (OCR/tool output) to a document and rebuild the index")
    sp.add_argument("--work", default="/app/work")
    sp.add_argument("--out", default="/app/output")
    sp.add_argument("--doc-id", required=True)
    sp.add_argument("--text", default=None)
    sp.add_argument("--text-file", default=None)
    sp.add_argument("--page", type=int, default=None)
    sp.add_argument("--section", default=None)
    sp.add_argument("--extractor", default="external_ocr_or_text_tool")

    sp = sub.add_parser("organize", help="Materialize an organized library copy according to organization_plan.json")
    sp.add_argument("--work", default="/app/work")
    sp.add_argument("--out", default="/app/output")
    sp.add_argument("--dry-run", action="store_true")
    return p


def main(argv=None):
    parser = build_parser()
    args = parser.parse_args(argv)
    if args.command == "start":
        return cmd_start(args)
    if args.command == "finalize":
        return cmd_finalize(args)
    if args.command == "search":
        return cmd_search(args)
    if args.command == "ask":
        return cmd_ask(args)
    if args.command == "show":
        return cmd_show(args)
    if args.command == "contract":
        return cmd_contract(args)
    if args.command == "organize":
        return cmd_organize(args)
    if args.command == "ingest-text":
        return cmd_ingest_text(args)
    parser.print_help()
    return 2


if __name__ == "__main__":
    raise SystemExit(main())