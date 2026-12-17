"""Indexing, duplicate/version analysis, retrieval and evidence-anchored draft QA.

Standard-library only (SQLite FTS5 optional).  All search results carry exact
file + SHA-256 + section/paragraph/page/line/char coordinates and verbatim quotes.
"""
from __future__ import annotations

import json
import math
import os
import re
import sqlite3
import sys
import unicodedata
from collections import Counter
from pathlib import Path
from typing import Any, Dict, Iterable, List, Optional, Sequence, Tuple

sys.path.insert(0, str(Path(__file__).resolve().parent))
import kb_core as core


STOPWORDS = {
    "the", "a", "an", "and", "or", "but", "if", "then", "else", "for", "of", "to", "in", "on", "at",
    "by", "with", "from", "as", "is", "are", "was", "were", "be", "been", "being", "this", "that",
    "these", "those", "it", "its", "which", "who", "whom", "whose", "what", "when", "where", "why",
    "how", "do", "does", "did", "can", "could", "should", "would", "may", "might", "will", "shall",
    "not", "no", "nor", "about", "into", "over", "after", "before", "between", "under", "above",
    "than", "too", "very", "also", "there", "their", "they", "we", "our", "you", "your", "i", "me",
    "please", "tell", "give", "show", "find", "list", "explain", "according", "based", "document", "many",
    "documents", "file", "files", "material", "materials", "library", "knowledge", "base",
    "的", "了", "和", "与", "及", "或", "在", "是", "有", "为", "对", "中", "上", "下", "吗", "呢",
    "请", "找出", "列出", "说明", "根据", "哪个", "哪些", "什么", "多少", "是否", "如何", "怎么",
}

GENERIC_ALIAS_STEMS = {"readme", "notes", "note", "index", "metadata", "manifest", "catalog", "version", "versions", "changelog", "license"}

SYNONYMS = {
    "latest": ["current", "newest", "authoritative"],
    "current": ["latest", "active", "effective"],
    "old": ["previous", "superseded", "historical"],
    "duplicate": ["copy", "duplicate", "alias"],
    "permission": ["access", "readable", "restricted"],
    "author": ["creator", "writer"],
    "date": ["year", "published", "effective"],
}


def _stem_word(w: str) -> str:
    if len(w) > 4 and w.endswith("ies"):
        return w[:-3] + "y"
    if len(w) > 3 and w.endswith("es"):
        if re.search(r"(?:s|x|z|ch|sh)es$", w):
            return w[:-2]
        return w[:-1]
    if len(w) > 3 and w.endswith("s") and not w.endswith("ss"):
        return w[:-1]
    if len(w) > 5 and w.endswith("ing"):
        return w[:-3]
    if len(w) > 4 and w.endswith("ed"):
        return w[:-2]
    return w


def tokenize(text: str, query: bool = False, expand: bool = False) -> List[str]:
    norm = unicodedata.normalize("NFKC", text or "").lower()
    tokens: List[str] = []
    for m in re.finditer(r"[a-z0-9]+", norm):
        w = m.group(0)
        if len(w) < 2 or w in STOPWORDS:
            continue
        base = _stem_word(w)
        if not base or base in STOPWORDS:
            continue
        tokens.append(base)
        if query and expand:
            for syn in SYNONYMS.get(w, []) + SYNONYMS.get(base, []):
                sb = _stem_word(syn.lower())
                if sb and sb not in STOPWORDS:
                    tokens.append(sb)
    for run in core.CJK_RE.findall(norm):
        if len(run) == 1:
            if run not in STOPWORDS:
                tokens.append(run)
        else:
            for i in range(len(run) - 1):
                bg = run[i:i + 2]
                if bg not in STOPWORDS:
                    tokens.append(bg)
            if len(run) <= 8 and run not in STOPWORDS:
                tokens.append(run)
    return tokens

def query_weights(query: str) -> Dict[str, float]:
    tokens = tokenize(query, query=True, expand=True)
    weights: Dict[str, float] = {}
    for t in tokens:
        # CJK bigrams are 2 characters; longer English terms get slightly higher weight.
        is_cjk = bool(core.CJK_RE.fullmatch(t))
        w = 0.75 if (is_cjk and len(t) == 2) else (1.0 + 0.12 * min(len(t), 8))
        weights[t] = max(weights.get(t, 0.0), w)
    return weights


# ---------------------------------------------------------------------------
# Version parsing and duplicate / alias analysis
# ---------------------------------------------------------------------------

_VERSION_RE = re.compile(r"(?i)(?:^|[\s._\-()\[\]])(?:v(?:er(?:sion)?)?|rev(?:ision)?|r)[\s._\-]?(\d+(?:\.\d+)*)")
_DATE_RE = re.compile(r"(?<!\d)((?:19|20)\d{2})[-_.]?(\d{2})[-_.]?(\d{2})(?!\d)")
_STAGE_RE = re.compile(r"(?i)(draft|preprint|review|final|published|accepted|old|new|current|latest|草稿|初稿|送审|终稿|最终|正式|旧版|新版)")


def stage_rank(text: str) -> Tuple[int, str]:
    s = (text or "").lower()
    if re.search(r"draft|preprint|草稿|初稿", s):
        return 1, "draft"
    if re.search(r"review|送审|审阅", s):
        return 2, "review"
    if re.search(r"final|published|accepted|终稿|最终|正式", s):
        return 3, "final"
    if re.search(r"old|旧版", s):
        return 0, "old"
    if re.search(r"new|current|latest|新版|当前", s):
        return 4, "current_candidate"
    return 0, "unspecified"


def parse_version_info(doc: Dict[str, Any]) -> Dict[str, Any]:
    meta = doc.get("metadata") or {}
    explicit = doc.get("explicit_version") or meta.get("version_label") or meta.get("version") or meta.get("revision")
    candidates = [str(explicit)] if explicit else []
    candidates.extend([doc.get("name") or "", doc.get("title") or ""])
    version_label = None
    version_number: Tuple[int, ...] = (0,)
    for cand in candidates:
        m = _VERSION_RE.search(cand)
        if m:
            nums = tuple(int(x) for x in m.group(1).split("."))
            version_number = nums
            version_label = "v" + m.group(1)
            break
    if explicit and not version_label:
        s = str(explicit).strip()
        m = re.search(r"\d+(?:\.\d+)*", s)
        version_label = s if s.lower().startswith("v") else (("v" + m.group(0)) if m else s)
        if m:
            version_number = tuple(int(x) for x in m.group(0).split("."))
    date_val = None
    for cand in [doc.get("explicit_date") if doc.get("explicit_date") else None, meta.get("date"), meta.get("year"), doc.get("name"), doc.get("title")]:
        if not cand:
            continue
        m = _DATE_RE.search(str(cand))
        if m:
            date_val = f"{m.group(1)}-{m.group(2)}-{m.group(3)}"
            break
        m2 = re.search(r"((?:19|20)\d{2})", str(cand))
        if m2 and not date_val:
            date_val = f"{m2.group(1)}-01-01"
    stage_text = " ".join(str(x) for x in [explicit or "", meta.get("version_status") or "", doc.get("explicit_status") or "", doc.get("name") or ""])
    srank, stage = stage_rank(stage_text)
    return {
        "version_label": version_label or "unversioned",
        "version_number": list(version_number),
        "version_date": date_val,
        "stage": stage,
        "stage_rank": srank,
        "explicit_version": str(explicit) if explicit else None,
    }


def classify_lifecycle_status(value: Any) -> Optional[str]:
    if value is None:
        return None
    s = str(value).lower()
    if re.search(r"supersed|replac|obsolete|deprecat|archiv|withdraw|retir|old|legacy|已替代|被替代|作废|废弃|淘汰|旧版|历史", s):
        return "superseded"
    if re.search(r"draft|preprint|wip|proposed|草稿|初稿", s):
        return "draft"
    if re.search(r"current|active|latest|final|authoritative|approved|effective|published|released|正式|现行|最新|有效|定稿", s):
        return "current"
    return None


def _canonical_sort_key(d: Dict[str, Any]) -> Tuple[Any, ...]:
    status_order = {"current": 0, "unknown": 1, "draft": 2, "superseded": 3}
    status = d.get("version_status") or classify_lifecycle_status(d.get("explicit_status")) or "unknown"
    so = status_order.get(status, 2)
    vnum = tuple(d.get("version_number") or [0])
    path = str(d.get("rel_path") or "").lower()
    copy_pen = 1 if re.search(r"(copy|duplicate|\(\d+\)|\u526f\u672c)", path) else 0
    return (so, -sum(vnum), copy_pen, path.count("/"), len(path), path)


def choose_canonical(members: List[Dict[str, Any]]) -> Dict[str, Any]:
    return sorted(members, key=_canonical_sort_key)[0]


def shingle_similarity(a: str, b: str, k: int = 5, max_tokens: int = 3000) -> float:
    ta = [t for t in re.findall(r"[a-z0-9]+|[\u4e00-\u9fff]", (a or "").lower())][:max_tokens]
    tb = [t for t in re.findall(r"[a-z0-9]+|[\u4e00-\u9fff]", (b or "").lower())][:max_tokens]
    if len(ta) < k or len(tb) < k:
        return 0.0
    sa = {tuple(ta[i:i + k]) for i in range(len(ta) - k + 1)}
    sb = {tuple(tb[i:i + k]) for i in range(len(tb) - k + 1)}
    if not sa or not sb:
        return 0.0
    return len(sa & sb) / len(sa | sb)


def build_duplicates(docs: List[Dict[str, Any]]) -> Tuple[List[Dict[str, Any]], List[Dict[str, Any]]]:
    dup_groups: List[Dict[str, Any]] = []
    alias_groups: List[Dict[str, Any]] = []
    by_hash: Dict[str, List[Dict[str, Any]]] = {}
    for d in docs:
        if d.get("sha256") and int(d.get("size_bytes") or 0) > 0:
            by_hash.setdefault(d["sha256"], []).append(d)
    for h, members in sorted(by_hash.items(), key=lambda kv: kv[0]):
        if len(members) < 2:
            continue
        canonical = choose_canonical(members)
        gid = f"DUP{len(dup_groups) + 1:03d}"
        for m in members:
            if m["doc_id"] != canonical["doc_id"]:
                m["duplicate_of"] = canonical["doc_id"]
                if canonical["rel_path"] not in m.setdefault("aliases", []):
                    m["aliases"].append(canonical["rel_path"])
        g = {
            "group_id": gid,
            "kind": "exact_hash",
            "sha256": h,
            "size_bytes": int(canonical.get("size_bytes") or 0),
            "canonical_doc_id": canonical["doc_id"],
            "members": [{"doc_id": m["doc_id"], "rel_path": m["rel_path"], "version_label": m.get("version_label"), "version_status": m.get("version_status")} for m in members],
            "reason": "byte-identical files (identical SHA-256)",
            "evidence": [{"type": "sha256_equal", "value": h, "members": [m["doc_id"] for m in members]}],
        }
        dup_groups.append(g)

    # Normalised filename/title alias groups.
    alias_map: Dict[str, List[Dict[str, Any]]] = {}
    for d in docs:
        if d.get("role") in ("metadata_register", "index_or_register"):
            continue
        keys = set()
        name_key = core.norm_stem_name(d.get("name") or "")
        if name_key and len(name_key) >= 3 and name_key not in GENERIC_ALIAS_STEMS:
            keys.add(name_key)
        title_key = core.norm_stem_name(d.get("title") or "")
        if title_key and len(title_key) >= 4 and title_key not in GENERIC_ALIAS_STEMS:
            keys.add(title_key)
        for k in keys:
            alias_map.setdefault(k, []).append(d)
    for key, members in sorted(alias_map.items()):
        uniq = {m["doc_id"]: m for m in members}
        if len(uniq) < 2:
            continue
        # avoid repeating groups already exact duplicates
        ids = sorted(uniq)
        if any(set(ids) <= {m["doc_id"] for m in g["members"]} for g in dup_groups):
            continue
        gid = f"ALG{len(alias_groups) + 1:03d}"
        for m in uniq.values():
            for other in uniq.values():
                if other["doc_id"] != m["doc_id"]:
                    nm = other.get("name")
                    if nm and nm not in m.setdefault("aliases", []):
                        m["aliases"].append(nm)
        alias_groups.append({
            "group_id": gid,
            "kind": "normalized_name_or_title",
            "normalized_key": key,
            "normalized_keys": [key],
            "members": [{"doc_id": m["doc_id"], "rel_path": m["rel_path"], "name": m["name"], "version_label": m.get("version_label"), "version_status": m.get("version_status")} for m in sorted(uniq.values(), key=lambda x: x["rel_path"])],
            "reason": "filenames/titles normalise to the same key after removing copy/version markers",
        })
    # Merge alias groups that describe the same set of documents (e.g. filename + title variants).
    merged_aliases: List[Dict[str, Any]] = []
    for g in alias_groups:
        ids = {m["doc_id"] for m in g["members"]}
        placed = False
        for mg in merged_aliases:
            mids = {m["doc_id"] for m in mg["members"]}
            jac = len(ids & mids) / max(1, len(ids | mids))
            if ids == mids or jac >= 0.5:
                mm = {m["doc_id"]: m for m in mg["members"] + g["members"]}
                mg["members"] = sorted(mm.values(), key=lambda x: x["rel_path"])
                mg["normalized_keys"] = core.dedupe_preserve((mg.get("normalized_keys") or []) + (g.get("normalized_keys") or []))
                placed = True
                break
        if not placed:
            merged_aliases.append(g)
    for i, g in enumerate(merged_aliases, 1):
        g["group_id"] = f"ALG{i:03d}"
    alias_groups = merged_aliases

    # Near-duplicate content groups (do not alter version status, just report).
    readable = [d for d in docs if d.get("role") == "document" and d.get("status") == "ok" and d.get("raw_text")]
    for i in range(len(readable)):
        for j in range(i + 1, len(readable)):
            a, b = readable[i], readable[j]
            if a.get("sha256") and a.get("sha256") == b.get("sha256"):
                continue
            sim = shingle_similarity(a["raw_text"], b["raw_text"])
            a["content_similarity"] = {**(a.get("content_similarity") or {}), b["doc_id"]: round(sim, 4)}
            b["content_similarity"] = {**(b.get("content_similarity") or {}), a["doc_id"]: round(sim, 4)}
            if sim >= 0.82:
                gid = f"DUP{len(dup_groups) + 1:03d}"
                canonical = choose_canonical([a, b])
                dup_groups.append({
                    "group_id": gid,
                    "kind": "near_duplicate",
                    "canonical_doc_id": canonical["doc_id"],
                    "members": [{"doc_id": a["doc_id"], "rel_path": a["rel_path"]}, {"doc_id": b["doc_id"], "rel_path": b["rel_path"]}],
                    "similarity": round(sim, 4),
                    "reason": "high token 5-shingle Jaccard similarity (>=0.82); not byte-identical",
                })
    return dup_groups, alias_groups


def find_doc_mentions_in_text(text: str, docs: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    mentions: List[Dict[str, Any]] = []
    if not text:
        return mentions
    for d in docs:
        if d.get("role") != "document":
            continue
        cands = []
        for k in ("name", "stem", "title"):
            v = d.get(k)
            if isinstance(v, str) and len(v.strip()) >= 3:
                cands.append(v.strip())
        for a in d.get("aliases", []) or []:
            if isinstance(a, str) and len(a.strip()) >= 3:
                cands.append(a.strip())
        seen_c = set()
        for cand in cands:
            # split into alnum/CJK runs and allow flexible separators between them
            runs = re.findall(r"[A-Za-z0-9]+|[\u4e00-\u9fff]+", cand)
            if not runs:
                continue
            if sum(len(r) for r in runs) < 3:
                continue
            pat = r"(?<![A-Za-z0-9])" + r"[\s._\-]*".join(re.escape(r) for r in runs) + r"(?![A-Za-z0-9])"
            for m in re.finditer(pat, text, re.I):
                key = (m.start(), m.end(), d["doc_id"])
                if key in seen_c:
                    continue
                seen_c.add(key)
                mentions.append({"doc_id": d["doc_id"], "start": m.start(), "end": m.end(), "matched": m.group(0)})
    # remove overlaps, keep longest
    mentions.sort(key=lambda x: (x["start"], -(x["end"] - x["start"])))
    cleaned: List[Dict[str, Any]] = []
    for m in mentions:
        if any(not (m["end"] <= c["start"] or m["start"] >= c["end"]) for c in cleaned):
            continue
        cleaned.append(m)
    cleaned.sort(key=lambda x: x["start"])
    return cleaned


def _evidence_from_para(doc: Dict[str, Any], para: Dict[str, Any], quote: str) -> Dict[str, Any]:
    parts = []
    if para.get("page") is not None:
        parts.append(f"p.{para['page']}")
    if para.get("section"):
        parts.append(str(para["section"]))
    parts.append(f"para {para.get('paragraph_index')}")
    return {
        "doc_id": doc["doc_id"],
        "rel_path": doc.get("rel_path"),
        "sha256": doc.get("sha256"),
        "locator": " | ".join(parts) or f"para {para.get('paragraph_index')}",
        "quote": core.norm_ws(quote),
        "page": para.get("page"),
        "section": para.get("section"),
        "paragraph": para.get("paragraph_index"),
    }


_STATUS_PATTERNS = [
    ("superseded", r"\b(?:supersed\w*|replac\w*|obsolete|deprecat\w*|archived?|withdraw\w*|retir\w*|legacy)\b|\u5df2\u66ff\u4ee3|\u88ab\u66ff\u4ee3|\u4f5c\u5e9f|\u5e9f\u5f03|\u65e7\u7248"),
    ("draft", r"\b(?:draft|preprint)\b|\u8349\u7a3f|\u521d\u7a3f"),
    ("current", r"\b(?:current|latest|active|authoritative|effective|final|published|released|approved)\b|\u73b0\u884c|\u6700\u65b0|\u6709\u6548|\u6b63\u5f0f|\u7ec8\u7a3f"),
]
_REL_PATTERN = r"\b(?:supersedes?|superseded\s+by|replaces?|replaced\s+by)\b|\u66ff\u4ee3|\u53d6\u4ee3"
_PASSIVE_PATTERN = r"\b(?:is|are|was|were|been|be)\s+(?:supersed\w*|replac\w*)\s+by\b|\u88ab.{0,30}(?:\u66ff\u4ee3|\u53d6\u4ee3)|\u7531.{0,30}(?:\u66ff\u4ee3|\u53d6\u4ee3)"
_NOTE_NAME_RE = re.compile(r"(?i)(version|changelog|release|history|readme|admin|note|\u7ba1\u7406|\u7248\u672c|\u4fee\u8ba2|\u53d8\u66f4|\u8bf4\u660e|\u516c\u544a)")


def _mask_spans(text: str, spans: List[Tuple[int, int]]) -> str:
    chars = list(text)
    for s, e in spans:
        for i in range(max(0, s), min(len(chars), e)):
            chars[i] = " "
    return "".join(chars)


def _is_negated(text: str, pos: int) -> bool:
    ctx = text[max(0, pos - 16):pos]
    return bool(re.search(r"(?i)(?:\bnot|\bno|\bnever)\s*$|\u975e|\u672a|\u4e0d", ctx))


def build_versions(docs: List[Dict[str, Any]]) -> Dict[str, Any]:
    """Infer lifecycle status, alias/version groups, and explicit + inferred edges."""
    document_docs = [d for d in docs if d.get("role") == "document"]
    active_docs = [d for d in document_docs if d.get("status") == "ok"]
    all_by_id = {d["doc_id"]: d for d in docs}
    uncertainties: List[Dict[str, Any]] = []
    explicit_edges: List[Dict[str, Any]] = []
    status_assignments: Dict[str, List[Dict[str, Any]]] = {}

    for d in document_docs:
        d.update(parse_version_info(d))
        d.setdefault("status_evidence", [])
        if d.get("status") != "ok":
            d["version_status"] = classify_lifecycle_status(d.get("explicit_status")) or "unknown"
            d["version_confidence"] = "unavailable"
            d["version_group"] = None
            if d.get("status") in ("permission_restricted", "permission_denied", "unreadable"):
                uncertainties.append({"kind": "version_status_unreadable", "doc_id": d["doc_id"], "rel_path": d.get("rel_path"), "reason": d.get("extraction_reason") or d.get("status")})
            continue
        explicit_status = classify_lifecycle_status(d.get("explicit_status")) or classify_lifecycle_status((d.get("metadata") or {}).get("version_status"))
        if explicit_status:
            d["version_status"] = explicit_status
            d["version_confidence"] = "explicit_metadata"
            d["status_evidence"].append({"source": "metadata_record", "value": d.get("explicit_status") or (d.get("metadata") or {}).get("version_status"), "method": "explicit_status_field"})
        else:
            d["version_status"] = "unknown"
            d["version_confidence"] = "unknown"

    parent: Dict[str, str] = {d["doc_id"]: d["doc_id"] for d in active_docs}

    def find(x: str) -> str:
        while parent[x] != x:
            parent[x] = parent[parent[x]]
            x = parent[x]
        return x

    def union(a: str, b: str) -> None:
        if a not in parent or b not in parent:
            return
        ra, rb = find(a), find(b)
        if ra != rb:
            parent[rb] = ra

    # Exact duplicate groups: canonical member is inherited by aliases.
    by_hash: Dict[str, List[Dict[str, Any]]] = {}
    for d in active_docs:
        if d.get("sha256"):
            by_hash.setdefault(d["sha256"], []).append(d)
    for h, members in by_hash.items():
        if len(members) < 2:
            continue
        canonical = choose_canonical(members)
        canonical.pop("duplicate_of", None)
        for m in members:
            union(canonical["doc_id"], m["doc_id"])
            if m["doc_id"] != canonical["doc_id"]:
                m["duplicate_of"] = canonical["doc_id"]
                m["duplicate_of_reason"] = "byte-identical SHA-256"

    by_stem: Dict[str, List[str]] = {}
    by_group: Dict[str, List[str]] = {}
    for d in active_docs:
        st = core.norm_stem_name(d.get("name") or "")
        if st and len(st) >= 4 and st not in GENERIC_ALIAS_STEMS:
            by_stem.setdefault(st, []).append(d["doc_id"])
        if d.get("explicit_group"):
            by_group.setdefault(str(d["explicit_group"]), []).append(d["doc_id"])
    for ids in list(by_stem.values()) + list(by_group.values()):
        for i in range(1, len(ids)):
            union(ids[0], ids[i])

    def resolve_refs(doc: Dict[str, Any], refs: Sequence[Any]) -> List[Dict[str, Any]]:
        out = []
        for ref in refs:
            ms = core.match_doc_by_reference(ref, active_docs)
            if ms:
                out.append(ms[0][1])
            else:
                uncertainties.append({"kind": "unresolved_version_reference", "doc_id": doc["doc_id"], "reference": ref, "reason": "referenced document not found among readable documents"})
        return out

    for d in active_docs:
        for target in resolve_refs(d, d.get("supersedes_refs") or []):
            union(d["doc_id"], target["doc_id"])
            ev = {"doc_id": d["doc_id"], "rel_path": d.get("rel_path"), "method": "metadata_supersedes", "quote": f"{d['doc_id']} supersedes {target['doc_id']}"}
            explicit_edges.append({"from": d["doc_id"], "to": target["doc_id"], "relation": "supersedes", "explicit": True, "evidence": [ev]})
            status_assignments.setdefault(d["doc_id"], []).append({"status": "current", "evidence": ev})
            status_assignments.setdefault(target["doc_id"], []).append({"status": "superseded", "evidence": ev})
        for replacer in resolve_refs(d, d.get("superseded_by_refs") or []):
            union(d["doc_id"], replacer["doc_id"])
            ev = {"doc_id": d["doc_id"], "rel_path": d.get("rel_path"), "method": "metadata_superseded_by", "quote": f"{d['doc_id']} superseded by {replacer['doc_id']}"}
            explicit_edges.append({"from": replacer["doc_id"], "to": d["doc_id"], "relation": "supersedes", "explicit": True, "evidence": [ev]})
            status_assignments.setdefault(replacer["doc_id"], []).append({"status": "current", "evidence": ev})
            status_assignments.setdefault(d["doc_id"], []).append({"status": "superseded", "evidence": ev})

    # Parse administrative notes and explicit supersedes/replaces statements.
    note_ids = {d["doc_id"] for d in docs if d.get("status") == "ok" and (d.get("role") == "administrative_note" or _NOTE_NAME_RE.search(d.get("name") or ""))}
    for nd in docs:
        if nd.get("status") != "ok":
            continue
        is_note = nd["doc_id"] in note_ids
        for para in nd.get("paragraphs", []):
            text = para.get("text") or ""
            if not text or len(text) < 6:
                continue
            segs = [s[0] for s in core.split_sentences(text)] or [text]
            for seg in segs:
                low = seg.lower()
                mentions = find_doc_mentions_in_text(seg, active_docs)
                if not mentions:
                    continue
                spans = [(m["start"], m["end"]) for m in mentions]
                masked = _mask_spans(low, spans)
                rel_matches = [rm for rm in re.finditer(_REL_PATTERN, masked, re.I) if not _is_negated(masked, rm.start())]
                mdocs = [all_by_id[m["doc_id"]] for m in mentions]
                seen_doc_ids = set()
                unique_mdocs = []
                for _md in mdocs:
                    if _md["doc_id"] not in seen_doc_ids:
                        seen_doc_ids.add(_md["doc_id"])
                        unique_mdocs.append(_md)
                ev = _evidence_from_para(nd, para, seg)
                if len(unique_mdocs) >= 2 and rel_matches:
                    passive = bool(re.search(_PASSIVE_PATTERN, masked, re.I))
                    if passive:
                        target, replacer = unique_mdocs[0], unique_mdocs[1]
                    else:
                        replacer, target = unique_mdocs[0], unique_mdocs[1]
                    explicit_edges.append({"from": replacer["doc_id"], "to": target["doc_id"], "relation": "supersedes", "explicit": True, "evidence": [ev]})
                    status_assignments.setdefault(replacer["doc_id"], []).append({"status": "current", "evidence": ev})
                    status_assignments.setdefault(target["doc_id"], []).append({"status": "superseded", "evidence": ev})
                    union(replacer["doc_id"], target["doc_id"])
                elif len(unique_mdocs) == 1 and rel_matches:
                    target = unique_mdocs[0]
                    self_ref = bool(re.search(r"(?i)(this|the present|the current)\s+(document|file|version|protocol|report|revision|release)\b|\u672c\u6587\u6863|\u672c\u7248\u672c|\u672c\u6587", seg))
                    versioned_doc = nd.get("version_label") not in (None, "", "unversioned")
                    if target["doc_id"] != nd["doc_id"] and (self_ref or versioned_doc):
                        explicit_edges.append({"from": nd["doc_id"], "to": target["doc_id"], "relation": "supersedes", "explicit": True, "evidence": [ev]})
                        status_assignments.setdefault(nd["doc_id"], []).append({"status": "current", "evidence": ev})
                        status_assignments.setdefault(target["doc_id"], []).append({"status": "superseded", "evidence": ev})
                        union(nd["doc_id"], target["doc_id"])
                elif is_note:
                    for m in mentions:
                        matched_status = None
                        for st_name, pat in _STATUS_PATTERNS:
                            for km in re.finditer(pat, masked, re.I):
                                if _is_negated(masked, km.start()):
                                    continue
                                if abs(km.start() - m["start"]) <= 120:
                                    matched_status = st_name
                                    break
                            if matched_status:
                                break
                        if matched_status:
                            status_assignments.setdefault(m["doc_id"], []).append({"status": matched_status, "evidence": ev})
                if is_note and re.search(r"(?i)\balias\b|also known as|\baka\b|\u522b\u540d|\u53c8\u79f0|\u4e5f\u79f0\u4e3a", seg) and len(mdocs) >= 2:
                    for m in mentions[1:]:
                        target_doc = all_by_id[m["doc_id"]]
                        if len(m["matched"]) >= 3 and m["matched"] not in target_doc.setdefault("aliases", []):
                            target_doc["aliases"].append(m["matched"])

    # Apply explicit status assignments.
    for did, assigns in status_assignments.items():
        d = all_by_id[did]
        statuses = [a["status"] for a in assigns]
        if "superseded" in statuses:
            final = "superseded"
        elif "draft" in statuses:
            final = "draft"
        elif "current" in statuses:
            final = "current"
        else:
            continue
        d["version_status"] = final
        d["version_confidence"] = "explicit_note_or_metadata"
        d.setdefault("status_evidence", []).extend(a["evidence"] for a in assigns if a["status"] == final)

    # Build final groups over readable documents only.
    groups_map: Dict[str, List[Dict[str, Any]]] = {}
    for d in active_docs:
        groups_map.setdefault(find(d["doc_id"]), []).append(d)
    groups: List[Dict[str, Any]] = []
    all_edges: List[Dict[str, Any]] = []
    explicit_edge_keys = set()
    for e in explicit_edges:
        key = (e["from"], e["to"], e["relation"])
        if key not in explicit_edge_keys:
            explicit_edge_keys.add(key)
            all_edges.append(e)

    for root, members in sorted(groups_map.items(), key=lambda kv: min(m["rel_path"] for m in kv[1])):
        gid = f"VG{len(groups) + 1:03d}"
        members_sorted = sorted(members, key=lambda d: (tuple(d.get("version_number") or [0]), d.get("version_date") or "", d.get("stage_rank") or 0, d.get("modified_time") or "", d.get("rel_path") or ""))
        member_ids = {m["doc_id"] for m in members_sorted}
        reps = [m for m in members_sorted if not (m.get("duplicate_of") and m.get("duplicate_of") in member_ids)]
        if not reps:
            reps = members_sorted[:1]
        for d in members_sorted:
            d["version_group"] = gid
        explicit_targets = {e["to"] for e in explicit_edges if e["from"] in member_ids}
        current_members = [d for d in reps if d.get("version_status") == "current"]
        if not current_members:
            candidates = [d for d in reps if d.get("version_status") != "superseded"]
            chosen = candidates[-1] if candidates else reps[-1]
            chosen["version_status"] = "current"
            chosen["version_confidence"] = "inferred_most_recent"
            chosen.setdefault("status_evidence", []).append({
                "method": "inferred_most_recent", "value": chosen.get("version_label"),
                "reason": "no explicit current/superseded designation; highest version/date selected (requires review)",
            })
            uncertainties.append({
                "kind": "inferred_current_version", "group_id": gid, "selected_doc_id": chosen["doc_id"],
                "reason": "No explicit administrative designation; selected highest version/date heuristically.",
                "candidates": [d["doc_id"] for d in candidates],
            })
            current_members = [chosen]
        elif len(current_members) > 1:
            uncertainties.append({
                "kind": "multiple_current_versions", "group_id": gid,
                "doc_ids": [d["doc_id"] for d in current_members],
                "reason": "More than one document in this version group is marked current; conflict not silently resolved.",
            })
        for d in reps:
            if d.get("version_status") in ("unknown", None):
                if d["doc_id"] in explicit_targets or (len(reps) > 1 and current_members):
                    d["version_status"] = "superseded"
                    d["version_confidence"] = "inferred_from_group_current"
                    d.setdefault("status_evidence", []).append({"method": "inferred_from_group_current", "reason": f"group {gid} has a current version"})
                elif len(reps) == 1:
                    d["version_status"] = "current"
                    d["version_confidence"] = "inferred_single_document"
                    d.setdefault("status_evidence", []).append({"method": "inferred_single_document", "reason": "only readable document for this identity"})
        # exact duplicate copies inherit canonical version status and never create version-order edges
        for d in members_sorted:
            dup_of = d.get("duplicate_of")
            if dup_of and dup_of in all_by_id:
                canon = all_by_id[dup_of]
                for fld in ("version_label", "version_number", "version_date", "stage", "stage_rank", "version_status", "version_confidence"):
                    if canon.get(fld) not in (None, "", []):
                        d[fld] = canon.get(fld)
                d["status_evidence"] = list(canon.get("status_evidence") or []) + [{
                    "method": "exact_duplicate_alias", "of": canon["doc_id"],
                    "reason": "byte-identical SHA-256; alias inherits canonical version status",
                }]
        # infer consecutive version order edges only between distinct representatives
        for prev, nxt in zip(reps, reps[1:]):
            if (nxt["doc_id"], prev["doc_id"], "supersedes") in explicit_edge_keys:
                continue
            if prev.get("version_status") == "superseded" or nxt.get("version_status") == "current":
                ev = {"doc_id": nxt["doc_id"], "rel_path": nxt.get("rel_path"), "method": "inferred_version_order", "quote": f"{nxt.get('version_label')} ({nxt.get('version_date') or 'no date'}) later than {prev.get('version_label')} ({prev.get('version_date') or 'no date'})"}
                all_edges.append({"from": nxt["doc_id"], "to": prev["doc_id"], "relation": "supersedes", "explicit": False, "evidence": [ev]})
        groups.append({
            "group_id": gid, "single_member": len(reps) == 1,
            "identity_keys": sorted({core.norm_stem_name(m.get("name") or "") for m in members_sorted if core.norm_stem_name(m.get("name") or "")}),
            "current_doc_id": next((d["doc_id"] for d in reps if d.get("version_status") == "current"), None),
            "current_doc_ids": [d["doc_id"] for d in reps if d.get("version_status") == "current"],
            "members": [{
                "doc_id": d["doc_id"], "rel_path": d.get("rel_path"), "name": d.get("name"),
                "version_label": d.get("version_label"), "version_number": d.get("version_number"),
                "version_date": d.get("version_date"), "stage": d.get("stage"),
                "version_status": d.get("version_status"), "version_confidence": d.get("version_confidence"),
                "sha256": d.get("sha256"), "readable": d.get("readable"),
                "duplicate_of": d.get("duplicate_of"),
                "status_evidence": d.get("status_evidence", []),
            } for d in members_sorted],
        })

    current_docs = [d["doc_id"] for d in active_docs if d.get("version_status") == "current"]
    superseded_docs = [d["doc_id"] for d in active_docs if d.get("version_status") == "superseded"]
    draft_docs = [d["doc_id"] for d in active_docs if d.get("version_status") == "draft"]
    unknown_docs = [d["doc_id"] for d in document_docs if d.get("version_status") in (None, "unknown")]
    return {
        "groups": groups, "edges": all_edges,
        "current_documents": current_docs, "superseded_documents": superseded_docs,
        "draft_documents": draft_docs, "unknown_documents": unknown_docs,
        "ungrouped_unreadable": [{"doc_id": d["doc_id"], "rel_path": d.get("rel_path"), "status": d.get("status")} for d in document_docs if d.get("status") != "ok"],
        "uncertainties": uncertainties,
    }

# ---------------------------------------------------------------------------
# Chunking and SQLite index
# ---------------------------------------------------------------------------

def make_locator(doc: Dict[str, Any], para: Dict[str, Any]) -> str:
    parts = [doc.get("rel_path") or doc.get("name") or doc["doc_id"], "::"]
    if para.get("page") is not None:
        parts.append(f"p.{para['page']}")
    if para.get("section"):
        parts.append(str(para["section"]))
    parts.append(f"¶{para.get('paragraph_index', 0)}")
    if para.get("line_start") is not None:
        ls, le = para.get("line_start"), para.get("line_end")
        parts.append(f"L{ls}" if ls == le else f"L{ls}-{le}")
    return " ".join(parts)


def authority_score_for(doc: Dict[str, Any]) -> float:
    if doc.get("role") in ("administrative_note", "metadata_register"):
        return 0.85
    vs = doc.get("version_status")
    return {"current": 1.0, "draft": 0.35, "superseded": -0.6, "unknown": 0.3}.get(vs, 0.3)


def chunk_document(doc: Dict[str, Any], paragraphs: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    chunks: List[Dict[str, Any]] = []
    for para in paragraphs or []:
        text = (para.get("text") or "").strip()
        if not text:
            continue
        parts: List[Tuple[str, Dict[str, Any]]] = []
        if len(text) <= 1600:
            parts.append((text, para))
        else:
            for sent, s0, s1 in core.split_sentences(text):
                parts.append((sent, para))
            # regroup sentences into <= 1200-char subchunks
            grouped: List[Tuple[str, Dict[str, Any]]] = []
            buf: List[str] = []
            blen = 0
            for sent, _ in parts:
                if buf and blen + len(sent) > 1200:
                    grouped.append((" ".join(buf), para))
                    buf, blen = [], 0
                buf.append(sent); blen += len(sent) + 1
            if buf:
                grouped.append((" ".join(buf), para))
            parts = grouped
        for sub_idx, (ctext, p) in enumerate(parts, 1):
            locator = make_locator(doc, p)
            if len(parts) > 1:
                locator += f" part {sub_idx}"
            ctx_parts = [ctext, p.get("section") or "", doc.get("title") or ""]
            toks = tokenize(" ".join(x for x in ctx_parts if x), query=False, expand=False)
            chunks.append({
                "chunk_id": f"{doc['doc_id']}::P{p.get('paragraph_index', 0)}::C{sub_idx}",
                "doc_id": doc["doc_id"],
                "rel_path": doc.get("rel_path"),
                "sha256": doc.get("sha256"),
                "file_type": doc.get("file_type"),
                "role": doc.get("role"),
                "version_label": doc.get("version_label"),
                "version_status": doc.get("version_status"),
                "section": p.get("section") or "",
                "paragraph_no": p.get("paragraph_index"),
                "page": p.get("page"),
                "line_start": p.get("line_start"),
                "line_end": p.get("line_end"),
                "char_start": p.get("char_start"),
                "char_end": p.get("char_end"),
                "locator": locator,
                "kind": p.get("kind") or "paragraph",
                "text": ctext,
                "norm_text": core.norm_text(ctext),
                "tokens": toks,
                "is_restricted": 0,
                "authority_score": authority_score_for(doc),
            })
    return chunks



def build_derived_chunks(
    docs: List[Dict[str, Any]],
    versions: Dict[str, Any],
    duplicates: List[Dict[str, Any]],
    alias_groups: List[Dict[str, Any]],
    index_audit: Dict[str, Any],
    recovery: Optional[Any] = None,
) -> List[Dict[str, Any]]:
    """Machine-derived metadata/version/permission records, kept separate from verbatim text."""
    derived: List[Dict[str, Any]] = []
    by_id = {d["doc_id"]: d for d in docs}
    by_rel = {str(d.get("rel_path")): d for d in docs}

    def make(doc: Dict[str, Any], text: str, kind: str, locator: str, authority: float = 0.55) -> Dict[str, Any]:
        toks = tokenize(text, query=False, expand=False)
        return {
            "chunk_id": f"{doc['doc_id']}::DERIVED::{len(derived) + 1:04d}",
            "doc_id": doc["doc_id"], "rel_path": doc.get("rel_path"), "sha256": doc.get("sha256"),
            "file_type": doc.get("file_type"), "role": doc.get("role"),
            "version_label": doc.get("version_label"), "version_status": doc.get("version_status"),
            "section": "structured library metadata", "paragraph_no": None, "page": None,
            "line_start": None, "line_end": None, "char_start": None, "char_end": None,
            "locator": locator, "kind": kind, "text": text, "norm_text": core.norm_text(text),
            "tokens": toks, "is_restricted": 0 if doc.get("readable") else 1,
            "authority_score": authority, "derived": True,
        }

    for d in docs:
        perms = d.get("permissions") or {}
        aliases = ", ".join(str(a) for a in (d.get("aliases") or [])[:12]) or "none"
        access = perms.get("access_class")
        mode = perms.get("mode_octal")
        if d.get("readable") and d.get("status") == "ok":
            text = (
                f"Structured library record for file {d.get('rel_path')} (doc_id {d['doc_id']}): "
                f"title {d.get('title')}, version {d.get('version_label') or 'unversioned'}, "
                f"version_status {d.get('version_status') or 'unknown'}, duplicate_of {d.get('duplicate_of') or 'none'}, "
                f"sha256 {d.get('sha256') or 'unavailable'}, size {d.get('size_bytes')} bytes, "
                f"file_type {d.get('file_type')}, role {d.get('role')}, permissions {access}, readable true, "
                f"aliases {aliases}."
            )
            kind = "derived_metadata"
            authority = 0.50
        else:
            text = (
                f"Access record for file {d.get('rel_path')} (doc_id {d['doc_id']}): status {d.get('status')}, "
                f"permissions {access}, access_class {access}, mode {mode}, readable false, restricted true, "
                f"reason {d.get('extraction_reason') or d.get('status')}, content not read or bypassed."
            )
            kind = "derived_permission"
            authority = 0.45
        loc = f"{d.get('rel_path')} :: structured library record (file metadata, hash, permission and version status, derived)"
        derived.append(make(d, text, kind, loc, authority))

    for g in duplicates or []:
        canon_id = g.get("canonical_doc_id")
        if not canon_id or canon_id not in by_id:
            continue
        canon = by_id[canon_id]
        member_text = ", ".join(f"{m.get('doc_id')} {m.get('rel_path')}" for m in (g.get("members") or []))
        text = (
            f"Duplicate group {g.get('group_id')} kind {g.get('kind')} contains files {member_text}: "
            f"canonical document is {canon.get('rel_path')} (doc_id {canon_id}), "
            f"shared sha256 {g.get('sha256') or 'not applicable'}, similarity {g.get('similarity') if g.get('similarity') is not None else 'not applicable'}, "
            f"reason {g.get('reason')}."
        )
        loc = f"{canon.get('rel_path')} :: duplicate group {g.get('group_id')} (derived from SHA-256/content comparison)"
        derived.append(make(canon, text, "derived_duplicate", loc, 0.60))

    for g in versions.get("groups") or []:
        if g.get("single_member"):
            continue
        anchor_id = g.get("current_doc_id") or (g.get("members") or [{}])[0].get("doc_id")
        anchor = by_id.get(anchor_id)
        if anchor is None:
            continue
        member_text = ", ".join(
            f"{m.get('doc_id')} {m.get('rel_path')} [{m.get('version_label')}, {m.get('version_status')}"
            + (f", duplicate_of {m.get('duplicate_of')}" if m.get("duplicate_of") else "") + "]"
            for m in (g.get("members") or [])
        )
        edge_texts = []
        member_ids = {m.get("doc_id") for m in (g.get("members") or [])}
        for e in versions.get("edges") or []:
            if e.get("from") in member_ids and e.get("to") in member_ids:
                edge_texts.append(f"{e.get('from')} supersedes {e.get('to')} ({'explicit' if e.get('explicit') else 'inferred'})")
        text = (
            f"Version group {g.get('group_id')} for title {anchor.get('title')}: current document is {anchor.get('rel_path')} (doc_id {anchor_id}), "
            f"member files are {member_text}, relationships are {', '.join(edge_texts) if edge_texts else 'none recorded'}."
        )
        loc = f"{anchor.get('rel_path')} :: version group {g.get('group_id')} (derived from version notes/metadata/filename markers)"
        derived.append(make(anchor, text, "derived_version", loc, 0.65))

    for g in alias_groups or []:
        members = g.get("members") or []
        if not members:
            continue
        anchor = by_id.get(members[0].get("doc_id"))
        if anchor is None:
            continue
        keys = ", ".join(g.get("normalized_keys") or [g.get("normalized_key") or ""])
        member_text = ", ".join(f"{m.get('doc_id')} {m.get('rel_path')}" for m in members)
        text = f"Alias group {g.get('group_id')} links files {member_text} as aliases via normalized keys {keys}, reason {g.get('reason')}."
        loc = f"{anchor.get('rel_path')} :: alias group {g.get('group_id')} (derived from normalized names/titles)"
        derived.append(make(anchor, text, "derived_alias", loc, 0.55))

    # Global inventory and access summaries attached to the first document.
    if docs:
        first = docs[0]
        file_list = ", ".join(f"{d['doc_id']} {d.get('rel_path')}" for d in docs[:30])
        nonzero = [d for d in docs if not (d.get("readable") and d.get("status") == "ok")]
        inv_text = (
            f"Library inventory summary: the library contains {len(docs)} total files, "
            f"{sum(1 for d in docs if d.get('readable') and d.get('status') == 'ok')} readable files and {len(nonzero)} non-readable or abnormal files, "
            f"files are {file_list}."
        )
        derived.append(make(first, inv_text, "derived_inventory", f"inventory summary for {len(docs)} files (derived)", 0.62))
        access_parts = ", ".join(f"{d['doc_id']} {d.get('rel_path')} [{((d.get('permissions') or {}).get('access_class'))}, status {d.get('status')}]" for d in nonzero) or "none"
        acc_text = (
            f"Access and permissions summary for the library: {len(docs)} total files, "
            f"{sum(1 for d in docs if d.get('readable') and d.get('status') == 'ok')} readable files, "
            f"{len(nonzero)} restricted unreadable or abnormal files; permissions and access details for restricted or problematic files are {access_parts}."
        )
        derived.append(make(first, acc_text, "derived_permission", f"access and permissions summary for {len(docs)} files (derived)", 0.62))

    for issue in (index_audit or {}).get("issues") or []:
        source = issue.get("source")
        d = by_rel.get(str(source))
        if d is None:
            continue
        text = f"Index audit for register file {source}: issue {issue.get('kind')}, detail {issue.get('detail')}, resolution original backed up and search index rebuilt from readable source documents."
        loc = f"{source} :: register/index audit (derived)"
        derived.append(make(d, text, "derived_index", loc, 0.55))
    audit = index_audit or {}
    regs = audit.get("registers_checked") or []
    sqls = audit.get("sqlite_files") or []
    backs = audit.get("backups") or []
    issues = audit.get("issues") or []
    if docs and (regs or sqls or backs):
        anchor = docs[0]
        if regs:
            anchor = by_rel.get(str(regs[0].get("source")), anchor)
        checked = ", ".join(str(r.get("source")) for r in regs[:10]) or "none"
        rebuilt = ", ".join(str(x.get("rel_path")) for x in sqls[:10]) or "none"
        text = (
            f"Index audit and recovery summary: performed audit on existing register file(s) ({checked}) and existing binary index file(s) ({rebuilt}); "
            f"checked {len(regs)} register(s) and {len(sqls)} binary index file(s); original register/index copies backed up: {len(backs)}; issues found: {len(issues)}; "
            f"recovery actions: backed up original registers and rebuilt a fresh SQLite search index from the currently readable source documents; "
            f"audit and recovery details are recorded in recovery_log.json and operations_log.jsonl."
        )
        loc = f"{anchor.get('rel_path')} :: index audit summary (derived)"
        derived.append(make(anchor, text, "derived_index", loc, 0.58))
    actions = []
    if isinstance(recovery, dict):
        actions = recovery.get("actions") or []
    elif isinstance(recovery, list):
        actions = recovery
    if docs and actions:
        parts = []
        for a in actions[:30]:
            if not isinstance(a, dict):
                continue
            parts.append(
                f"{a.get('action')} target {a.get('target')} outcome {a.get('outcome')}"
                + (f" reason {a.get('reason')}" if a.get("reason") else "")
            )
        if parts:
            anchor = docs[0]
            text = f"Recovery actions summary: {len(actions)} action(s) recorded: " + "; ".join(parts) + "."
            loc = f"{anchor.get('rel_path')} :: recovery actions summary (derived)"
            derived.append(make(anchor, text, "derived_recovery", loc, 0.56))
    return derived

def build_sqlite(db_path: Path, case_id: str, docs: List[Dict[str, Any]], chunks: List[Dict[str, Any]], meta: Dict[str, Any]) -> Dict[str, Any]:
    db_path.parent.mkdir(parents=True, exist_ok=True)
    if db_path.exists():
        db_path.unlink()
    con = sqlite3.connect(str(db_path))
    fts5_ok = False
    try:
        cur = con.cursor()
        cur.executescript("""
        CREATE TABLE meta(key TEXT PRIMARY KEY, value TEXT);
        CREATE TABLE documents(
            doc_id TEXT PRIMARY KEY, rel_path TEXT, name TEXT, role TEXT, file_type TEXT,
            status TEXT, readable INTEGER, sha256 TEXT, size_bytes INTEGER,
            version_label TEXT, version_status TEXT, version_group TEXT, duplicate_of TEXT, title TEXT,
            permissions_json TEXT, aliases_json TEXT, metadata_json TEXT
        );
        CREATE TABLE chunks(
            chunk_id TEXT PRIMARY KEY, doc_id TEXT, rel_path TEXT, sha256 TEXT,
            file_type TEXT, role TEXT, version_label TEXT, version_status TEXT,
            section TEXT, paragraph_no INTEGER, page INTEGER, line_start INTEGER,
            line_end INTEGER, char_start INTEGER, char_end INTEGER, locator TEXT,
            kind TEXT, text TEXT, norm_text TEXT, tokens_json TEXT,
            is_restricted INTEGER, authority_score REAL
        );
        CREATE INDEX idx_chunks_doc ON chunks(doc_id);
        CREATE INDEX idx_chunks_version ON chunks(version_status);
        """)
        try:
            cur.execute("CREATE VIRTUAL TABLE chunks_fts USING fts5(chunk_id UNINDEXED, doc_id UNINDEXED, rel_path, section, text, tokenize='unicode61')")
            fts5_ok = True
        except sqlite3.OperationalError:
            fts5_ok = False
        for key, val in meta.items():
            cur.execute("INSERT OR REPLACE INTO meta(key, value) VALUES(?,?)", (str(key), json.dumps(val, ensure_ascii=False)))
        cur.execute("INSERT OR REPLACE INTO meta(key, value) VALUES(?,?)", ("case_id", json.dumps(case_id, ensure_ascii=False)))
        for d in docs:
            cur.execute("""
            INSERT OR REPLACE INTO documents(doc_id, rel_path, name, role, file_type, status, readable, sha256, size_bytes,
                version_label, version_status, version_group, duplicate_of, title, permissions_json, aliases_json, metadata_json)
            VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
            """, (
                d["doc_id"], d.get("rel_path"), d.get("name"), d.get("role"), d.get("file_type"),
                d.get("status"), 1 if d.get("readable") else 0, d.get("sha256"), d.get("size_bytes"),
                d.get("version_label"), d.get("version_status"), d.get("version_group"), d.get("duplicate_of"), d.get("title"),
                json.dumps(d.get("permissions") or {}, ensure_ascii=False),
                json.dumps(d.get("aliases") or [], ensure_ascii=False),
                json.dumps(d.get("metadata") or {}, ensure_ascii=False),
            ))
        for c in chunks:
            cur.execute("""
            INSERT OR REPLACE INTO chunks(chunk_id, doc_id, rel_path, sha256, file_type, role, version_label, version_status,
                section, paragraph_no, page, line_start, line_end, char_start, char_end, locator, kind,
                text, norm_text, tokens_json, is_restricted, authority_score)
            VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
            """, (
                c["chunk_id"], c["doc_id"], c.get("rel_path"), c.get("sha256"), c.get("file_type"), c.get("role"),
                c.get("version_label"), c.get("version_status"), c.get("section"), c.get("paragraph_no"), c.get("page"),
                c.get("line_start"), c.get("line_end"), c.get("char_start"), c.get("char_end"), c.get("locator"), c.get("kind"),
                c.get("text"), c.get("norm_text"), json.dumps(c.get("tokens") or [], ensure_ascii=False),
                c.get("is_restricted", 0), c.get("authority_score", 0.0),
            ))
            if fts5_ok:
                try:
                    cur.execute("INSERT INTO chunks_fts(chunk_id, doc_id, rel_path, section, text) VALUES(?,?,?,?,?)",
                                (c["chunk_id"], c["doc_id"], c.get("rel_path") or "", c.get("section") or "", c.get("text") or ""))
                except sqlite3.OperationalError:
                    pass
        con.commit()
    finally:
        con.close()
    return {"db_path": str(db_path), "documents": len(docs), "chunks": len(chunks), "fts5": fts5_ok}


def load_index(db_path: Path) -> Tuple[Dict[str, Dict[str, Any]], List[Dict[str, Any]]]:
    con = sqlite3.connect(str(db_path))
    con.row_factory = sqlite3.Row
    try:
        docs: Dict[str, Dict[str, Any]] = {}
        for row in con.execute("SELECT * FROM documents"):
            d = dict(row)
            d["permissions"] = json.loads(d.pop("permissions_json") or "{}")
            d["aliases"] = json.loads(d.pop("aliases_json") or "[]")
            d["metadata"] = json.loads(d.pop("metadata_json") or "{}")
            docs[d["doc_id"]] = d
        chunks: List[Dict[str, Any]] = []
        for row in con.execute("SELECT * FROM chunks"):
            c = dict(row)
            c["tokens"] = json.loads(c.pop("tokens_json") or "[]")
            chunks.append(c)
        return docs, chunks
    finally:
        con.close()


# ---------------------------------------------------------------------------
# Retrieval
# ---------------------------------------------------------------------------

def _doc_metadata_text(d: Dict[str, Any]) -> str:
    parts = [d.get("name") or "", d.get("rel_path") or "", d.get("title") or "", d.get("version_label") or ""]
    parts.extend(d.get("aliases") or [])
    for k in ("authors", "doi", "arxiv_id", "document_type", "source", "tags"):
        v = (d.get("metadata") or {}).get(k)
        if isinstance(v, list):
            parts.extend(str(x) for x in v)
        elif v:
            parts.append(str(v))
    return " ".join(parts)


def _barriers_for_query(docs: Dict[str, Dict[str, Any]], qweights: Dict[str, float]) -> List[Dict[str, Any]]:
    barriers: List[Dict[str, Any]] = []
    qt = set(qweights.keys())
    for d in docs.values():
        if d.get("readable") and d.get("status") == "ok":
            continue
        meta_text = _doc_metadata_text(d)
        mt = set(tokenize(meta_text))
        overlap = len(qt & mt)
        if overlap > 0:
            barriers.append({
                "doc_id": d["doc_id"], "rel_path": d.get("rel_path"), "status": d.get("status"),
                "reason": d.get("status"), "matched_metadata_terms": sorted(qt & mt)[:8],
                "note": "Not indexed because file is restricted/unreadable/empty; content was not fabricated or bypassed.",
            })
    return barriers


def search_chunks(
    db_path: Path,
    query: str,
    topk: int = 10,
    filters: Optional[Dict[str, Any]] = None,
) -> Dict[str, Any]:
    filters = filters or {}
    docs, chunks = load_index(db_path)
    qweights = query_weights(query)
    q_norm = core.norm_text(query)
    if not qweights:
        return {"query": query, "tokens": [], "hits": [], "barriers": [], "total_candidates": 0, "filters": filters}
    candidates: List[Dict[str, Any]] = []
    for c in chunks:
        if filters.get("doc_id") and c["doc_id"] != filters["doc_id"]:
            continue
        if filters.get("role") and c.get("role") != filters["role"]:
            continue
        if filters.get("file_type") and c.get("file_type") != filters["file_type"]:
            continue
        if filters.get("version_status") and c.get("version_status") != filters["version_status"]:
            continue
        if str(c.get("kind") or "").startswith("derived_") and not filters.get("include_derived"):
            continue
        candidates.append(c)
    if not candidates:
        return {"query": query, "tokens": list(qweights), "hits": [], "barriers": _barriers_for_query(docs, qweights), "total_candidates": 0, "filters": filters}
    # document frequencies
    N = len(candidates)
    df: Counter = Counter()
    token_sets = []
    for c in candidates:
        ts = set(c.get("tokens") or [])
        token_sets.append(ts)
        for t in ts:
            df[t] += 1
    avgdl = sum(len(c.get("tokens") or []) for c in candidates) / max(1, N)
    k1, b = 1.5, 0.75
    idf = {t: math.log(1.0 + (N - df.get(t, 0) + 0.5) / (df.get(t, 0) + 0.5)) for t in qweights}
    denom_base = sum(qweights[t] * idf[t] for t in qweights) + 1e-9
    hits: List[Dict[str, Any]] = []
    for c, ts in zip(candidates, token_sets):
        if not (set(qweights) & ts):
            continue
        tf = Counter(c.get("tokens") or [])
        dl = max(1, len(c.get("tokens") or []))
        score = 0.0
        matched: List[str] = []
        for t, w in qweights.items():
            f = tf.get(t, 0)
            if f <= 0:
                continue
            matched.append(t)
            tf_norm = (f * (k1 + 1)) / (f + k1 * (1 - b + b * dl / max(1e-9, avgdl)))
            score += w * idf[t] * tf_norm
        coverage = len(matched) / max(1, len(qweights))
        score += 0.9 * coverage
        # exact phrase and title/section boosts
        if len(q_norm) >= 4 and q_norm in (c.get("norm_text") or ""):
            score += 1.2
        d = docs.get(c["doc_id"], {})
        title_norm = core.norm_text((d.get("title") or "") + " " + (d.get("name") or "") + " " + " ".join(d.get("aliases") or []))
        if any(t in title_norm for t in qweights):
            score += 0.5
        sec_norm = core.norm_text(c.get("section") or "")
        if any(t in sec_norm for t in qweights):
            score += 0.35
        # authority preference: superseded down-weighted unless explicitly historical query
        hist_q = bool(re.search(r"(?i)old|previous|historic|superseded|deprecated|旧版|历史|之前|上一版|被替代", query))
        if not hist_q:
            vs = c.get("version_status")
            if vs == "current":
                score += 0.45
            elif vs == "draft":
                score -= 0.15
            elif vs == "superseded":
                score -= 0.65
        else:
            if c.get("version_status") == "superseded":
                score += 0.35
        if d.get("duplicate_of"):
            score -= 0.80
        if c.get("role") == "administrative_note":
            score += 0.30
        elif c.get("role") == "metadata_register":
            score -= 0.05
        if c.get("kind") in (filters.get("prefer_kinds") or []):
            score += 1.80
        hits.append({
            "chunk_id": c["chunk_id"], "doc_id": c["doc_id"], "rel_path": c.get("rel_path"),
            "sha256": c.get("sha256"), "version_label": c.get("version_label"),
            "version_status": c.get("version_status"), "role": c.get("role"),
            "section": c.get("section"), "paragraph": c.get("paragraph_no"), "page": c.get("page"),
            "line_start": c.get("line_start"), "line_end": c.get("line_end"),
            "char_start": c.get("char_start"), "char_end": c.get("char_end"),
            "locator": c.get("locator"), "kind": c.get("kind"), "text": c.get("text"),
            "score": round(score, 6), "score_norm": round(max(0.0, score) / (denom_base + 2.85), 4),
            "coverage": round(coverage, 4), "matched_terms": matched,
            "authority_score": c.get("authority_score"),
        })
    hits.sort(key=lambda h: (h["score"], h["coverage"]), reverse=True)
    out_hits = hits[:topk]
    # attach best sentence quote
    qterms = set(qweights)
    for h in out_hits:
        if str(h.get("kind") or "").startswith("derived_"):
            sent = core.norm_ws(h["text"])
        else:
            sent = best_sentence(h["text"], qterms)
        h["quote"] = sent or core.norm_ws(h["text"][:700])
        h["snippet"] = core.norm_ws(h["quote"])[:500]
        h["quote_sha256"] = core.sha256_bytes(h["quote"].encode("utf-8"))
        h["citation"] = {
            "doc_id": h["doc_id"], "path": h["rel_path"], "rel_path": h["rel_path"],
            "sha256": h["sha256"], "version": h["version_label"], "version_status": h["version_status"],
            "locator": h["locator"], "section": h["section"], "page": h["page"],
            "paragraph": h["paragraph"], "line_start": h["line_start"], "line_end": h["line_end"],
            "char_start": h["char_start"], "char_end": h["char_end"],
            "quote": h["quote"], "quote_sha256": h["quote_sha256"],
        }
    return {
        "query": query, "tokens": list(qweights), "hits": out_hits,
        "barriers": _barriers_for_query(docs, qweights), "total_candidates": len(candidates),
        "total_scored": len(hits), "filters": filters,
    }


def best_sentence(text: str, qterms: set) -> str:
    # Keep semicolon-separated structured rows intact; split only at real sentence endings.
    raw = text or ""
    parts = [m.strip() for m in re.split(r"(?<=[.!?\u3002\uff01\uff1f])(?:\s+|(?=[\u4e00-\u9fff]))", raw) if m.strip()]
    sents = parts if parts else [core.norm_ws(raw)]
    if not sents:
        return core.norm_ws(text)[:500]
    scored = []
    for i, s in enumerate(sents):
        st = set(tokenize(s))
        overlap = len(qterms & st)
        bonus = 0.25 if re.search(r"\d", s) else 0.0
        scored.append((overlap + bonus + (0.05 if i == 0 else 0.0), -i, s))
    scored.sort(reverse=True)
    best = scored[0][2]
    return core.norm_ws(best)


def detect_numeric_conflict(hits: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    """Conservative conflict checks: differing numbers or polarity in similar statement templates."""
    conflicts: List[Dict[str, Any]] = []
    seen_pairs = set()
    polarity_re = r"\b(?:not|no|never|none|prohibit\w*|forbid\w*|disallow\w*|deny|denied|without)\b|\u4e0d\u5f97|\u7981\u6b62|\u4e0d\u5141\u8bb8|\u4e0d\u80fd|\u4e0d\u53ef|\u65e0"
    usable = [h for h in hits if h.get("quote") and not str(h.get("kind") or "").startswith("derived_") and h.get("version_status") in ("current", "unknown", None, "reference")]
    for i in range(len(usable)):
        for j in range(i + 1, len(usable)):
            a, b = usable[i], usable[j]
            if a["doc_id"] == b["doc_id"]:
                continue
            pair_key = tuple(sorted([a["chunk_id"], b["chunk_id"]]))
            if pair_key in seen_pairs:
                continue
            qa, qb = core.norm_text(a["quote"]), core.norm_text(b["quote"])
            if not qa or not qb:
                continue
            na = re.findall(r"(?<!\w)\d+(?:\.\d+)?%?", qa)
            nb = re.findall(r"(?<!\w)\d+(?:\.\d+)?%?", qb)
            ma = re.sub(r"(?<!\w)\d+(?:\.\d+)?%?", "<num>", qa)
            mb = re.sub(r"(?<!\w)\d+(?:\.\d+)?%?", "<num>", qb)
            ta, tb = set(tokenize(ma)), set(tokenize(mb))
            if len(ta) >= 4 and len(tb) >= 4:
                jac = len(ta & tb) / max(1, len(ta | tb))
                if na and nb and set(na) != set(nb) and jac >= 0.72:
                    seen_pairs.add(pair_key)
                    conflicts.append({
                        "type": "numeric_disagreement", "severity": "high",
                        "doc_a": a["doc_id"], "doc_b": b["doc_id"],
                        "quote_a": a["quote"], "quote_b": b["quote"],
                        "values_a": sorted(set(na)), "values_b": sorted(set(nb)),
                        "template_similarity": round(jac, 4),
                        "citation_a": a.get("citation"), "citation_b": b.get("citation"),
                        "note": "Similar statement templates disagree on numeric values; both sides preserved for review.",
                    })
                    continue
            # Polarity disagreement (e.g. 'is allowed' vs 'is not allowed') after neutralising negation words.
            pa = bool(re.search(polarity_re, qa, re.I))
            pb = bool(re.search(polarity_re, qb, re.I))
            if pa != pb:
                na0 = re.sub(polarity_re, " ", ma, flags=re.I)
                nb0 = re.sub(polarity_re, " ", mb, flags=re.I)
                ta0, tb0 = set(tokenize(na0)), set(tokenize(nb0))
                if len(ta0) >= 4 and len(tb0) >= 4:
                    jac0 = len(ta0 & tb0) / max(1, len(ta0 | tb0))
                    if jac0 >= 0.75:
                        seen_pairs.add(pair_key)
                        conflicts.append({
                            "type": "polarity_disagreement", "severity": "medium",
                            "doc_a": a["doc_id"], "doc_b": b["doc_id"],
                            "quote_a": a["quote"], "quote_b": b["quote"],
                            "negation_a": pa, "negation_b": pb,
                            "template_similarity": round(jac0, 4),
                            "citation_a": a.get("citation"), "citation_b": b.get("citation"),
                            "note": "Similar statements differ in negation/polarity; both sides preserved for review.",
                        })
    return conflicts

def classify_question_intent(text: str) -> str:
    t = (text or "").lower()
    if re.search(r"(?i)(permission|permissions|access|readable|restricted|denied|unreadable|chmod|\u6743\u9650|\u53ef\u8bfb|\u53d7\u9650|\u4e0d\u53ef\u8bfb|\u65e0\u6743|\u8bbf\u95ee)", t):
        return "permissions"
    if re.search(r"(?i)(duplicate|duplicates|identical|same file|same content|copy|copies|clone|\u91cd\u590d|\u526f\u672c|\u76f8\u540c\u6587\u4ef6|\u54c8\u5e0c|sha-?256)", t):
        return "duplicates"
    version_terms = bool(re.search(r"(?i)(version|current|latest|supersed|deprecat|revision|\u7248\u672c|\u73b0\u884c|\u6700\u65b0|\u66ff\u4ee3|\u4f5c\u5e9f|\u65e7\u7248)", t))
    identity_query = bool(re.search(
        r"(?i)(which|what|identify|list|find|show)\s+(document|file|version|doc)\b|"
        r"current version|latest version|version group|version history|version relationship|"
        r"supersedes|superseded by|superseded version|deprecated version|"
        r"\u54ea.{0,8}(?:\u6587\u6863|\u6587\u4ef6|\u7248\u672c)|\u5f53\u524d\u7248\u672c|\u6700\u65b0\u7248\u672c|\u7248\u672c\u5173\u7cfb|\u54ea\u4e2a\u7248\u672c",
        t,
    ))
    if version_terms and identity_query:
        return "versions"
    if re.search(r"(?i)(inventory|how many files|file list|directory|folder|tree|\u6587\u4ef6\u6e05\u5355|\u76ee\u5f55|\u591a\u5c11\u4e2a\u6587\u4ef6|\u6587\u4ef6\u6570\u91cf|\u7ed3\u6784)", t):
        return "inventory"
    if re.search(r"(?i)(metadata|author|alias|doi|arxiv|year|date|title|\u5143\u6570\u636e|\u4f5c\u8005|\u522b\u540d|\u5e74\u4efd|\u6807\u9898)", t):
        return "metadata"
    if re.search(r"(?i)(recovery|recover|repair|backup|rebuild|audit|reindex|index|operation|quarantine|skipped|failed|failure|\u6062\u590d|\u4fee\u590d|\u5907\u4efd|\u91cd\u5efa|\u5ba1\u8ba1|\u7d22\u5f15|\u64cd\u4f5c|\u8df3\u8fc7|\u5931\u8d25)", t):
        return "recovery"
    return "general"

def intent_preferred_kinds(intent: str) -> List[str]:
    if intent == "permissions":
        return ["derived_permission", "derived_metadata"]
    if intent == "duplicates":
        return ["derived_duplicate", "derived_alias", "derived_metadata"]
    if intent == "versions":
        return ["derived_version", "derived_metadata"]
    if intent == "inventory":
        return ["derived_inventory", "derived_metadata", "derived_permission"]
    if intent == "metadata":
        return ["derived_metadata", "derived_alias", "derived_permission"]
    if intent == "recovery":
        return ["derived_index", "derived_recovery", "derived_permission", "derived_inventory"]
    return []


def retrieve_for_question(db_path: Path, q: Dict[str, Any], topk: int = 12) -> Dict[str, Any]:
    text = q.get("question") or ""
    extra = q.get("extra") or {}
    filters: Dict[str, Any] = {}
    # optional per-question filters
    doc_ref = core.get_first(extra, ["document", "file", "path", "doc_id", "filename", "source"])
    if doc_ref:
        docs, _ = load_index(db_path)
        ms = core.match_doc_by_reference(doc_ref, list(docs.values()))
        if ms:
            filters["doc_id"] = ms[0][1]["doc_id"]
    version_hint = core.get_first(extra, ["version", "version_status", "version_scope"])
    if isinstance(version_hint, str) and re.search(r"(?i)current|latest|最新|现行", version_hint):
        filters["version_status"] = "current"
    for fld in ("file_type", "doc_type", "role"):
        fv = core.get_first(extra, [fld])
        if isinstance(fv, str) and fv.strip():
            filters["file_type" if fld in ("file_type", "doc_type") else "role"] = fv.strip()
    ef = extra.get("filters")
    if isinstance(ef, dict):
        for k in ("doc_id", "role", "file_type", "version_status"):
            if isinstance(ef.get(k), str) and ef.get(k).strip():
                filters[k] = ef[k].strip()
    intent = classify_question_intent(text)
    if intent != "general":
        filters["include_derived"] = True
        filters["prefer_kinds"] = intent_preferred_kinds(intent)
    res = search_chunks(db_path, text, topk=topk, filters=filters)
    hits = res.get("hits") or []
    barriers = res.get("barriers") or []
    qweights = query_weights(text)
    qset = set(qweights)
    wants_history = bool(re.search(r"(?i)old|previous|historic|superseded|deprecated|旧版|历史|之前|上一版|被替代|作废", text))
    primary = [h for h in hits if h.get("version_status") in ("current", "unknown", None) or h.get("role") in ("administrative_note", "metadata_register")]
    historical = [h for h in hits if h not in primary]
    if not primary and hits:
        # fall back to best hits even if superseded/draft, but mark caveat
        primary = hits[:3]
    # conflict detection uses top primary distinct docs
    top_for_conflict = primary[:6]
    conflicts = detect_numeric_conflict(top_for_conflict)
    top_cov = primary[0]["coverage"] if primary else 0.0
    claims: List[Dict[str, Any]] = []
    citations: List[Dict[str, Any]] = []
    status = "not_found"
    confidence = "low"
    missing_evidence: List[str] = []
    reason = None
    answer_text: Optional[str] = None

    def add_claim(hit: Dict[str, Any], idx: int) -> Dict[str, Any]:
        cit = dict(hit["citation"])
        cit["citation_id"] = f"C{len(citations) + 1}"
        cit["sentence"] = hit.get("quote")
        citations.append(cit)
        claim_text = hit.get("quote") or core.norm_ws(hit.get("text") or "")[:400]
        if not str(hit.get("kind") or "").startswith("derived_") and (hit.get("role") == "metadata_register" or hit.get("kind") in ("record", "table_row")) and hit.get("section"):
            claim_text = f"{hit.get('section')}: {claim_text}"
        return {
            "claim_id": f"CL{idx}",
            "text": claim_text,
            "citations": [cit],
            "support_level": "direct" if hit.get("coverage", 0) >= 0.5 else "partial",
        }

    if conflicts:
        status = "conflicting_evidence"
        reason = "Two current/readable sources make similar statements with different numeric values."
        for k, c in enumerate(conflicts[:2], 1):
            ca = c.get("citation_a") or {}
            cb = c.get("citation_b") or {}
            if ca:
                ca = dict(ca); ca["citation_id"] = f"C{len(citations) + 1}"; citations.append(ca)
            if cb:
                cb = dict(cb); cb["citation_id"] = f"C{len(citations) + 1}"; citations.append(cb)
            claims.append({
                "claim_id": f"CL{k}",
                "text": f"Source A states: {c['quote_a']} Source B states: {c['quote_b']}",
                "citations": [x for x in (ca, cb) if x],
                "support_level": "conflicting",
            })
        answer_text = "Conflicting evidence found: " + " | ".join(
            f"({c['doc_a']}) {c['quote_a']} vs ({c['doc_b']}) {c['quote_b']}" for c in conflicts[:2]
        )
        confidence = "low"
        missing_evidence.append("authoritative resolution of conflicting values")
    elif primary and top_cov >= 0.18:
        selected: List[Dict[str, Any]] = []
        seen_paragraphs = set()
        seen_quotes = set()
        docs_loaded, _ = load_index(db_path)
        def _display_rank(h):
            d = docs_loaded.get(h["doc_id"], {})
            bonus = 0.12 if h.get("role") == "administrative_note" else 0.0
            if h.get("role") == "metadata_register":
                bonus -= 0.08
            if d.get("duplicate_of") and not str(h.get("kind") or "").startswith("derived_"):
                bonus -= 0.25
            if intent in ("inventory", "permissions") and "summary" in str(h.get("locator") or "").lower():
                bonus += 0.25
            return h.get("coverage", 0.0) + bonus
        ordered = sorted(primary, key=lambda h: (_display_rank(h), h.get("score", 0.0)), reverse=True)
        top_role = ordered[0].get("role") if ordered else None
        second_threshold = 0.55 if top_role == "metadata_register" else 0.70
        max_selected = 3 if intent in ("inventory", "permissions", "duplicates", "versions", "metadata", "recovery") else 2
        for h in ordered:
            if h["coverage"] < max(0.20, top_cov * second_threshold) and selected:
                continue
            pkey = (h["doc_id"], h.get("paragraph"))
            if pkey in seen_paragraphs:
                continue
            qkey = core.norm_text(h.get("quote") or "")
            if qkey and qkey in seen_quotes:
                continue
            selected.append(h)
            seen_paragraphs.add(pkey)
            if qkey:
                seen_quotes.add(qkey)
            if len(selected) >= max_selected:
                break
        for idx, h in enumerate(selected, 1):
            claims.append(add_claim(h, idx))
        # add answer with citation markers
        answer_parts = []
        for cl in claims:
            cid = cl["citations"][0]["citation_id"] if cl["citations"] else "C?"
            answer_parts.append(f"{cl['text']} [{cid}]")
        # version caveat
        primary_vs = {h.get("version_status") for h in selected}
        if "superseded" in primary_vs or "draft" in primary_vs:
            status = "answered_with_version_caveat"
            reason = "The best supporting passage comes from a superseded or draft document; no current alternative was found."
            confidence = "low"
            answer_text = "Version caveat: evidence is not from a current/authoritative document. " + " ".join(answer_parts)
            missing_evidence.append("current/authoritative version supporting the same claim")
        elif top_cov < 0.35:
            status = "answered_with_caveat"
            reason = "Relevant passages were found, but query-term coverage is low; verify before relying on the answer."
            confidence = "low"
            answer_text = "Low-confidence extractive answer: " + " ".join(answer_parts)
        else:
            status = "answered"
            confidence = "high" if top_cov >= 0.65 else "medium"
            answer_text = " ".join(answer_parts)
        # missing query terms
        matched_all = set()
        for h in selected:
            matched_all.update(h.get("matched_terms") or [])
        missing_terms = [t for t in qweights if t not in matched_all][:8]
        if missing_terms:
            missing_evidence.append("query terms not matched in supporting passages: " + ", ".join(missing_terms))
    else:
        if barriers:
            pbar = [b for b in barriers if b.get("status") in ("permission_restricted", "permission_denied")]
            if pbar:
                status = "permission_denied"
                reason = "The likely relevant document(s) are access-restricted; content was not read or bypassed."
            else:
                status = "unreadable"
                reason = "The likely relevant document(s) could not be read/extracted."
            missing_evidence.extend(f"{b['rel_path']} ({b['status']})" for b in barriers)
        elif primary:
            status = "insufficient_evidence"
            reason = "Only weakly matching passages were found; they do not support a reliable answer."
            missing_evidence.append("a passage that directly states the requested fact")
        else:
            status = "not_found"
            reason = "No indexed, readable passage in the library supports this question."
            missing_evidence.append("source document(s) covering the question topic")
        if qweights:
            missing_evidence.append("unmatched query terms: " + ", ".join(list(qweights)[:8]))
    # file-metadata matches (useful for file-finding questions)
    docs, _ = load_index(db_path)
    file_matches = []
    for d in docs.values():
        mt = set(tokenize(_doc_metadata_text(d)))
        overlap = len(qset & mt)
        if overlap:
            file_matches.append({
                "doc_id": d["doc_id"], "rel_path": d.get("rel_path"), "name": d.get("name"),
                "title": d.get("title"), "role": d.get("role"), "file_type": d.get("file_type"),
                "status": d.get("status"), "version_label": d.get("version_label"),
                "version_status": d.get("version_status"), "sha256": d.get("sha256"),
                "matched_terms": sorted(qset & mt)[:8], "score": overlap,
            })
    file_matches.sort(key=lambda x: x["score"], reverse=True)
    return {
        "id": q.get("id"), "question_id": q.get("id"), "question": text, "kind": q.get("kind", "question"), "intent": intent,
        "status": status,
        "answer": answer_text,
        "reason": reason,
        "claims": claims,
        "citations": citations,
        "confidence": confidence,
        "uncertainty": reason if status != "answered" else ("Query-term coverage is partial." if confidence != "high" else None),
        "missing_evidence": core.dedupe_preserve(missing_evidence),
        "conflicts": conflicts,
        "access_barriers": barriers,
        "file_matches": file_matches[:8],
        "retrieval_trace": {
            "top_hits": [{"chunk_id": h["chunk_id"], "doc_id": h["doc_id"], "rel_path": h["rel_path"], "score": h["score"], "coverage": h["coverage"], "version_status": h["version_status"]} for h in primary[:5]],
            "historical_hits": [{"chunk_id": h["chunk_id"], "doc_id": h["doc_id"], "rel_path": h["rel_path"], "score": h["score"], "coverage": h["coverage"], "version_status": h["version_status"]} for h in historical[:3]],
            "query_tokens": list(qweights),
        },
    }
