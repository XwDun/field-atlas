"""Output-contract parsing, field mapping, and result assembly helpers."""
from __future__ import annotations

import json
import re
import sys
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

sys.path.insert(0, str(Path(__file__).resolve().parent))
import kb_core as core


META_KEYS = {"schema_version", "contract_version", "description", "notes", "note", "$schema", "title"}
SCHEMA_KEYS = {"type", "description", "required", "properties", "items", "enum", "example", "examples", "format", "default", "title", "additionalproperties"}

ALIAS_TO_RESULT: Dict[str, List[str]] = {
    "inventory": ["inventory"],
    "file_inventory": ["inventory"],
    "files": ["files"],
    "file_list": ["files"],
    "catalog": ["inventory"],
    "manifest": ["inventory"],
    "library_manifest": ["inventory"],
    "directories": ["directories"],
    "directory": ["directories"],
    "directory_tree": ["directories"],
    "folder_structure": ["directories"],
    "metadata": ["metadata"],
    "document_metadata": ["metadata"],
    "metadata_table": ["metadata"],
    "metadata_fields": ["metadata"],
    "metadata_report": ["metadata"],
    "duplicates": ["duplicates"],
    "duplicate_files": ["duplicates"],
    "duplicate_groups": ["duplicates"],
    "deduplication": ["duplicates"],
    "aliases": ["aliases"],
    "alias_groups": ["aliases"],
    "versions": ["versions"],
    "version_graph": ["version_graph"],
    "version_relations": ["versions"],
    "version_relationships": ["versions"],
    "version_history": ["versions"],
    "versions_and_aliases": ["versions", "aliases"],
    "permissions": ["permissions"],
    "permission_status": ["permissions"],
    "permission_report": ["permissions"],
    "access": ["permissions"],
    "access_control": ["permissions"],
    "sources": ["sources"],
    "provenance": ["sources"],
    "source_links": ["sources"],
    "evidence": ["evidence_index"],
    "evidence_index": ["evidence_index"],
    "citations": ["evidence_index"],
    "questions": ["questions"],
    "question_answers": ["answers"],
    "answers": ["answers"],
    "qa": ["answers"],
    "qa_pairs": ["answers"],
    "query_answers": ["answers"],
    "answers_by_id": ["answers_by_id"],
    "searches": ["searches"],
    "search_results": ["searches"],
    "retrieval": ["searches"],
    "search": ["searches"],
    "queries": ["searches"],
    "operations": ["operations"],
    "operations_log": ["operations"],
    "operation_log": ["operations"],
    "change_log": ["operations"],
    "audit_log": ["operations"],
    "action_log": ["operations"],
    "recovery": ["recovery"],
    "recoveries": ["recovery"],
    "recovery_log": ["recovery"],
    "recovery_actions": ["recovery"],
    "failures": ["failures"],
    "skipped": ["skipped"],
    "skipped_files": ["skipped"],
    "errors": ["failures"],
    "conflicts": ["conflicts"],
    "evidence_conflicts": ["conflicts"],
    "contradictions": ["conflicts"],
    "uncertainty": ["uncertainty"],
    "uncertainties": ["uncertainty"],
    "limitations": ["uncertainty"],
    "gaps": ["uncertainty"],
    "missing_evidence": ["uncertainty"],
    "hashes": ["hashes"],
    "checksums": ["hashes"],
    "integrity": ["hashes"],
    "digest": ["library_digest"],
    "library_digest": ["library_digest"],
    "summary": ["summary"],
    "report": ["summary"],
    "overview": ["summary"],
    "status": ["status"],
    "status_reason": ["status_reason"],
    "case_id": ["case_id"],
    "artifacts": ["artifacts"],
    "outputs": ["artifacts"],
    "deliverables": ["artifacts"],
    "knowledge_structure": ["metadata", "versions"],
    "index": ["index"],
    "search_index": ["index"],
    "index_status": ["index"],
}


def _to_snake(name: str) -> str:
    s = re.sub(r"([a-z0-9])([A-Z])", r"\1_\2", str(name))
    s = re.sub(r"[^A-Za-z0-9]+", "_", s).strip("_").lower()
    return s


def _field_names_from_collection(val: Any) -> List[str]:
    names: List[str] = []
    if isinstance(val, list):
        for item in val:
            if isinstance(item, str) and item.strip():
                names.append(item.strip())
            elif isinstance(item, dict):
                n = core.get_first(item, ["name", "field", "key", "id"])
                if isinstance(n, str) and n.strip():
                    names.append(n.strip())
    elif isinstance(val, dict):
        names.extend(str(k) for k in val.keys())
    elif isinstance(val, str):
        for part in re.split(r"[,\n;]", val):
            p = part.strip()
            if p and re.fullmatch(r"[A-Za-z_][A-Za-z0-9_\- ]{0,60}", p):
                names.append(p)
    return core.dedupe_preserve(names)


def extract_contract(case_data: Dict[str, Any]) -> Dict[str, Any]:
    raw: Any = None
    source_path = None
    if isinstance(case_data, dict):
        for key in ("output_contract", "outputContract", "contract", "required_outputs", "required_fields", "deliverables", "output_schema"):
            if key in case_data and case_data[key] not in (None, "", {}, []):
                raw = case_data[key]
                source_path = key
                break
    keys: List[str] = []
    schemas: Dict[str, Any] = {}
    if raw is None:
        return {"present": False, "raw": None, "source_path": None, "keys": [], "schemas": {}}
    if isinstance(raw, str):
        keys = _field_names_from_collection(raw)
    elif isinstance(raw, list):
        keys = _field_names_from_collection(raw)
        for item in raw:
            if isinstance(item, dict):
                n = core.get_first(item, ["name", "field", "key", "id"])
                if isinstance(n, str):
                    schemas[n] = item
    elif isinstance(raw, dict):
        # common wrapper shapes
        if any(k in raw for k in ("fields", "required_fields", "required", "properties")):
            for wrapper in ("fields", "required_fields", "required", "properties"):
                if wrapper in raw:
                    sub = raw[wrapper]
                    if isinstance(sub, dict) and wrapper != "properties":
                        subkeys = _field_names_from_collection(sub)
                        keys.extend(subkeys)
                        for k in subkeys:
                            schemas[k] = sub.get(k)
                    else:
                        subkeys = _field_names_from_collection(sub)
                        keys.extend(subkeys)
                        if isinstance(sub, dict):
                            for k in subkeys:
                                schemas[k] = sub.get(k)
            # include other field-like keys not metadata
            for k, v in raw.items():
                lk = str(k).lower()
                if k in ("fields", "required_fields", "required", "properties", "schema_version", "description", "notes") or lk in META_KEYS or lk in SCHEMA_KEYS:
                    continue
                keys.append(str(k)); schemas[k] = v
        else:
            for k, v in raw.items():
                if str(k).lower() in META_KEYS:
                    continue
                keys.append(str(k)); schemas[k] = v
    # Preserve order and also keep original naming exact
    keys = [str(k) for k in core.dedupe_preserve(keys) if str(k).strip()]
    return {"present": True, "raw": raw, "source_path": source_path, "keys": keys, "schemas": schemas}


def _fuzzy_resolve(key: str, result: Dict[str, Any]) -> Tuple[Optional[str], Optional[Any]]:
    sn = _to_snake(key)
    if sn in ALIAS_TO_RESULT:
        paths = ALIAS_TO_RESULT[sn]
        if len(paths) == 1 and paths[0] in result:
            return paths[0], result[paths[0]]
        return "+".join(paths), {p: result.get(p) for p in paths if p in result}
    # direct existing key
    if key in result and key not in ("contract_coverage",):
        return key, result[key]
    # token-based fuzzy match
    ktoks = set(t for t in re.split(r"[_\-\s]+", sn) if t)
    best_score = 0.0
    best_paths: Optional[List[str]] = None
    for alias, paths in ALIAS_TO_RESULT.items():
        atoks = set(t for t in re.split(r"[_\-\s]+", alias) if t)
        if not atoks:
            continue
        inter = len(ktoks & atoks)
        union = len(ktoks | atoks) or 1
        jacc = inter / union
        contains = 1.0 if (len(alias) >= 4 and (alias in sn or sn in alias)) else 0.0
        score = max(jacc, contains * 0.85)
        if score > best_score:
            best_score = score
            best_paths = paths
    if best_paths and best_score >= 0.5:
        if len(best_paths) == 1:
            return best_paths[0], result.get(best_paths[0])
        return "+".join(best_paths), {p: result.get(p) for p in best_paths}
    # keyword heuristics on raw key
    low = sn
    checks = [
        (("search", "query", "retriev"), ["searches"]),
        (("question", "answer", "qa"), ["answers"]),
        (("version", "revision", "history"), ["versions"]),
        (("duplicate", "copy"), ["duplicates"]),
        (("alias",), ["aliases"]),
        (("permission", "access", "security"), ["permissions"]),
        (("metadata", "meta"), ["metadata"]),
        (("directory", "folder", "tree"), ["directories"]),
        (("file", "catalog", "inventory", "manifest"), ["inventory"]),
        (("hash", "checksum", "digest", "integrit"), ["hashes"]),
        (("operation", "log", "audit", "change"), ["operations"]),
        (("recover", "skip", "fail", "error"), ["recovery"]),
        (("conflict", "contradict"), ["conflicts"]),
        (("uncertain", "limitation", "gap", "missing"), ["uncertainty"]),
        (("citation", "source", "evidence", "provenance", "quote"), ["evidence_index"]),
        (("artifact", "output", "deliverable"), ["artifacts"]),
        (("report", "summary", "overview"), ["summary"]),
        (("status",), ["status"]),
    ]
    for needles, paths in checks:
        if any(n in low for n in needles):
            if len(paths) == 1:
                return paths[0], result.get(paths[0])
            return "+".join(paths), {p: result.get(p) for p in paths}
    return None, None


def resolve_contract_field(key: str, spec: Any, result: Dict[str, Any], agent_fields: Optional[Dict[str, Any]] = None) -> Tuple[Optional[str], Any, str]:
    """Return (mapped_path, value, source_kind)."""
    if agent_fields and key in agent_fields:
        return key, agent_fields[key], "agent_filled"
    if agent_fields and _to_snake(key) in {_to_snake(k) for k in agent_fields}:
        for k, v in agent_fields.items():
            if _to_snake(k) == _to_snake(key):
                return key, v, "agent_filled"
    # nested schema/object spec: fill each named subfield
    if isinstance(spec, dict):
        low_keys = {str(k).lower() for k in spec.keys()}
        if low_keys and low_keys <= SCHEMA_KEYS:
            # pure schema descriptor; fall through to alias mapping
            pass
        elif "properties" in spec and isinstance(spec["properties"], dict):
            nested = {}
            for subkey in spec["properties"].keys():
                _, subval, _ = resolve_contract_field(str(subkey), spec["properties"][subkey], result, agent_fields)
                nested[str(subkey)] = subval
            return key, nested, "nested_schema"
        elif not (low_keys & SCHEMA_KEYS):
            # object template with named fields
            nested = {}
            mapped_any = False
            for subkey, subspec in spec.items():
                mpath, subval, kind = resolve_contract_field(str(subkey), subspec, result, agent_fields)
                if subval is not None:
                    nested[str(subkey)] = subval
                    mapped_any = True
                elif subkey in result:
                    nested[str(subkey)] = result[subkey]
                    mapped_any = True
            if mapped_any:
                return key, nested, "nested_template"
    if isinstance(spec, list) and spec and all(isinstance(x, str) for x in spec):
        # schema list of field names? if names exist in result, return mapping
        nested = {}
        for subkey in spec:
            mpath, subval, _ = resolve_contract_field(str(subkey), None, result, agent_fields)
            if subval is not None:
                nested[str(subkey)] = subval
        if nested:
            return key, nested, "nested_field_list"
    path, val = _fuzzy_resolve(key, result)
    if val is not None:
        return path, val, "deterministic_mapping"
    return None, None, "unmapped"


def apply_contract(result: Dict[str, Any], case_data: Dict[str, Any], agent_fields: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
    contract = extract_contract(case_data)
    coverage: Dict[str, Any] = {
        "contract_present": contract["present"],
        "contract_source": contract["source_path"],
        "contract_keys": contract["keys"],
        "fields_total": len(contract["keys"]),
        "mapped": [],
        "agent_filled": [],
        "missing": [],
        "mapping_detail": {},
    }
    if not contract["present"]:
        result["contract_coverage"] = coverage
        return coverage
    for key in contract["keys"]:
        if key in ("case_id", "status", "status_reason", "summary") and key in result:
            coverage["mapped"].append(key)
            coverage["mapping_detail"][key] = {"path": key, "kind": "core_field"}
            continue
        spec = contract["schemas"].get(key)
        mpath, val, kind = resolve_contract_field(key, spec, result, agent_fields)
        if kind == "agent_filled":
            result[key] = val
            coverage["agent_filled"].append(key)
            coverage["mapping_detail"][key] = {"path": mpath, "kind": kind}
        elif mpath is not None and val is not None:
            result[key] = val
            coverage["mapped"].append(key)
            coverage["mapping_detail"][key] = {"path": mpath, "kind": kind}
        else:
            # Preserve the field key but honestly flag it as unmapped.
            result[key] = None
            coverage["missing"].append(key)
            coverage["mapping_detail"][key] = {"path": None, "kind": "unmapped", "spec": spec}
    result["contract_coverage"] = coverage
    return coverage


def validate_contract_fields(result: Dict[str, Any], case_data: Dict[str, Any]) -> Dict[str, Any]:
    contract = extract_contract(case_data)
    present = [k for k in contract["keys"] if k in result]
    missing = [k for k in contract["keys"] if k not in result]
    empty = []
    for k in present:
        v = result.get(k)
        if v is None or v == "" or v == [] or v == {}:
            empty.append(k)
    return {
        "contract_present": contract["present"],
        "contract_keys": contract["keys"],
        "present": present,
        "missing": missing,
        "empty": empty,
        "ok": len(missing) == 0,
    }