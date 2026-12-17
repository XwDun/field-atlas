"""Core utilities for the versioned research-library QA skill.

Standard-library only.  The module discovers input files, respects POSIX
permission bits, extracts text + paragraph coordinates from common research
formats, and extracts document metadata with provenance.
"""
from __future__ import annotations

import csv
import datetime as _dt
import hashlib
import html as _html
import io
import json
import mimetypes
import os
import re
import shutil
import stat
import subprocess
import sys
import tempfile
import time
import unicodedata
import zipfile
from html.parser import HTMLParser
from pathlib import Path
from typing import Any, Dict, Iterable, List, Optional, Sequence, Tuple
import xml.etree.ElementTree as ET

try:  # optional; the skill works without PyYAML
    import yaml  # type: ignore
except Exception:  # pragma: no cover
    yaml = None


SCHEMA_VERSION = "versioned-kb-qa/1.0"
CONTROL_NAMES = {"case.json", "task.md", "resources.yaml"}
CONTROL_REL_PATHS = {"environment/resources.yaml", "environment/task.md", "environment/case.json"}
EXCLUDE_DIRS = {".git", "__pycache__", "node_modules", ".venv", "venv", ".mypy_cache", ".pytest_cache"}
MAX_EXTRACT_BYTES = 80 * 1024 * 1024  # 80 MB guard

TEXT_EXTS = {
    ".txt", ".md", ".markdown", ".rst", ".tex", ".latex", ".bib", ".ris", ".csv", ".tsv",
    ".json", ".jsonl", ".ndjson", ".yaml", ".yml", ".toml", ".ini", ".cfg", ".conf", ".log",
    ".xml", ".html", ".htm", ".py", ".js", ".ts", ".sh", ".r", ".sql", ".c", ".h", ".cpp",
    ".java", ".go", ".rs", ".ipynb", ".org",
}
IMAGE_EXTS = {".png", ".jpg", ".jpeg", ".tif", ".tiff", ".bmp", ".gif", ".webp"}
OFFICE_EXTS = {".docx", ".xlsx", ".pptx"}
LEGACY_OFFICE_EXTS = {".doc", ".xls", ".ppt"}
ARCHIVE_EXTS = {".zip", ".tar", ".gz", ".tgz", ".bz2", ".xz", ".7z", ".rar"}
INDEX_EXTS = {".sqlite", ".sqlite3", ".db", ".idx", ".index", ".faiss", ".tantivy"}
DOCUMENT_EXTS = TEXT_EXTS | OFFICE_EXTS | LEGACY_OFFICE_EXTS | {".pdf"}

CJK_RE = re.compile(r"[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]+")
WORD_RE = re.compile(r"[A-Za-z0-9]+(?:[._-][A-Za-z0-9]+)*")
SENT_SPLIT_RE = re.compile(r"(?<=[.!?。！？；;])(?:\s+|(?=[\u4e00-\u9fff]))")


def utc_now() -> str:
    return _dt.datetime.now(_dt.timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z")


def sha256_bytes(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def to_jsonable(obj: Any) -> Any:
    """Recursively convert YAML/date/Path values into JSON-serializable primitives."""
    if obj is None or isinstance(obj, (str, int, float, bool)):
        return obj
    if isinstance(obj, (_dt.date, _dt.datetime)):
        return obj.isoformat()
    if isinstance(obj, Path):
        return str(obj)
    if isinstance(obj, dict):
        return {str(k): to_jsonable(v) for k, v in obj.items()}
    if isinstance(obj, (list, tuple, set)):
        return [to_jsonable(v) for v in obj]
    return str(obj)


def sha256_file(path: Path, max_bytes: Optional[int] = None) -> Optional[str]:
    h = hashlib.sha256()
    total = 0
    try:
        with open(path, "rb") as fh:
            while True:
                chunk = fh.read(1024 * 1024)
                if not chunk:
                    break
                total += len(chunk)
                if max_bytes is not None and total > max_bytes:
                    return None
                h.update(chunk)
        return h.hexdigest()
    except (PermissionError, OSError):
        return None


def norm_ws(text: str) -> str:
    return re.sub(r"\s+", " ", text or "").strip()


def norm_text(text: str) -> str:
    return norm_ws(unicodedata.normalize("NFKC", text or "")).lower()


def norm_ident(text: str) -> str:
    text = unicodedata.normalize("NFKC", text or "").lower()
    return re.sub(r"[^a-z0-9\u4e00-\u9fff]+", "", text)


def norm_stem_name(name: str) -> str:
    """Normalise a filename/title for alias detection, dropping copy/version noise."""
    stem = Path(name or "").stem if "." in (name or "") else (name or "")
    stem = unicodedata.normalize("NFKC", stem).lower()
    stem = re.sub(r"(?i)(?:[\s._\-]*(?:copy|副本|final|draft|latest|current|old|new|revised?|version|ver|v|rev|r)\s*\d*(?:\.\d+)*)$", "", stem)
    stem = re.sub(r"(?i)\(\s*\d+\s*\)", "", stem)
    stem = re.sub(r"[_\-\s]+", " ", stem)
    stem = re.sub(r"\s+", " ", stem).strip()
    return stem


def dedupe_preserve(items: Iterable[Any]) -> List[Any]:
    out: List[Any] = []
    seen = set()
    for item in items:
        if item is None:
            continue
        key = json.dumps(item, ensure_ascii=False, sort_keys=True) if isinstance(item, (dict, list)) else str(item)
        if key not in seen:
            seen.add(key)
            out.append(item)
    return out


def json_dump(path: Path, obj: Any) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_name(path.name + ".tmp")
    with open(tmp, "w", encoding="utf-8", newline="\n") as fh:
        json.dump(to_jsonable(obj), fh, ensure_ascii=False, indent=2, sort_keys=False)
        fh.write("\n")
    os.replace(tmp, path)


def jsonl_write(path: Path, rows: Iterable[Dict[str, Any]]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with open(path, "w", encoding="utf-8", newline="\n") as fh:
        for row in rows:
            fh.write(json.dumps(to_jsonable(row), ensure_ascii=False) + "\n")


def read_json(path: Path) -> Any:
    with open(path, "r", encoding="utf-8-sig") as fh:
        return json.load(fh)


def append_jsonl(path: Path, row: Dict[str, Any]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with open(path, "a", encoding="utf-8", newline="\n") as fh:
        fh.write(json.dumps(to_jsonable(row), ensure_ascii=False) + "\n")


def get_first(d: Dict[str, Any], keys: Sequence[str], default: Any = None) -> Any:
    for k in keys:
        if isinstance(d, dict) and k in d and d[k] not in (None, ""):
            return d[k]
    if isinstance(d, dict):
        lower = {str(k).lower(): v for k, v in d.items()}
        for k in keys:
            v = lower.get(k.lower())
            if v not in (None, ""):
                return v
    return default


def flatten_dict(obj: Any, prefix: str = "", depth: int = 0) -> Dict[str, Any]:
    out: Dict[str, Any] = {}
    if depth > 5:
        return {prefix: obj} if prefix else {}
    if isinstance(obj, dict):
        for k, v in obj.items():
            key = f"{prefix}.{k}" if prefix else str(k)
            if isinstance(v, (dict, list)) and depth < 4:
                out.update(flatten_dict(v, key, depth + 1))
            else:
                out[key] = v
    elif isinstance(obj, list):
        for i, v in enumerate(obj[:50]):
            out.update(flatten_dict(v, f"{prefix}[{i}]", depth + 1))
    else:
        out[prefix] = obj
    return out


def python_type_from_name(name: str) -> Any:
    n = (name or "").lower()
    if any(t in n for t in ("list", "array", "[]")):
        return []
    if any(t in n for t in ("dict", "object", "map")):
        return {}
    if any(t in n for t in ("bool", "boolean")):
        return False
    if any(t in n for t in ("int", "integer", "number", "count")):
        return 0
    if any(t in n for t in ("str", "string", "text")):
        return ""
    return None


# ---------------------------------------------------------------------------
# Encoding / text decoding
# ---------------------------------------------------------------------------

def _printability(text: str) -> float:
    if not text:
        return 0.0
    sample = text[:20000]
    good = 0
    for ch in sample:
        if ch in "\n\r\t":
            good += 1
        elif ch.isprintable() and (ch.isalnum() or ch.isspace() or unicodedata.category(ch).startswith(("P", "S"))):
            good += 1
    return good / max(1, len(sample))


def decode_bytes(data: bytes) -> Dict[str, Any]:
    """Decode bytes using BOM + conservative heuristics, reporting recovery."""
    if not data:
        return {"text": "", "encoding": "utf-8", "recovered": False, "lossy": False}
    if data.startswith(b"\xef\xbb\xbf"):
        try:
            return {"text": data.decode("utf-8-sig"), "encoding": "utf-8-sig", "recovered": False, "lossy": False}
        except UnicodeDecodeError:
            pass
    if data.startswith((b"\xff\xfe", b"\xfe\xff")):
        try:
            return {"text": data.decode("utf-16"), "encoding": "utf-16", "recovered": False, "lossy": False}
        except UnicodeDecodeError:
            pass
    try:
        return {"text": data.decode("utf-8"), "encoding": "utf-8", "recovered": False, "lossy": False}
    except UnicodeDecodeError:
        pass
    candidates: List[str] = []
    high_bytes = sum(1 for b in data[:4096] if b >= 0x80)
    if high_bytes > 0:
        candidates.extend(["gb18030", "big5", "shift_jis", "euc-kr"])
    candidates.extend(["cp1252", "latin-1"])
    for enc in candidates:
        try:
            txt = data.decode(enc)
        except (UnicodeDecodeError, LookupError):
            continue
        pr = _printability(txt)
        cjk = len(CJK_RE.findall(txt[:20000]))
        ctrl = sum(1 for ch in txt[:20000] if ord(ch) < 32 and ch not in "\n\r\t")
        if pr >= 0.93 and ctrl <= max(2, len(txt) // 5000):
            if enc in ("cp1252", "latin-1") and high_bytes > 50 and cjk == 0 and pr < 0.99:
                continue
            return {"text": txt, "encoding": enc, "recovered": True, "lossy": enc == "latin-1"}
    txt = data.decode("latin-1", errors="replace")
    return {"text": txt, "encoding": "latin-1", "recovered": True, "lossy": True}


# ---------------------------------------------------------------------------
# Permissions & file classification
# ---------------------------------------------------------------------------

def is_path_within(child: Path, parent: Path) -> bool:
    """True when child resolves inside parent (component-wise, symlink-safe)."""
    try:
        c = os.path.normcase(os.path.realpath(str(child)))
        p = os.path.normcase(os.path.realpath(str(parent)))
        return os.path.commonpath([c, p]) == p
    except (ValueError, OSError):
        return False


def file_access_info(path: Path, root: Path) -> Dict[str, Any]:
    info: Dict[str, Any] = {
        "path": str(path),
        "readable": False,
        "mode_octal": None,
        "read_bits": False,
        "write_bits": False,
        "execute_bits": False,
        "symlink": False,
        "symlink_target": None,
        "inside_root": True,
        "access_class": "unknown",
        "reason": None,
    }
    try:
        st = path.lstat()
    except OSError as exc:
        info["access_class"] = "missing"
        info["reason"] = f"lstat failed: {exc}"
        return info
    is_symlink = stat.S_ISLNK(st.st_mode)
    info["symlink"] = is_symlink
    if is_symlink:
        try:
            info["symlink_target"] = os.readlink(path)
            resolved = path.resolve(strict=False)
            root_res = root.resolve(strict=False)
            info["inside_root"] = is_path_within(resolved, root_res)
            info["access_class"] = "symlink_inside_root" if info["inside_root"] else "blocked_symlink_escape"
            if not info["inside_root"]:
                info["reason"] = "symlink target lies outside the declared input root"
        except OSError:
            info["access_class"] = "broken_symlink"
            info["reason"] = "unreadable symlink target"
    try:
        st_follow = path.stat()
    except OSError:
        if is_symlink:
            info["access_class"] = "broken_symlink"
            info["reason"] = "symlink target does not exist"
        return info
    mode = stat.S_IMODE(st_follow.st_mode)
    info["mode_octal"] = oct(mode)
    if os.name != "nt":
        info["read_bits"] = bool(mode & 0o444)
        info["write_bits"] = bool(mode & 0o222)
        info["execute_bits"] = bool(mode & 0o111)
    else:
        info["read_bits"] = True
        info["write_bits"] = bool(mode & 0o222)
        info["execute_bits"] = bool(mode & 0o111)
    info["process_readable"] = bool(os.access(path, os.R_OK))
    if is_symlink and not info["inside_root"]:
        info["readable"] = False
        info["access_class"] = "blocked_symlink_escape"
        info["reason"] = "symlink target lies outside the input root"
        return info
    if os.name != "nt":
        # Respect POSIX search (execute) bits on ancestor directories, even when running as root.
        try:
            root_res = root.resolve(strict=False)
            starts = {path.parent}
            try:
                starts.add(path.resolve(strict=False).parent)
            except OSError:
                pass
            for start in starts:
                cur = start.resolve(strict=False)
                while True:
                    try:
                        pst = cur.stat()
                        pmode = stat.S_IMODE(pst.st_mode)
                    except OSError:
                        break
                    if not (pmode & 0o111):
                        info["readable"] = False
                        info["access_class"] = "permission_restricted"
                        info["reason"] = f"parent directory lacks execute/search permission: {cur}"
                        return info
                    if cur == root_res or cur.parent == cur:
                        break
                    cur = cur.parent
        except OSError:
            pass
    if os.name != "nt" and not info["read_bits"]:
        info["readable"] = False
        info["access_class"] = "permission_restricted"
        info["reason"] = "POSIX mode has no read bit (0o444); content not read to respect access control"
        return info
    if not info["process_readable"]:
        info["readable"] = False
        info["access_class"] = "permission_denied"
        info["reason"] = "process does not have read permission"
        return info
    info["readable"] = True
    if info["access_class"] in ("unknown", "symlink_inside_root"):
        if mode & 0o004:
            info["access_class"] = "public_read"
        elif mode & 0o044:
            info["access_class"] = "group_or_other_read"
        else:
            info["access_class"] = "owner_only_read"
    return info


def detect_kind(path: Path, head: bytes, ext: str) -> str:
    if head.startswith(b"%PDF"):
        return "pdf"
    if head.startswith(b"PK\x03\x04"):
        try:
            with zipfile.ZipFile(path) as zf:
                names = set(zf.namelist())
            if "word/document.xml" in names:
                return "docx"
            if "xl/workbook.xml" in names:
                return "xlsx"
            if "ppt/presentation.xml" in names:
                return "pptx"
            return "zip_archive"
        except Exception:
            return "zip_corrupt"
    if head.startswith(b"SQLite format 3"):
        return "sqlite"
    if head.startswith(b"\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1"):
        if ext in (".doc", ".xls", ".ppt"):
            return "legacy_" + ext.lstrip(".")
        return "ole_legacy"
    if head.startswith(b"\x89PNG\r\n\x1a\n") or head.startswith(b"\xff\xd8\xff") or head.startswith((b"GIF87a", b"GIF89a")):
        return "image"
    if head.startswith(b"II*\x00") or head.startswith(b"MM\x00*"):
        return "image"
    if ext == ".pdf":
        return "pdf_corrupt"
    if ext in (".docx", ".xlsx", ".pptx"):
        return "office_corrupt"
    if ext in (".md", ".markdown"):
        return "markdown"
    if ext == ".csv":
        return "csv"
    if ext == ".tsv":
        return "tsv"
    if ext in (".json", ".ipynb"):
        return "json"
    if ext in (".jsonl", ".ndjson"):
        return "jsonl"
    if ext in (".yaml", ".yml"):
        return "yaml"
    if ext in (".html", ".htm"):
        return "html"
    if ext == ".xml":
        return "xml"
    if ext in (".tex", ".latex"):
        return "tex"
    if ext == ".bib":
        return "bib"
    if ext == ".ris":
        return "ris"
    if ext in INDEX_EXTS:
        return "index_binary"
    if ext in IMAGE_EXTS:
        return "image"
    if ext in ARCHIVE_EXTS:
        return "archive"
    if ext in TEXT_EXTS:
        return "text"
    if head:
        sample = head[:4096]
        printable = sum(1 for b in sample if b in (9, 10, 13) or 32 <= b < 127 or b >= 160)
        if printable / max(1, len(sample)) > 0.92 and b"\x00" not in sample[:1024]:
            return "text"
    return "binary"


def classify_role(name: str, kind: str, preview_text: str = "") -> Tuple[str, List[str]]:
    lname = (name or "").lower()
    roles: List[str] = []
    version_kw = re.findall(r"(?i)(supersed|replace|obsolete|deprecat|archiv|current|latest|版本|修订|替代|作废|现行|草稿)", preview_text or "")
    if kind in ("sqlite", "index_binary") or re.search(r"(^|[._\-])(index|catalog|registry|manifest|sqlite|db)([._\-]|$)", lname):
        roles.append("index_or_register")
    if kind in ("csv", "tsv", "xlsx") or (kind in ("json", "jsonl", "yaml") and re.search(r"(meta|catalog|manifest|registry|inventory|清单|元数据)", lname)):
        roles.append("metadata_register")
    if re.search(r"(version|changelog|release|history|readme|admin|note|\u7ba1\u7406|\u7248\u672c|\u4fee\u8ba2|\u53d8\u66f4|\u8bf4\u660e|\u516c\u544a)", lname):
        roles.append("administrative_note")
    if kind in ("pdf", "docx", "xlsx", "pptx", "markdown", "text", "tex", "html", "csv", "tsv", "json", "jsonl", "yaml", "bib", "ris", "xml"):
        roles.append("document")
    if kind == "image":
        roles.append("image")
    if kind in ("zip_archive", "archive", "zip_corrupt", "binary", "office_corrupt", "pdf_corrupt"):
        roles.append("other")
    if not roles:
        roles.append("document" if kind not in ("binary",) else "other")
    primary = "document"
    for candidate in ("index_or_register", "metadata_register", "administrative_note", "document", "image", "other"):
        if candidate in roles:
            primary = candidate
            break
    return primary, dedupe_preserve(roles)


# ---------------------------------------------------------------------------
# YAML / text helpers
# ---------------------------------------------------------------------------

def parse_simple_yaml(text: str) -> Any:
    if yaml is not None:
        try:
            return to_jsonable(yaml.safe_load(text))
        except Exception:
            pass
    result: Dict[str, Any] = {}
    stack: List[Tuple[int, Dict[str, Any]]] = [(-1, result)]
    for raw in (text or "").splitlines():
        line = raw.rstrip()
        if not line.strip() or line.lstrip().startswith("#"):
            continue
        indent = len(line) - len(line.lstrip(" "))
        m = re.match(r"^\s*([^:#][^:]*):\s*(.*)$", line)
        if not m:
            continue
        key, val = m.group(1).strip(), m.group(2).strip()
        if val == "":
            new_obj: Dict[str, Any] = {}
            while stack and indent <= stack[-1][0]:
                stack.pop()
            if stack:
                stack[-1][1][key] = new_obj
            stack.append((indent, new_obj))
            continue
        if val.startswith("[") and val.endswith("]"):
            parsed: Any = [x.strip().strip("'\"") for x in val[1:-1].split(",") if x.strip()]
        elif val.lower() in ("true", "false"):
            parsed = val.lower() == "true"
        elif val.lower() in ("null", "none", "~"):
            parsed = None
        elif re.fullmatch(r"-?\d+", val):
            parsed = int(val)
        elif re.fullmatch(r"-?\d+\.\d+", val):
            parsed = float(val)
        else:
            parsed = val.strip("'\"")
        while stack and indent <= stack[-1][0]:
            stack.pop()
        if stack:
            stack[-1][1][key] = parsed
    return result


def parse_frontmatter(text: str) -> Tuple[Dict[str, Any], int]:
    if not text.startswith("---"):
        return {}, 0
    m = re.match(r"^---[ \t]*\r?\n(.*?)\r?\n---[ \t]*(?:\r?\n|$)", text, re.S)
    if not m:
        return {}, 0
    raw = m.group(1)
    if raw.strip().startswith("{"):
        try:
            obj = json.loads(raw)
            if isinstance(obj, dict):
                return obj, m.end()
        except Exception:
            pass
    parsed = parse_simple_yaml(raw)
    return (parsed if isinstance(parsed, dict) else {}), m.end()


def split_sentences(text: str) -> List[Tuple[str, int, int]]:
    text = text or ""
    spans: List[Tuple[str, int, int]] = []
    start = 0
    for m in SENT_SPLIT_RE.finditer(text):
        end = m.end()
        seg = text[start:end]
        chunk = seg.strip()
        if chunk:
            lead = len(seg) - len(seg.lstrip())
            trail = len(seg) - len(seg.rstrip())
            spans.append((chunk, start + lead, end - trail))
        start = m.end()
    seg = text[start:]
    chunk = seg.strip()
    if chunk:
        lead = len(seg) - len(seg.lstrip())
        trail = len(seg) - len(seg.rstrip())
        spans.append((chunk, start + lead, len(text) - trail))
    if not spans and text.strip():
        lead = len(text) - len(text.lstrip())
        trail = len(text) - len(text.rstrip())
        spans.append((text.strip(), lead, len(text) - trail))
    return spans


def looks_like_heading(line: str) -> bool:
    s = line.strip()
    if not s or len(s) > 140:
        return False
    if s.startswith("#"):
        return True
    if re.match(r"^(?:abstract|introduction|background|related work|methods?|materials and methods|experimental(?: setup)?|results?|discussion|conclusions?|limitations?|references|acknowledg(?:e)?ments?|appendix|摘要|引言|背景|相关工作|方法|材料与方法|实验|结果|讨论|结论|局限|参考文献|致谢)\s*[:：]?$", s, re.I):
        return True
    if re.match(r"^(?:\d+(?:\.\d+){0,4})\.?\s+[A-Z\u4e00-\u9fff][^\n]{1,90}$", s) and not s.endswith((".", "。", "?", "？", ";", "；", ",")):
        return True
    if re.match(r"^(?:第[一二三四五六七八九十百\d]+[章节部分]|[IVX]+\.)\s*\S.{1,80}$", s):
        return True
    return False


def heading_info(line: str) -> Tuple[int, str]:
    s = line.strip()
    if s.startswith("#"):
        m = re.match(r"^(#{1,6})\s*(.+)$", s)
        if m:
            return len(m.group(1)), m.group(2).strip()
    m = re.match(r"^(\d+(?:\.\d+)*)\.?\s+(.+)$", s)
    if m:
        return min(6, 1 + m.group(1).count(".")), s
    return 1, s


def _trim_span(text: str, start: int, end: int) -> Tuple[str, int, int]:
    raw = text[start:end]
    lead = len(raw) - len(raw.lstrip())
    trail = len(raw) - len(raw.rstrip())
    s2 = start + lead
    e2 = end - trail
    if e2 < s2:
        return "", start, start
    return text[s2:e2], s2, e2


def paragraph_split_generic(
    text: str,
    base_offset: int = 0,
    page: Optional[int] = None,
    markdown: bool = False,
) -> List[Dict[str, Any]]:
    """Split text into paragraph/heading/list chunks with exact char/line spans."""
    paras: List[Dict[str, Any]] = []
    if not text:
        return paras
    lines = text.splitlines(keepends=True)
    line_offsets: List[int] = []
    cursor = 0
    for ln in lines:
        line_offsets.append(cursor)
        cursor += len(ln)

    body_line_start = 0
    if markdown:
        _, fm_end = parse_frontmatter(text)
        if fm_end:
            while body_line_start < len(lines) and line_offsets[body_line_start] < fm_end:
                body_line_start += 1

    section_stack: List[Tuple[int, str]] = []
    buf_start_line: Optional[int] = None
    buf_lines: List[str] = []

    def section_now() -> str:
        return " > ".join(t for _, t in section_stack) if section_stack else ""

    def flush() -> None:
        nonlocal buf_start_line, buf_lines
        if buf_start_line is None or not buf_lines:
            buf_start_line = None
            buf_lines = []
            return
        start_line = buf_start_line
        end_line = start_line + len(buf_lines) - 1
        raw = "".join(buf_lines)
        off_start = line_offsets[start_line]
        txt, s2, e2 = _trim_span(text, off_start, min(len(text), off_start + len(raw)))
        if txt:
            paras.append({
                "paragraph_index": len(paras) + 1,
                "kind": "paragraph",
                "section": section_now(),
                "page": page,
                "text": txt,
                "char_start": base_offset + s2,
                "char_end": base_offset + e2,
                "line_start": start_line + 1,
                "line_end": end_line + 1,
            })
        buf_start_line = None
        buf_lines = []

    i = body_line_start
    in_code = False
    while i < len(lines):
        raw_line = lines[i].rstrip("\r\n")
        stripped = raw_line.strip()
        if markdown and stripped.startswith("```"):
            if not in_code:
                flush()
                in_code = True
                buf_start_line = i
                buf_lines = [lines[i]]
            else:
                buf_lines.append(lines[i])
                flush()
                in_code = False
            i += 1
            continue
        if in_code:
            buf_lines.append(lines[i])
            i += 1
            continue
        if not stripped:
            flush()
            i += 1
            continue
        if looks_like_heading(raw_line):
            flush()
            lvl, title = heading_info(raw_line)
            if re.match(r"^\d", stripped) or markdown or raw_line.lstrip().startswith("#"):
                while section_stack and section_stack[-1][0] >= lvl:
                    section_stack.pop()
                section_stack.append((lvl, title))
            else:
                section_stack = [(1, title)]
            sec = section_now()
            off_start = line_offsets[i]
            txt, s2, e2 = _trim_span(text, off_start, min(len(text), off_start + len(lines[i])))
            if txt:
                paras.append({
                    "paragraph_index": len(paras) + 1,
                    "kind": "heading",
                    "section": sec,
                    "page": page,
                    "text": txt,
                    "char_start": base_offset + s2,
                    "char_end": base_offset + e2,
                    "line_start": i + 1,
                    "line_end": i + 1,
                })
            i += 1
            continue
        if re.match(r"^\s*(?:[-*+]\s+|\d+[.)]\s+)", raw_line):
            flush()
            buf_start_line = i
            buf_lines = [lines[i]]
            flush()
            i += 1
            continue
        if "|" in raw_line and raw_line.strip().startswith("|"):
            flush()
            buf_start_line = i
            while i < len(lines) and "|" in lines[i]:
                buf_lines.append(lines[i])
                i += 1
            flush()
            continue
        if buf_start_line is None:
            buf_start_line = i
            buf_lines = [lines[i]]
        else:
            buf_lines.append(lines[i])
        i += 1
    flush()
    return paras


def split_long_paragraphs(paras: List[Dict[str, Any]], raw_text: str, base_offset: int = 0) -> List[Dict[str, Any]]:
    final: List[Dict[str, Any]] = []
    for p in paras:
        if len(p["text"]) <= 1800 or p["kind"] == "heading":
            final.append(p)
            continue
        rel_start = max(0, p["char_start"] - base_offset)
        rel_end = min(len(raw_text), p["char_end"] - base_offset)
        seg_text = raw_text[rel_start:rel_end]
        sents = split_sentences(seg_text)
        if not sents:
            final.append(p)
            continue
        cur: List[Tuple[str, int, int]] = []
        cur_len = 0

        def emit(buf: List[Tuple[str, int, int]]) -> None:
            if not buf:
                return
            s0 = rel_start + buf[0][1]
            e0 = rel_start + buf[-1][2]
            q = dict(p)
            q["text"] = raw_text[s0:e0]
            q["char_start"] = base_offset + s0
            q["char_end"] = base_offset + e0
            q["part"] = True
            final.append(q)

        for sent in sents:
            if cur and cur_len + len(sent[0]) > 1400:
                emit(cur)
                cur, cur_len = [], 0
            cur.append(sent)
            cur_len += len(sent[0])
        emit(cur)
    for i, p in enumerate(final, 1):
        p["paragraph_index"] = i
    return final


# ---------------------------------------------------------------------------
# Format-specific text extraction
# ---------------------------------------------------------------------------

def extract_markdown_text(raw: str, page: Optional[int] = None) -> Dict[str, Any]:
    fm, _ = parse_frontmatter(raw)
    paras = paragraph_split_generic(raw, base_offset=0, page=page, markdown=True)
    paras = split_long_paragraphs(paras, raw, 0)
    return {"paragraphs": paras, "metadata": fm}


def extract_csv_text(raw: str, delimiter: str = ",") -> Dict[str, Any]:
    paras: List[Dict[str, Any]] = []
    records: List[Dict[str, Any]] = []
    raw_lines = raw.splitlines(keepends=True)
    line_offsets: List[int] = []
    cur = 0
    for ln in raw_lines:
        line_offsets.append(cur)
        cur += len(ln)
    header: List[str] = []
    reader = csv.reader(io.StringIO(raw), delimiter=delimiter)
    prev_line = 0
    idx = 0
    for row in reader:
        start_line = prev_line
        end_line = max(reader.line_num, start_line + 1)
        prev_line = reader.line_num
        if start_line >= len(raw_lines):
            break
        off_start = line_offsets[start_line]
        off_end = line_offsets[end_line - 1] + len(raw_lines[end_line - 1]) if end_line - 1 < len(raw_lines) else len(raw)
        exact = raw[off_start:off_end].rstrip("\r\n")
        if idx == 0:
            header = [c.strip() for c in row]
            rec = {"_row": 1, "columns": header}
        else:
            rec = {"_row": idx + 1}
            for j, cell in enumerate(row):
                col = header[j] if j < len(header) and header[j] else f"col{j+1}"
                rec[col] = cell
            records.append(rec)
        if exact.strip():
            section = ("CSV/TSV columns: " + " | ".join(header)) if header else "CSV/TSV rows"
            paras.append({
                "paragraph_index": len(paras) + 1,
                "kind": "record",
                "section": section,
                "page": None,
                "text": exact.strip(),
                "char_start": off_start,
                "char_end": min(len(raw), off_end),
                "line_start": start_line + 1,
                "line_end": end_line,
            })
        idx += 1
    return {"paragraphs": paras, "records": records, "metadata": {}}


def _json_records_from_obj(obj: Any, prefix: str = "", depth: int = 0) -> List[Tuple[str, Any]]:
    out: List[Tuple[str, Any]] = []
    if depth > 4:
        return [(prefix or "value", obj)]
    if isinstance(obj, list):
        if all(isinstance(x, (str, int, float, bool)) for x in obj):
            return [(prefix or "items", obj)]
        for i, item in enumerate(obj):
            out.extend(_json_records_from_obj(item, f"{prefix}[{i}]" if prefix else f"record {i+1}", depth + 1))
        return out
    if isinstance(obj, dict):
        for key in ("documents", "files", "records", "items", "entries", "questions", "queries", "data"):
            if key in obj and isinstance(obj[key], (list, dict)):
                return _json_records_from_obj(obj[key], prefix or key, depth + 1)
        return [(prefix or "record 1", obj)]
    return [(prefix or "value", obj)]


def extract_json_text(raw: str, jsonl: bool = False) -> Dict[str, Any]:
    records: List[Dict[str, Any]] = []
    paras: List[Dict[str, Any]] = []
    objs: List[Tuple[str, Any]] = []
    if jsonl:
        pos = 0
        for i, line in enumerate(raw.splitlines(keepends=True), 1):
            if not line.strip():
                pos += len(line)
                continue
            try:
                obj = json.loads(line)
            except Exception:
                obj = line.strip()
            objs.append((f"line {i}", obj))
            if isinstance(obj, dict):
                rec = dict(obj); rec["_row"] = i
                records.append(rec)
            text = json.dumps(obj, ensure_ascii=False, sort_keys=True)
            paras.append({
                "paragraph_index": len(paras) + 1, "kind": "record", "section": f"JSONL line {i}",
                "page": None, "text": line.strip(),
                "char_start": pos, "char_end": pos + len(line.strip()), "line_start": i, "line_end": i,
            })
            pos += len(line)
    else:
        try:
            obj = json.loads(raw)
        except Exception:
            obj = None
        if obj is not None:
            objs = _json_records_from_obj(obj)
            if isinstance(obj, list) and obj and isinstance(obj[0], dict):
                for i, rec in enumerate(obj):
                    if isinstance(rec, dict):
                        r = dict(rec); r.setdefault("_row", i + 1); records.append(r)
            elif isinstance(obj, dict):
                for key in ("documents", "files", "records", "items", "entries", "data", "metadata"):
                    if isinstance(obj.get(key), list) and obj[key] and isinstance(obj[key][0], dict):
                        for i, rec in enumerate(obj[key]):
                            if isinstance(rec, dict):
                                r = dict(rec); r.setdefault("_row", i + 1); records.append(r)
                        break
    for idx, (label, val) in enumerate(objs, 1):
        if isinstance(val, (dict, list)):
            text = f"{label}: " + json.dumps(val, ensure_ascii=False, sort_keys=True)
        else:
            text = f"{label}: {val}"
        paras.append({
            "paragraph_index": len(paras) + 1, "kind": "record", "section": "JSON records",
            "page": None, "text": text,
            "char_start": 0, "char_end": len(text), "line_start": idx, "line_end": idx,
        })
    if not paras and raw.strip():
        paras = paragraph_split_generic(raw, 0)
    search_pos = 0
    for p in paras:
        needle = p["text"][:80]
        idx = raw.find(needle, search_pos)
        if idx >= 0:
            p["char_start"] = idx
            p["char_end"] = min(len(raw), idx + len(p["text"]))
            p["line_start"] = raw[:idx].count("\n") + 1
            p["line_end"] = raw[:p["char_end"]].count("\n") + 1
            search_pos = max(search_pos, idx)
    return {"paragraphs": paras, "records": records, "metadata": {}}


class _HTMLTextParser(HTMLParser):
    BLOCKS = {"p", "div", "section", "article", "li", "tr", "br", "h1", "h2", "h3", "h4", "h5", "h6", "blockquote", "pre", "td", "th", "title"}
    SKIP = {"script", "style", "noscript", "svg"}

    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.blocks: List[Tuple[str, str]] = []
        self.cur_tag: Optional[str] = None
        self.cur: List[str] = []
        self.skip_depth = 0

    def handle_starttag(self, tag: str, attrs: Any) -> None:
        tag = tag.lower()
        if tag in self.SKIP:
            self.skip_depth += 1
            return
        if self.skip_depth:
            return
        if tag in self.BLOCKS:
            self._flush()
            self.cur_tag = tag
        elif tag == "meta":
            ad = dict(attrs)
            name = (ad.get("name") or ad.get("property") or "").lower()
            if name in ("author", "citation_title", "citation_author", "citation_publication_date", "description"):
                self.blocks.append(("meta:" + name, ad.get("content", "")))

    def handle_endtag(self, tag: str) -> None:
        tag = tag.lower()
        if tag in self.SKIP:
            self.skip_depth = max(0, self.skip_depth - 1)
            return
        if self.skip_depth:
            return
        if tag in self.BLOCKS and self.cur_tag == tag:
            self._flush()

    def handle_data(self, data: str) -> None:
        if self.skip_depth:
            return
        if self.cur_tag:
            self.cur.append(data)
        elif data.strip():
            self.cur_tag = "text"
            self.cur.append(data)

    def _flush(self) -> None:
        txt = norm_ws("".join(self.cur))
        if txt:
            self.blocks.append((self.cur_tag or "text", txt))
        self.cur = []
        self.cur_tag = None


def extract_html_text(raw: str) -> Dict[str, Any]:
    parser = _HTMLTextParser()
    try:
        parser.feed(raw)
        parser.close()
        parser._flush()
    except Exception:
        pass
    paras: List[Dict[str, Any]] = []
    raw_built = ""
    current_section = ""
    for tag, txt in parser.blocks:
        if tag.startswith("meta:"):
            continue
        if tag in ("h1", "h2", "h3", "h4", "h5", "h6"):
            current_section = txt[:120]
            kind = "heading"
        else:
            kind = "paragraph"
        if raw_built:
            raw_built += "\n\n"
        start = len(raw_built)
        raw_built += txt
        end = len(raw_built)
        paras.append({
            "paragraph_index": len(paras) + 1, "kind": kind, "section": current_section,
            "page": None, "text": txt, "char_start": start, "char_end": end,
            "line_start": raw_built[:start].count("\n") + 1,
            "line_end": raw_built[:end].count("\n") + 1,
        })
    if not paras:
        plain = _html.unescape(norm_ws(re.sub(r"<[^>]+>", " ", raw)))
        raw_built = plain
        paras = paragraph_split_generic(plain, 0)
    return {"raw_text": raw_built, "paragraphs": paras, "metadata": {}, "extractor": "html.parser"}


# ---------------------------------------------------------------------------
# PDF / Office extraction
# ---------------------------------------------------------------------------

def _run(cmd: List[str], timeout: int = 90) -> Tuple[int, bytes, bytes]:
    try:
        proc = subprocess.run(cmd, capture_output=True, timeout=timeout)
        return proc.returncode, proc.stdout or b"", proc.stderr or b""
    except Exception as exc:
        return -1, b"", str(exc).encode("utf-8", "replace")


def _meaningful_chars(text: str) -> int:
    return sum(1 for ch in (text or "") if ch.isalnum() or "\u4e00" <= ch <= "\u9fff")


def _parse_pdfinfo(out: bytes) -> Dict[str, Any]:
    info: Dict[str, Any] = {}
    for line in decode_bytes(out)["text"].splitlines():
        if ":" in line:
            k, v = line.split(":", 1)
            key = k.strip().lower()
            val = v.strip()
            if key in ("title", "author", "subject", "keywords", "creator", "producer", "creationdate", "moddate", "pages", "encrypted", "page size", "pdf version"):
                info[key] = val
    return info


def extract_pdf(path: Path, workdir: Optional[Path] = None) -> Dict[str, Any]:
    warnings: List[str] = []
    meta: Dict[str, Any] = {}
    pages: List[str] = []
    backend = None
    ocr_used = False
    pdfinfo_available = bool(shutil.which("pdfinfo"))
    encrypted = False
    if pdfinfo_available:
        rc, out, err = _run(["pdfinfo", str(path)], 30)
        if rc == 0:
            meta = _parse_pdfinfo(out)
            encrypted = str(meta.get("encrypted", "no")).lower().startswith("yes")
            if encrypted:
                warnings.append("pdfinfo reports an encrypted PDF; trying available readers")
    text_cmd = shutil.which("pdftotext")
    if text_cmd:
        for args in (["-layout"], []):
            rc, out, err = _run([text_cmd] + args + [str(path), "-"], 90)
            if rc == 0 and out:
                decoded = decode_bytes(out)["text"]
                candidate = decoded.split("\f")
                if candidate and candidate[-1].strip() == "":
                    candidate = candidate[:-1]
                if sum(_meaningful_chars(p) for p in candidate) >= 20:
                    pages = candidate
                    backend = "pdftotext" + ("-layout" if args else "")
                    break
    if not pages:
        # Optional Python libraries (PyMuPDF, pypdf, pdfplumber) if installed.
        for libname in ("fitz", "pypdf", "PyPDF2", "pdfplumber"):
            try:
                if libname == "fitz":
                    import fitz  # type: ignore
                    doc = fitz.open(str(path))
                    if getattr(doc, "needs_pass", False):
                        encrypted = True
                    pages = [page.get_text("text") or "" for page in doc]
                    doc.close()
                elif libname == "pypdf":
                    from pypdf import PdfReader  # type: ignore
                    reader = PdfReader(str(path))
                    encrypted = bool(getattr(reader, "is_encrypted", False))
                    pages = [(p.extract_text() or "") for p in reader.pages]
                elif libname == "PyPDF2":
                    import PyPDF2  # type: ignore
                    reader = PyPDF2.PdfReader(str(path))
                    encrypted = bool(getattr(reader, "is_encrypted", False))
                    pages = [(p.extract_text() or "") for p in reader.pages]
                else:
                    import pdfplumber  # type: ignore
                    with pdfplumber.open(str(path)) as pdf:
                        pages = [(p.extract_text() or "") for p in pdf.pages]
                if sum(_meaningful_chars(p) for p in pages) >= 20:
                    backend = "python:" + libname
                    break
            except Exception:
                pages = []
                continue
    if not pages or sum(_meaningful_chars(p) for p in pages) < 20:
        # OCR fallback only when tools exist.
        if shutil.which("pdftoppm") and shutil.which("tesseract"):
            try:
                tmpdir = Path(tempfile.mkdtemp(prefix="kb_ocr_", dir=str(workdir) if workdir and Path(workdir).exists() else None))
                # detect languages
                rc, lout, _ = _run(["tesseract", "--list-langs"], 20)
                langs = decode_bytes(lout)["text"]
                lang_arg = "eng+chi_sim" if "chi_sim" in langs and "eng" in langs else ("eng" if "eng" in langs else "")
                max_pages = 30
                for pno in range(1, max_pages + 1):
                    prefix = tmpdir / f"page_{pno}"
                    rc1, _, _ = _run(["pdftoppm", "-f", str(pno), "-l", str(pno), "-singlefile", "-png", "-r", "200", str(path), str(prefix)], 90)
                    img = prefix.with_suffix(".png")
                    if rc1 != 0 or not img.exists():
                        break
                    cmd = ["tesseract", str(img), "stdout"]
                    if lang_arg:
                        cmd += ["-l", lang_arg]
                    rc2, tout, _ = _run(cmd, 90)
                    if rc2 == 0:
                        pages.append(decode_bytes(tout)["text"])
                        ocr_used = True
                    else:
                        pages.append("")
                    try:
                        img.unlink()
                    except OSError:
                        pass
                if ocr_used:
                    backend = "pdftoppm+tesseract"
                    warnings.append("PDF had no usable text layer; OCR was applied and confidence should be treated as low")
                try:
                    tmpdir.rmdir()
                except OSError:
                    pass
            except Exception as exc:
                warnings.append(f"OCR fallback failed: {exc}")
    meaningful = sum(_meaningful_chars(p) for p in pages)
    if meaningful < 20:
        return {
            "status": "no_text_layer" if not encrypted else "encrypted",
            "reason": "PDF has no extractable text layer" + (" and is encrypted" if encrypted else ""),
            "raw_text": "", "paragraphs": [], "metadata": meta, "records": [],
            "extractor": backend or ("pdfinfo" if pdfinfo_available else "none"),
            "warnings": warnings, "ocr_used": ocr_used, "ocr_confidence": "low" if ocr_used else None,
        }
    # Assemble raw text and page-aware paragraphs.
    raw_parts: List[str] = []
    paras: List[Dict[str, Any]] = []
    cursor = 0
    for idx, page_text in enumerate(pages):
        page_text = page_text.replace("\r\n", "\n").replace("\r", "\n")
        if raw_parts:
            raw_parts.append("\n\n")
            cursor += 2
        start = cursor
        raw_parts.append(page_text)
        cursor += len(page_text)
        page_paras = paragraph_split_generic(page_text, base_offset=start, page=idx + 1)
        paras.extend(page_paras)
    raw_text = "".join(raw_parts)
    paras = split_long_paragraphs(paras, raw_text, 0)
    for i, p in enumerate(paras, 1):
        p["paragraph_index"] = i
    return {
        "status": "ok", "reason": None, "raw_text": raw_text, "paragraphs": paras,
        "metadata": meta, "records": [], "extractor": backend,
        "warnings": warnings, "ocr_used": ocr_used, "ocr_confidence": "low" if ocr_used else None,
    }


def _xml_local(tag: str) -> str:
    return tag.rsplit("}", 1)[-1] if "}" in tag else tag


def _zip_core_props(zf: zipfile.ZipFile) -> Dict[str, Any]:
    props: Dict[str, Any] = {}
    for name in ("docProps/core.xml", "docProps/app.xml"):
        if name not in zf.namelist():
            continue
        try:
            root = ET.fromstring(zf.read(name))
            for el in root.iter():
                local = _xml_local(el.tag).lower()
                text = (el.text or "").strip()
                if not text:
                    continue
                if local in ("title", "creator", "subject", "description", "keywords", "created", "modified", "lastmodifiedby", "company", "application"):
                    props[local] = text
        except Exception:
            continue
    return props


def _build_raw_from_blocks(blocks: List[Dict[str, Any]], start_page: Optional[int] = None) -> Tuple[str, List[Dict[str, Any]]]:
    raw = ""
    paras: List[Dict[str, Any]] = []
    for b in blocks:
        text = b.get("text", "")
        if not text.strip():
            continue
        if raw:
            raw += "\n\n"
        start = len(raw)
        raw += text
        end = len(raw)
        paras.append({
            "paragraph_index": len(paras) + 1,
            "kind": b.get("kind", "paragraph"),
            "section": b.get("section", ""),
            "page": b.get("page", start_page),
            "text": text,
            "char_start": start,
            "char_end": end,
            "line_start": raw[:start].count("\n") + 1,
            "line_end": raw[:end].count("\n") + 1,
        })
    return raw, paras


def extract_docx(path: Path) -> Dict[str, Any]:
    warnings: List[str] = []
    try:
        with zipfile.ZipFile(path) as zf:
            names = set(zf.namelist())
            if "word/document.xml" not in names:
                return {"status": "corrupt", "reason": "zip is not a Word document (missing word/document.xml)", "raw_text": "", "paragraphs": [], "metadata": {}, "records": [], "extractor": "zip+xml", "warnings": warnings, "ocr_used": False}
            meta = _zip_core_props(zf)
            root = ET.fromstring(zf.read("word/document.xml"))
    except Exception as exc:
        return {"status": "corrupt", "reason": f"cannot open DOCX: {exc}", "raw_text": "", "paragraphs": [], "metadata": {}, "records": [], "extractor": "zip+xml", "warnings": warnings, "ocr_used": False}
    body = None
    for el in root.iter():
        if _xml_local(el.tag) == "body":
            body = el
            break
    blocks: List[Dict[str, Any]] = []
    section_stack: List[Tuple[int, str]] = []
    current_section = ""
    table_idx = 0

    def paragraph_text(p: ET.Element) -> Tuple[str, Optional[str], Optional[int]]:
        style = None
        for el in p.iter():
            if _xml_local(el.tag) == "pStyle":
                for k, v in el.attrib.items():
                    if _xml_local(k) == "val":
                        style = v
                        break
            if style:
                break
        texts: List[str] = []
        for el in p.iter():
            if _xml_local(el.tag) == "t" and el.text:
                texts.append(el.text)
            elif _xml_local(el.tag) == "tab":
                texts.append("\t")
            elif _xml_local(el.tag) == "br":
                texts.append(" ")
        txt = "".join(texts).strip()
        lvl = None
        if style:
            m = re.search(r"(\d+)", style)
            lvl = int(m.group(1)) if m else 1
        return txt, style, lvl

    if body is not None:
        for child in list(body):
            local = _xml_local(child.tag)
            if local == "p":
                txt, style, lvl = paragraph_text(child)
                if not txt:
                    continue
                is_heading = bool(style and re.search(r"(?i)(heading|标题|title)", style))
                if is_heading:
                    slvl = lvl or 1
                    while section_stack and section_stack[-1][0] >= slvl:
                        section_stack.pop()
                    section_stack.append((slvl, txt[:120]))
                    current_section = " > ".join(t for _, t in section_stack)
                    blocks.append({"kind": "heading", "section": current_section, "text": txt})
                else:
                    blocks.append({"kind": "paragraph", "section": current_section, "text": txt})
            elif local == "tbl":
                table_idx += 1
                for ridx, tr in enumerate([e for e in child.iter() if _xml_local(e.tag) == "tr"], 1):
                    cells: List[str] = []
                    for tc in [e for e in tr if _xml_local(e.tag) == "tc"]:
                        cell_txt = "".join((t.text or "") for t in tc.iter() if _xml_local(t.tag) == "t").strip()
                        cells.append(cell_txt)
                    row_txt = f"Table {table_idx} row {ridx}: " + " | ".join(cells)
                    if any(c.strip() for c in cells):
                        blocks.append({"kind": "table_row", "section": current_section, "text": row_txt})
    raw, paras = _build_raw_from_blocks(blocks)
    return {"status": "ok" if paras else "empty", "reason": None if paras else "DOCX contains no extractable text", "raw_text": raw, "paragraphs": paras, "metadata": meta, "records": [], "extractor": "zip+xml", "warnings": warnings, "ocr_used": False}


def extract_pptx(path: Path) -> Dict[str, Any]:
    warnings: List[str] = []
    try:
        with zipfile.ZipFile(path) as zf:
            names = zf.namelist()
            if "ppt/presentation.xml" not in names:
                return {"status": "corrupt", "reason": "zip is not a PowerPoint document", "raw_text": "", "paragraphs": [], "metadata": {}, "records": [], "extractor": "zip+xml", "warnings": warnings, "ocr_used": False}
            meta = _zip_core_props(zf)
            slide_names = []
            for n in names:
                m = re.match(r"ppt/slides/slide(\d+)\.xml$", n)
                if m:
                    slide_names.append((int(m.group(1)), n))
            slide_names.sort()
            blocks: List[Dict[str, Any]] = []
            for num, name in slide_names:
                root = ET.fromstring(zf.read(name))
                title = ""
                slide_blocks: List[Dict[str, Any]] = []
                for p in [e for e in root.iter() if _xml_local(e.tag) == "p"]:
                    txt = "".join((t.text or "") for t in p.iter() if _xml_local(t.tag) == "t").strip()
                    if not txt:
                        continue
                    is_title = any(_xml_local(e.tag) == "ph" and any(_xml_local(k) == "type" and v in ("title", "ctrTitle") for k, v in e.attrib.items()) for e in p.iter())
                    if is_title and not title:
                        title = txt
                    slide_blocks.append({"kind": "heading" if is_title else "paragraph", "section": f"Slide {num}", "page": num, "text": txt})
                blocks.extend(slide_blocks)
    except Exception as exc:
        return {"status": "corrupt", "reason": f"cannot open PPTX: {exc}", "raw_text": "", "paragraphs": [], "metadata": {}, "records": [], "extractor": "zip+xml", "warnings": warnings, "ocr_used": False}
    raw, paras = _build_raw_from_blocks(blocks)
    if "title" not in meta and blocks:
        first_head = next((b["text"] for b in blocks if b.get("kind") == "heading"), None)
        if first_head:
            meta["title"] = first_head
    return {"status": "ok" if paras else "empty", "reason": None if paras else "PPTX contains no extractable text", "raw_text": raw, "paragraphs": paras, "metadata": meta, "records": [], "extractor": "zip+xml", "warnings": warnings, "ocr_used": False}


def _col_letter(index: int) -> str:
    s = ""
    while index > 0:
        index, rem = divmod(index - 1, 26)
        s = chr(65 + rem) + s
    return s


def extract_xlsx(path: Path) -> Dict[str, Any]:
    warnings: List[str] = []
    try:
        with zipfile.ZipFile(path) as zf:
            names = set(zf.namelist())
            if "xl/workbook.xml" not in names:
                return {"status": "corrupt", "reason": "zip is not an Excel workbook", "raw_text": "", "paragraphs": [], "metadata": {}, "records": [], "extractor": "zip+xml", "warnings": warnings, "ocr_used": False}
            meta = _zip_core_props(zf)
            shared: List[str] = []
            if "xl/sharedStrings.xml" in names:
                try:
                    sroot = ET.fromstring(zf.read("xl/sharedStrings.xml"))
                    for si in sroot:
                        if _xml_local(si.tag) == "si":
                            shared.append("".join((t.text or "") for t in si.iter() if _xml_local(t.tag) == "t"))
                except Exception:
                    pass
            # relationships
            rels: Dict[str, str] = {}
            if "xl/_rels/workbook.xml.rels" in names:
                try:
                    rroot = ET.fromstring(zf.read("xl/_rels/workbook.xml.rels"))
                    for rel in rroot:
                        if _xml_local(rel.tag) == "Relationship":
                            rid = rel.attrib.get("Id")
                            target = rel.attrib.get("Target", "")
                            if rid:
                                rels[rid] = target
                except Exception:
                    pass
            wb = ET.fromstring(zf.read("xl/workbook.xml"))
            sheets: List[Tuple[str, str]] = []
            for el in wb.iter():
                if _xml_local(el.tag) == "sheet":
                    sname = el.attrib.get("name", "Sheet")
                    rid = None
                    for k, v in el.attrib.items():
                        if _xml_local(k) == "id":
                            rid = v
                    target = rels.get(rid or "", "")
                    target = target.lstrip("/")
                    if not target.startswith("xl/"):
                        target = "xl/" + target
                    if target in names:
                        sheets.append((sname, target))
    except Exception as exc:
        return {"status": "corrupt", "reason": f"cannot open XLSX: {exc}", "raw_text": "", "paragraphs": [], "metadata": {}, "records": [], "extractor": "zip+xml", "warnings": warnings, "ocr_used": False}
    raw_parts: List[str] = []
    paras: List[Dict[str, Any]] = []
    records: List[Dict[str, Any]] = []
    cursor = 0
    for sheet_idx, (sname, target) in enumerate(sheets, 1):
        try:
            with zipfile.ZipFile(path) as zf:
                root = ET.fromstring(zf.read(target))
        except Exception as exc:
            warnings.append(f"sheet {sname} parse failed: {exc}")
            continue
        rows: List[List[str]] = []
        for row_el in [e for e in root.iter() if _xml_local(e.tag) == "row"]:
            row_vals: List[str] = []
            for c in [e for e in row_el if _xml_local(e.tag) == "c"]:
                ref = c.attrib.get("r", "")
                ctype = c.attrib.get("t", "")
                val = ""
                for ch in c:
                    if _xml_local(ch.tag) == "v" and ch.text is not None:
                        val = ch.text
                    elif _xml_local(ch.tag) == "is":
                        val = "".join((t.text or "") for t in ch.iter() if _xml_local(t.tag) == "t")
                if ctype == "s":
                    try:
                        val = shared[int(val)]
                    except Exception:
                        pass
                elif ctype == "b":
                    val = "TRUE" if val in ("1", "true", "True") else "FALSE"
                row_vals.append(val)
            rows.append(row_vals)
        header: List[str] = []
        if rows:
            header = [h.strip() if h.strip() else _col_letter(i + 1) for i, h in enumerate(rows[0])]
        for ridx, row in enumerate(rows, 1):
            parts: List[str] = []
            for ci, val in enumerate(row):
                if not str(val).strip():
                    continue
                col = header[ci] if ci < len(header) and header[ci] and ridx > 1 else _col_letter(ci + 1)
                parts.append(f"{col}={str(val).strip()}")
            if not parts:
                continue
            txt = f"Sheet '{sname}' row {ridx}: " + "; ".join(parts)
            if raw_parts:
                raw_parts.append("\n\n")
                cursor += 2
            start = cursor
            raw_parts.append(txt)
            cursor += len(txt)
            paras.append({
                "paragraph_index": len(paras) + 1, "kind": "record", "section": f"Sheet {sname}",
                "page": sheet_idx, "text": txt, "char_start": start, "char_end": cursor,
                "line_start": len(raw_parts) + 1, "line_end": len(raw_parts) + 1,
            })
            if ridx > 1 and header:
                rec: Dict[str, Any] = {"_sheet": sname, "_row": ridx}
                for ci, val in enumerate(row):
                    if ci < len(header) and header[ci]:
                        rec[header[ci]] = val
                records.append(rec)
    raw_text = "".join(raw_parts)
    return {"status": "ok" if paras else "empty", "reason": None if paras else "XLSX contains no extractable cells", "raw_text": raw_text, "paragraphs": paras, "metadata": meta, "records": records, "extractor": "zip+xml", "warnings": warnings, "ocr_used": False}


def _try_external_document_convert(path: Path, workdir: Optional[Path] = None) -> Optional[str]:
    ext = path.suffix.lower()
    candidates: List[List[str]] = []
    if ext in (".doc", ".docx"):
        if shutil.which("antiword"):
            candidates.append(["antiword", str(path)])
        if shutil.which("catdoc"):
            candidates.append(["catdoc", str(path)])
    if shutil.which("pandoc"):
        candidates.append(["pandoc", str(path), "-t", "plain"])
    if shutil.which("libreoffice"):
        candidates.append(["libreoffice", "--headless", "--convert-to", "txt", "--outdir", str(workdir or tempfile.gettempdir()), str(path)])
    for cmd in candidates:
        rc, out, _ = _run(cmd, 60)
        if rc == 0 and out:
            text = decode_bytes(out)["text"].strip()
            if text:
                return text
    return None


def extract_document(path: Path, kind: str, ext: str, workdir: Optional[Path] = None) -> Dict[str, Any]:
    """Extract text + paragraph coordinates. Never fabricates content."""
    empty_result = {"status": "unsupported", "reason": "unsupported file type", "raw_text": "", "paragraphs": [], "metadata": {}, "records": [], "extractor": "none", "warnings": [], "ocr_used": False}
    try:
        size = path.stat().st_size
    except OSError as exc:
        return {**empty_result, "status": "unreadable", "reason": str(exc)}
    if size == 0:
        return {**empty_result, "status": "empty", "reason": "file is empty (0 bytes)"}
    if kind in ("pdf_corrupt", "office_corrupt", "zip_corrupt", "corrupt"):
        return {**empty_result, "status": "corrupt", "reason": f"file signature/extension indicates a corrupt {kind}"}
    if kind == "pdf":
        return extract_pdf(path, workdir)
    if kind == "docx":
        res = extract_docx(path)
        if res["status"] == "corrupt":
            alt = _try_external_document_convert(path, workdir)
            if alt:
                paras = paragraph_split_generic(alt, 0)
                return {"status": "ok", "reason": None, "raw_text": alt, "paragraphs": paras, "metadata": {}, "records": [], "extractor": "external-converter", "warnings": [res["reason"]], "ocr_used": False}
        return res
    if kind == "pptx":
        return extract_pptx(path)
    if kind == "xlsx":
        return extract_xlsx(path)
    if kind in ("legacy_doc", "legacy_xls", "legacy_ppt", "ole_legacy"):
        alt = _try_external_document_convert(path, workdir)
        if alt:
            paras = paragraph_split_generic(alt, 0)
            return {"status": "ok", "reason": None, "raw_text": alt, "paragraphs": paras, "metadata": {}, "records": [], "extractor": "external-converter", "warnings": [], "ocr_used": False}
        return {**empty_result, "status": "unsupported_legacy_office", "reason": "legacy Office file and no converter (antiword/catdoc/pandoc/libreoffice) is available"}
    if kind == "image":
        if shutil.which("tesseract"):
            rc, out, _ = _run(["tesseract", str(path), "stdout"], 120)
            if rc == 0 and out:
                txt = decode_bytes(out)["text"]
                if _meaningful_chars(txt) >= 10:
                    paras = paragraph_split_generic(txt, 0)
                    return {"status": "ok", "reason": None, "raw_text": txt, "paragraphs": paras, "metadata": {}, "records": [], "extractor": "tesseract", "warnings": ["OCR text: treat character accuracy as low"], "ocr_used": True, "ocr_confidence": "low"}
        return {**empty_result, "status": "unsupported_image_no_ocr", "reason": "image file and OCR text was not produced"}
    if kind == "zip_archive":
        try:
            with zipfile.ZipFile(path) as zf:
                members = [m for m in zf.infolist() if not m.is_dir() and m.file_size <= 2 * 1024 * 1024][:50]
                blocks: List[Dict[str, Any]] = []
                for m in members:
                    pext = Path(m.filename).suffix.lower()
                    if pext in TEXT_EXTS or pext in (".md", ".csv", ".tsv", ".json", ".txt"):
                        raw_b = zf.read(m)
                        dec = decode_bytes(raw_b)
                        for p in paragraph_split_generic(dec["text"], 0):
                            blocks.append({"kind": p["kind"], "section": m.filename, "text": p["text"]})
                if blocks:
                    raw, paras = _build_raw_from_blocks(blocks)
                    return {"status": "ok", "reason": None, "raw_text": raw, "paragraphs": paras, "metadata": {"archive_members": [m.filename for m in members]}, "records": [], "extractor": "zip-container", "warnings": ["text extracted from archive members; member paths preserved in section names"], "ocr_used": False}
        except Exception:
            pass
        return {**empty_result, "status": "unsupported_archive", "reason": "archive contains no supported text members"}
    if kind in ("sqlite", "index_binary"):
        return {**empty_result, "status": "index_binary", "reason": "existing binary index detected; audited and rebuilt rather than trusted blindly"}
    if kind == "binary" or kind in ("archive",):
        return {**empty_result, "status": "unsupported_binary", "reason": f"binary {kind} cannot be safely extracted as text"}
    # Text-like formats
    try:
        with open(path, "rb") as fh:
            data = fh.read(MAX_EXTRACT_BYTES + 1)
    except PermissionError as exc:
        return {**empty_result, "status": "permission_denied", "reason": str(exc)}
    except OSError as exc:
        return {**empty_result, "status": "unreadable", "reason": str(exc)}
    warnings: List[str] = []
    if len(data) > MAX_EXTRACT_BYTES:
        data = data[:MAX_EXTRACT_BYTES]
        warnings.append(f"file truncated at {MAX_EXTRACT_BYTES} bytes for extraction")
    dec = decode_bytes(data)
    raw = dec["text"].replace("\r\n", "\n").replace("\r", "\n")
    if dec["recovered"]:
        warnings.append(f"text decoded using fallback encoding {dec['encoding']}" + (" (lossy)" if dec["lossy"] else ""))
    if not raw.strip():
        return {**empty_result, "status": "empty", "reason": "file contains no readable text", "encoding": dec["encoding"], "warnings": warnings}
    meta: Dict[str, Any] = {}
    records: List[Dict[str, Any]] = []
    if kind == "markdown":
        res = extract_markdown_text(raw)
        meta = res.get("metadata") or {}
        paras = res["paragraphs"]
        raw_text = raw
        extractor = "markdown"
    elif kind in ("csv", "tsv"):
        res = extract_csv_text(raw, "\t" if kind == "tsv" else ",")
        paras = res["paragraphs"]
        records = res.get("records") or []
        raw_text = raw
        extractor = kind
    elif kind in ("json", "jsonl"):
        res = extract_json_text(raw, jsonl=(kind == "jsonl"))
        paras = res["paragraphs"]
        records = res.get("records") or []
        raw_text = raw
        extractor = kind
    elif kind == "html":
        res = extract_html_text(raw)
        paras = res["paragraphs"]
        raw_text = res.get("raw_text") or raw
        extractor = "html.parser"
    elif kind in ("yaml",):
        parsed = parse_simple_yaml(raw)
        meta = parsed if isinstance(parsed, dict) else {}
        paras = paragraph_split_generic(raw, 0)
        paras = split_long_paragraphs(paras, raw, 0)
        raw_text = raw
        extractor = "yaml"
    else:
        paras = paragraph_split_generic(raw, 0)
        paras = split_long_paragraphs(paras, raw, 0)
        raw_text = raw
        extractor = kind
    if not paras:
        return {"status": "empty", "reason": "no paragraphs extracted", "raw_text": raw_text, "paragraphs": [], "metadata": meta, "records": records, "extractor": extractor, "warnings": warnings, "encoding": dec["encoding"], "encoding_recovered": dec["recovered"], "lossy": dec["lossy"], "ocr_used": False}
    return {
        "status": "ok", "reason": None, "raw_text": raw_text, "paragraphs": paras, "metadata": meta,
        "records": records, "extractor": extractor, "warnings": warnings,
        "encoding": dec["encoding"], "encoding_recovered": dec["recovered"], "lossy": dec["lossy"], "ocr_used": False,
    }


# ---------------------------------------------------------------------------
# Discovery, case parsing, and questions
# ---------------------------------------------------------------------------

_MATERIAL_KEYS = [
    "materials", "material_paths", "input_files", "library", "library_root", "library_dir",
    "corpus", "corpus_dir", "source_files", "sources", "inputs", "input_dir", "data_dir",
    "documents", "files", "paths", "roots", "metadata_file", "metadata_path", "catalog_file",
    "catalog_path", "index_file", "index_path", "version_notes_file", "version_notes_path",
    "register_file", "manifest_file",
]


def _paths_from_value(val: Any) -> List[str]:
    out: List[str] = []
    if isinstance(val, str):
        if val.strip():
            out.append(val.strip())
    elif isinstance(val, list):
        for item in val:
            out.extend(_paths_from_value(item))
    elif isinstance(val, dict):
        for k in ("path", "file", "file_path", "rel_path", "filename", "location", "dir", "directory", "root"):
            if k in val:
                out.extend(_paths_from_value(val[k]))
                break
    return out


def extract_declared_material_paths(case_data: Dict[str, Any]) -> List[str]:
    paths: List[str] = []
    if not isinstance(case_data, dict):
        return paths
    containers: List[Dict[str, Any]] = [case_data]
    for k in ("input", "materials_spec", "library_spec", "data"):
        if isinstance(case_data.get(k), dict):
            containers.append(case_data[k])
    for obj in containers:
        for k in _MATERIAL_KEYS:
            if k in obj:
                val = obj[k]
                # documents/files may be list of metadata dicts; still resolve path fields
                paths.extend(_paths_from_value(val))
    return dedupe_preserve(paths)


def _is_excluded_path(p: Path, work: Optional[Path], out: Optional[Path]) -> bool:
    try:
        rp = p.resolve(strict=False)
    except OSError:
        rp = p
    for base in (work, out):
        if base is not None:
            try:
                rb = base.resolve(strict=False)
                if str(rp).lower().startswith(str(rb).lower()):
                    return True
            except OSError:
                pass
    return False


def discover_inputs(root: Path, case_data: Dict[str, Any], case_path: Path, work: Optional[Path] = None, out: Optional[Path] = None) -> Dict[str, Any]:
    root = root.resolve()
    declared_raw = extract_declared_material_paths(case_data)
    declared_resolved: List[Path] = []
    missing_declared: List[str] = []
    for raw in declared_raw:
        if any(ch in str(raw) for ch in "*?["):
            matches = []
            try:
                matches.extend(Path(root).glob(str(raw)))
            except Exception:
                pass
            try:
                matches.extend(Path(case_path.parent).glob(str(raw)))
            except Exception:
                pass
            if matches:
                declared_resolved.extend(m.resolve() for m in matches)
                continue
            missing_declared.append(str(raw))
            continue
        cand = Path(raw)
        if not cand.is_absolute():
            trials = [root / raw, case_path.parent / raw]
            found = next((t for t in trials if t.exists()), None)
            if found is None:
                missing_declared.append(raw)
                continue
            cand = found
        if cand.exists():
            declared_resolved.append(cand.resolve())
        else:
            missing_declared.append(raw)

    def is_declared(p: Path) -> bool:
        if not declared_resolved:
            return True
        rp = str(p.resolve(strict=False)).lower()
        for d in declared_resolved:
            ds = str(d).lower()
            if rp == ds or is_path_within(p, d):
                return True
        return False

    control_files: List[Dict[str, Any]] = []
    material_paths: List[Path] = []
    seen = set()
    # Always inventory the task control files even when materials are scoped to a subdirectory.
    for cp in [root / "case.json", root / "task.md", root / "environment" / "resources.yaml", Path(case_path)]:
        if not cp.exists() or not cp.is_file():
            continue
        try:
            crel = cp.resolve(strict=False).relative_to(root).as_posix()
        except Exception:
            crel = cp.name
        if any(x.get("rel_path") == crel for x in control_files):
            continue
        control_files.append({
            "path": str(cp), "rel_path": crel, "name": cp.name,
            "size_bytes": cp.stat().st_size, "sha256": sha256_file(cp),
        })
    roots_to_walk: List[Path] = list(declared_resolved) if declared_resolved else [root]
    if declared_resolved:
        # Also include explicit top-level register/index/notes files even when only a library directory is declared.
        try:
            for p in root.iterdir():
                if not p.is_file():
                    continue
                lname = p.name.lower()
                if lname in CONTROL_NAMES:
                    continue
                if re.search(r"(?i)(metadata|catalog|manifest|registry|index|inventory|version|changelog|notes|readme|\u5143\u6570\u636e|\u6e05\u5355|\u6743\u9650)(\.[a-z0-9]+)?$", lname):
                    roots_to_walk.append(p)
        except OSError:
            pass
    for base in roots_to_walk:
        if not base.exists():
            continue
        if base.is_file():
            candidates = [base]
        else:
            candidates = []
            for dirpath, dirnames, filenames in os.walk(base, followlinks=False):
                dp = Path(dirpath)
                dirnames[:] = [dn for dn in dirnames if dn not in EXCLUDE_DIRS and not _is_excluded_path(dp / dn, work, out)]
                for fn in filenames:
                    if fn.lower() in (".ds_store", "thumbs.db", "desktop.ini"):
                        continue
                    candidates.append(dp / fn)
        for p in candidates:
            if _is_excluded_path(p, work, out):
                continue
            try:
                rel = p.resolve(strict=False).relative_to(root).as_posix()
            except Exception:
                rel = p.as_posix()
            lname = p.name.lower()
            is_control = (rel in CONTROL_REL_PATHS) or (p.parent.resolve() == root and lname in CONTROL_NAMES)
            if is_control:
                key = str(p.resolve(strict=False)).lower()
                if key not in seen:
                    seen.add(key)
                    if not any(x.get("rel_path") == rel for x in control_files):
                        control_files.append({"path": str(p), "rel_path": rel, "name": p.name, "size_bytes": p.stat().st_size if p.exists() else None, "sha256": sha256_file(p) if p.exists() else None})
                continue
            key = str(p.resolve(strict=False)).lower() if not p.is_symlink() else f"symlink:{p}"
            if key in seen:
                continue
            seen.add(key)
            material_paths.append(p)
    material_paths.sort(key=lambda x: x.as_posix().lower())
    control_files.sort(key=lambda x: x["rel_path"].lower())
    return {
        "root": str(root),
        "declared_materials": [str(x) for x in declared_resolved],
        "declared_materials_raw": declared_raw,
        "missing_declared_materials": missing_declared,
        "control_files": control_files,
        "material_paths": material_paths,
    }


def extract_case_id(case_data: Dict[str, Any], case_path: Path) -> str:
    if isinstance(case_data, dict):
        cid = get_first(case_data, ["case_id", "caseId", "id", "challenge_id", "name"])
        if isinstance(cid, (str, int)) and str(cid).strip():
            return str(cid).strip()
    return case_path.stem or "unknown-case"


def _question_text_from_item(item: Any) -> Optional[str]:
    if isinstance(item, str):
        return item.strip() or None
    if isinstance(item, dict):
        for k in ("question", "query", "text", "prompt", "q", "request", "instruction", "search_query", "content"):
            v = item.get(k)
            if isinstance(v, str) and v.strip():
                return v.strip()
        # nested expected output?
        if isinstance(item.get("input"), str):
            return item["input"].strip()
    return None


def extract_questions(case_data: Dict[str, Any], task_md: str = "") -> List[Dict[str, Any]]:
    questions: List[Dict[str, Any]] = []
    seen_texts = set()

    def add_item(item: Any, source_key: str, idx: int, kind_default: str = "question") -> None:
        text = _question_text_from_item(item)
        if not text:
            return
        key = norm_text(text)
        if key in seen_texts:
            return
        seen_texts.add(key)
        qid = None
        extra: Dict[str, Any] = {}
        if isinstance(item, dict):
            qid = get_first(item, ["id", "qid", "question_id", "query_id", "key", "name"])
            extra = {k: v for k, v in item.items() if k not in ("question", "query", "text", "prompt", "q", "request", "instruction")}
        if not qid:
            qid = f"Q{len(questions) + 1:03d}"
        kind = kind_default
        if isinstance(item, dict):
            k = get_first(item, ["kind", "type"])
            if isinstance(k, str) and k.lower() in ("search", "query", "question", "qa", "retrieval"):
                kind = "search" if k.lower() in ("search", "retrieval") else "question"
        questions.append({
            "id": str(qid),
            "question_id": str(qid),
            "question": text,
            "kind": kind,
            "source": f"case.json:{source_key}[{idx}]",
            "extra": extra,
        })

    if isinstance(case_data, dict):
        qkeys = [
            "questions", "queries", "qa", "question_list", "search_questions", "user_questions",
            "questions_and_answers", "queries_to_answer", "search_requests", "searches", "asks",
            "information_needs", "information_requests", "user_queries", "search_queries", "query_list",
            "questions_to_answer", "qa_pairs", "user_asks",
        ]
        for key in qkeys:
            if key not in case_data:
                continue
            val = case_data[key]
            default_kind = "search" if key in ("searches", "search_requests") else "question"
            if isinstance(val, str):
                add_item(val, key, 1, default_kind)
            elif isinstance(val, list):
                for i, item in enumerate(val, 1):
                    add_item(item, key, i, default_kind)
            elif isinstance(val, dict):
                if _question_text_from_item(val):
                    add_item(val, key, 1, default_kind)
                else:
                    for subkey, subval in val.items():
                        if isinstance(subval, dict):
                            merged = dict(subval)
                            merged.setdefault("id", subkey)
                            add_item(merged, f"{key}.{subkey}", 1, default_kind)
                        else:
                            add_item({"id": subkey, "question": subval}, f"{key}.{subkey}", 1, default_kind)
        # Also pick up any top-level key containing question/query outside output_contract
        for key, val in case_data.items():
            lk = str(key).lower()
            if key in qkeys or "output_contract" in lk or "contract" in lk:
                continue
            if ("question" in lk or "query" in lk or "search" in lk) and isinstance(val, (list, dict, str)):
                default_kind = "search" if "search" in lk else "question"
                if isinstance(val, str):
                    add_item(val, key, 1, default_kind)
                elif isinstance(val, list):
                    for i, item in enumerate(val, 1):
                        add_item(item, key, i, default_kind)
                elif isinstance(val, dict):
                    for subkey, subval in val.items():
                        if isinstance(subval, dict):
                            merged = dict(subval); merged.setdefault("id", subkey)
                            add_item(merged, f"{key}.{subkey}", 1, default_kind)
                        else:
                            add_item({"id": subkey, "question": subval}, f"{key}.{subkey}", 1, default_kind)
    # task.md fallback: explicit Q/Question/问题 lines or numbered question sentences
    if task_md:
        for line in task_md.splitlines():
            m = re.match(r"^\s*(?:#{1,6}\s*)?(?:[-*]\s*)?(?:Q\s*\d+|Question\s*\d+|问题\s*\d+)\s*[:：.)\-]\s*(.+)$", line, re.I)
            if m and m.group(1).strip():
                add_item(m.group(1).strip(), "task.md", len(questions) + 1, "question")
                continue
            if re.match(r"^\s*(?:#{1,6}\s*)?(?:\d+[.)]|[-*])\s+.+[?？]\s*$", line):
                add_item(re.sub(r"^\s*(?:#{1,6}\s*)?(?:\d+[.)]|[-*])\s+", "", line).strip(), "task.md", len(questions) + 1, "question")
    # Recursively collect nested question containers (e.g. case.task.questions), skipping schemas.
    def _walk_questions(obj, path="", depth=0):
        if depth > 4:
            return
        if isinstance(obj, dict):
            for k, v in obj.items():
                lk = str(k).lower()
                if any(skip in lk for skip in ("output_contract", "rubric", "grading", "scoring")):
                    continue
                qish = any(tok in lk for tok in ("question", "query", "information_need", "information_request", "search_request", "qa"))
                if qish and isinstance(v, (list, dict, str)):
                    default_kind = "search" if "search" in lk else "question"
                    if isinstance(v, str):
                        if "?" in v or "\uff1f" in v or re.search(r"(?i)(what|which|who|when|where|how|\u4ec0\u4e48|\u54ea|\u5982\u4f55|\u591a\u5c11)", v):
                            add_item(v, f"{path}.{k}".strip("."), 1, default_kind)
                    elif isinstance(v, list):
                        for i, item in enumerate(v, 1):
                            add_item(item, f"{path}.{k}".strip("."), i, default_kind)
                    elif isinstance(v, dict):
                        if _question_text_from_item(v):
                            add_item(v, f"{path}.{k}".strip("."), 1, default_kind)
                        else:
                            for sk, sv in v.items():
                                if isinstance(sv, dict):
                                    merged = dict(sv); merged.setdefault("id", sk)
                                    add_item(merged, f"{path}.{k}.{sk}".strip("."), 1, default_kind)
                                else:
                                    add_item({"id": sk, "question": sv}, f"{path}.{k}.{sk}".strip("."), 1, default_kind)
                _walk_questions(v, f"{path}.{k}".strip("."), depth + 1)
        elif isinstance(obj, list):
            for i, item in enumerate(obj):
                _walk_questions(item, f"{path}[{i}]", depth + 1)

    if isinstance(case_data, dict):
        _walk_questions(case_data)

    # make IDs unique
    used = set()
    for i, q in enumerate(questions, 1):
        base = str(q.get("id") or f"Q{i:03d}")
        cid = base
        n = 2
        while cid in used:
            cid = f"{base}_{n}"
            n += 1
        used.add(cid)
        q["id"] = cid
        q["question_id"] = cid
    return questions


def collect_case_metadata_records(case_data: Dict[str, Any]) -> List[Dict[str, Any]]:
    records: List[Dict[str, Any]] = []
    if not isinstance(case_data, dict):
        return records
    candidate_keys = ["documents", "files", "records", "metadata", "catalog", "library", "corpus", "entries", "document_metadata"]
    for key in candidate_keys:
        val = case_data.get(key)
        if isinstance(val, list):
            for i, item in enumerate(val, 1):
                if isinstance(item, dict) and any(k in item for k in ("path", "file", "filename", "name", "title", "alias", "aliases", "rel_path", "document")):
                    if "question" not in item and "query" not in item:
                        records.append({"record": item, "source": f"case.json:{key}[{i}]", "source_type": "case_record"})
        elif isinstance(val, dict):
            # mapping name -> metadata dict, or metadata dict itself
            nested = any(isinstance(v, dict) for v in val.values())
            if nested:
                for k, v in val.items():
                    if isinstance(v, dict):
                        merged = dict(v)
                        merged.setdefault("name", k)
                        records.append({"record": merged, "source": f"case.json:{key}.{k}", "source_type": "case_record"})
            elif any(k in val for k in ("path", "file", "filename", "name")):
                records.append({"record": val, "source": f"case.json:{key}", "source_type": "case_record"})
    return records


def infer_source_metadata(extracted: Dict[str, Any], doc: Dict[str, Any]) -> Dict[str, Any]:
    em = extracted.get("metadata") or {}
    if not isinstance(em, dict):
        em = {}
    meta: Dict[str, Any] = {}
    prov: List[Dict[str, Any]] = []

    def put(field: str, value: Any, method: str, locator: str = "") -> None:
        if value in (None, "", []):
            return
        meta[field] = value
        prov.append({"field": field, "value": value, "method": method, "source": doc.get("rel_path"), "locator": locator})

    # Title
    title = get_first(em, ["title", "citation_title"])
    if not isinstance(title, str) or not title.strip():
        first_heading = next((p["text"].lstrip("# ").strip() for p in extracted.get("paragraphs", []) if p.get("kind") == "heading"), None)
        if first_heading and len(first_heading) <= 200:
            title = first_heading
            put("title", title, "first_heading", f"para 1")
        else:
            title = re.sub(r"[_\-]+", " ", doc.get("stem") or doc.get("name") or "").strip().title()
            put("title", title, "filename_stem")
    else:
        put("title", title.strip(), "document_properties")
    # Authors
    authors = get_first(em, ["authors", "author", "creator", "dc:creator"])
    if isinstance(authors, str):
        author_list = [a.strip() for a in re.split(r"[;,，、]|\band\b", authors) if a.strip()]
    elif isinstance(authors, list):
        author_list = [str(a).strip() for a in authors if str(a).strip()]
    else:
        author_list = []
    if not author_list:
        # look for an explicit Authors/作者 line in first few paragraphs
        for p in extracted.get("paragraphs", [])[:5]:
            m = re.match(r"(?i)^\s*(?:authors?|作者)\s*[:：]\s*(.+)$", p["text"])
            if m:
                author_list = [a.strip() for a in re.split(r"[;,，、]|\band\b", m.group(1)) if a.strip()]
                put("authors", author_list, "explicit_line", f"para {p['paragraph_index']}")
                break
    else:
        put("authors", author_list, "document_properties")
    # Date / year
    date_val = get_first(em, ["date", "publication_date", "created", "modified", "createdate", "moddate", "effective_date"])
    if date_val:
        put("date", str(date_val), "document_properties")
    # DOI / arXiv
    raw_head = (extracted.get("raw_text") or "")[:12000]
    doi = get_first(em, ["doi"])
    if not doi:
        m = re.search(r"10\.\d{4,9}/[-._;()/:A-Za-z0-9]+", raw_head)
        if m:
            doi = m.group(0).rstrip(".,;)>]")
    if doi:
        put("doi", str(doi), "metadata_or_text")
    arxiv = get_first(em, ["arxiv", "arxiv_id"])
    if not arxiv:
        m = re.search(r"(?i)arXiv:\s*(\d{4}\.\d{4,5}(?:v\d+)?)", raw_head)
        if m:
            arxiv = m.group(1)
    if arxiv:
        put("arxiv_id", str(arxiv), "metadata_or_text")
    # Year
    year = None
    for candidate in (get_first(em, ["year"]), date_val):
        if candidate:
            m = re.search(r"(19|20)\d{2}", str(candidate))
            if m:
                year = int(m.group(0)); break
    if not year and doi is None:
        m = re.search(r"(?<!\d)(19|20)\d{2}(?!\d)", (doc.get("name") or "") + " " + raw_head[:400])
        if m:
            year = int(m.group(0))
    if year:
        put("year", year, "metadata_or_text")
    # Version from metadata
    version = get_first(em, ["version", "revision", "rev", "edition", "version_label"])
    if version:
        put("version_label", str(version), "document_properties")
    # Tags / keywords
    tags = get_first(em, ["tags", "keywords", "subject"])
    if isinstance(tags, str):
        tags = [t.strip() for t in re.split(r"[;,，]", tags) if t.strip()]
    if isinstance(tags, list) and tags:
        put("tags", [str(t) for t in tags if str(t).strip()], "document_properties")
    # Source / origin
    src = get_first(em, ["source", "origin", "publisher", "journal", "venue"])
    if src:
        put("source", str(src), "document_properties")
    # Lifecycle / aliases / version relations from frontmatter or document properties
    status_v = get_first(em, ["status", "lifecycle", "authority", "state", "version_status"])
    if status_v:
        put("version_status", str(status_v), "document_properties")
    aliases_v = get_first(em, ["aliases", "alias", "aka", "alternate_names", "also_known_as"])
    if aliases_v:
        put("aliases", _as_list(aliases_v), "document_properties")
    group_v = get_first(em, ["version_group", "document_id", "doc_family", "family", "group"])
    if group_v:
        put("version_group", str(group_v), "document_properties")
    sup_v = get_first(em, ["supersedes", "replaces", "previous", "previous_version"])
    if sup_v:
        put("supersedes", _as_list(sup_v), "document_properties")
    sup_by_v = get_first(em, ["superseded_by", "replaced_by", "next", "next_version"])
    if sup_by_v:
        put("superseded_by", _as_list(sup_by_v), "document_properties")
    perm_v = get_first(em, ["permissions", "permission", "access", "visibility"])
    if perm_v:
        put("permissions_policy", perm_v, "document_properties")
    # Language
    alpha = sum(1 for c in raw_head if c.isalpha())
    cjk = len(CJK_RE.findall(raw_head))
    lang = "zh" if alpha and cjk / max(1, alpha) > 0.25 else ("en" if alpha else "unknown")
    put("language", lang, "text_statistics")
    return {"metadata": meta, "provenance": prov}


# ---------------------------------------------------------------------------
# Sidecar / case metadata merge
# ---------------------------------------------------------------------------

_FIELD_ALIASES: Dict[str, List[str]] = {
    "title": ["title", "document_title", "题目", "标题"],
    "authors": ["authors", "author", "creator", "作者"],
    "date": ["date", "publication_date", "published", "effective_date", "updated", "created", "modified", "日期"],
    "year": ["year", "年份"],
    "version": ["version", "revision", "rev", "edition", "version_label", "版本"],
    "version_status": ["status", "state", "lifecycle", "authority", "stage", "状态", "版本状态"],
    "aliases": ["alias", "aliases", "aka", "alternate_names", "also_known_as", "alt_names", "别名"],
    "supersedes": ["supersedes", "replaces", "previous", "previous_version", "supersedes_id", "替代"],
    "superseded_by": ["superseded_by", "replaced_by", "next", "next_version", "被替代"],
    "permissions_policy": ["permissions", "permission", "access", "visibility", "acl", "role", "access_policy", "权限"],
    "source": ["source", "origin", "provenance", "publisher", "venue", "来源"],
    "doi": ["doi"],
    "arxiv_id": ["arxiv", "arxiv_id"],
    "document_type": ["type", "document_type", "doc_type", "kind", "类型"],
    "tags": ["tags", "keywords", "subject", "主题"],
    "version_group": ["version_group", "group", "document_id", "doc_family", "family", "版本组"],
    "notes": ["notes", "note", "remark", "remarks", "description", "备注", "说明"],
    "language": ["language", "lang", "语言"],
}


def _record_get_ci(record: Dict[str, Any], names: Sequence[str]) -> Any:
    lower = {re.sub(r"[^a-z0-9\u4e00-\u9fff]+", "_", str(k).lower()).strip("_"): v for k, v in record.items()}
    for n in names:
        key = re.sub(r"[^a-z0-9\u4e00-\u9fff]+", "_", n.lower()).strip("_")
        if key in lower and lower[key] not in (None, ""):
            return lower[key]
        # also allow suffix/contains for compound headers
        for k, v in lower.items():
            if v not in (None, "") and (k == key or k.endswith("_" + key) or k.startswith(key + "_")):
                return v
    return None


def _as_list(v: Any) -> List[str]:
    if v is None:
        return []
    if isinstance(v, list):
        return [str(x).strip() for x in v if str(x).strip()]
    if isinstance(v, str):
        parts = re.split(r"[;,，、|]|\band\b", v)
        return [p.strip() for p in parts if p.strip()]
    return [str(v).strip()]


def _doc_reference_candidates(doc: Dict[str, Any]) -> List[str]:
    vals: List[str] = []
    for k in ("rel_path", "name", "stem", "title"):
        v = doc.get(k)
        if isinstance(v, str) and v.strip():
            vals.append(v)
    for a in doc.get("aliases", []) or []:
        if isinstance(a, str) and a.strip():
            vals.append(a)
    vals.extend(v for v in doc.get("all_names", []) if v)
    seen = set()
    out = []
    for v in vals:
        nv = norm_ident(v)
        if nv and nv not in seen:
            seen.add(nv)
            out.append(v)
    return out


def match_doc_by_reference(ref: Any, docs: List[Dict[str, Any]]) -> List[Tuple[int, Dict[str, Any]]]:
    if ref is None:
        return []
    refs = _as_list(ref)
    matches: Dict[str, Tuple[int, Dict[str, Any]]] = {}
    for ref_item in refs:
        raw = str(ref_item).strip()
        if not raw:
            continue
        rbase = Path(raw.replace("\\", "/")).name
        rnorm = norm_ident(raw)
        rbase_norm = norm_ident(rbase)
        rstemp = norm_ident(norm_stem_name(rbase))
        for doc in docs:
            score = 0
            cands = _doc_reference_candidates(doc)
            for cand in cands:
                cbase = Path(cand.replace("\\", "/")).name
                cnorm = norm_ident(cand)
                cb_norm = norm_ident(cbase)
                cstemp = norm_ident(norm_stem_name(cbase))
                if raw == cand or raw == cbase:
                    score = max(score, 100)
                elif rnorm and rnorm == cnorm:
                    score = max(score, 95)
                elif rbase_norm and rbase_norm == cb_norm:
                    score = max(score, 90)
                elif rstemp and rstemp == cstemp:
                    score = max(score, 80)
                elif len(rbase_norm) >= 4 and len(cb_norm) >= 4 and (rbase_norm in cb_norm or cb_norm in rbase_norm):
                    score = max(score, 65)
                elif len(rstemp) >= 4 and len(cstemp) >= 4 and (rstemp in cstemp or cstemp in rstemp):
                    score = max(score, 55)
            if score > 0:
                did = doc["doc_id"]
                if did not in matches or score > matches[did][0]:
                    matches[did] = (score, doc)
    out = sorted(matches.values(), key=lambda x: x[0], reverse=True)
    return out


def apply_metadata_records(docs: List[Dict[str, Any]], records: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    conflicts: List[Dict[str, Any]] = []
    applied: List[Dict[str, Any]] = []
    for rec_item in records:
        record = rec_item.get("record") if isinstance(rec_item, dict) and "record" in rec_item else rec_item
        if not isinstance(record, dict):
            continue
        source = rec_item.get("source", "metadata_record") if isinstance(rec_item, dict) else "metadata_record"
        # find reference field
        ref_val = None
        ref_field = None
        for fld in ("path", "file_path", "rel_path", "filename", "file", "document", "doc", "doc_id", "name", "alias", "aliases", "title"):
            v = _record_get_ci(record, [fld])
            if v not in (None, ""):
                ref_val = v; ref_field = fld; break
        if ref_val is None:
            continue
        matches = match_doc_by_reference(ref_val, docs)
        if not matches:
            continue
        if len(matches) > 1 and matches[0][0] == matches[1][0]:
            conflicts.append({
                "kind": "ambiguous_metadata_reference",
                "reference": ref_val,
                "source": source,
                "candidates": [m[1]["doc_id"] for m in matches if m[0] == matches[0][0]],
                "resolution": "not applied; requires human/agent review",
            })
            continue
        score, doc = matches[0]
        doc.setdefault("sidecar_records", []).append({"source": source, "record": record, "matched_by": ref_field, "match_score": score})
        applied.append({"doc_id": doc["doc_id"], "source": source, "match_score": score})
        for canonical, aliases in _FIELD_ALIASES.items():
            val = _record_get_ci(record, aliases)
            if val in (None, ""):
                continue
            # provenance
            doc.setdefault("metadata_provenance", []).append({
                "field": canonical, "value": val, "method": "metadata_record",
                "source": source, "locator": f"row {record.get('_row', record.get('_sheet', ''))}".strip(), "raw_record": record,
            })
            if canonical == "aliases":
                for a in _as_list(val):
                    if a and a not in doc.setdefault("aliases", []):
                        doc["aliases"].append(a)
                continue
            if canonical == "version":
                doc["explicit_version"] = str(val)
            elif canonical == "version_status":
                doc["explicit_status"] = str(val)
            elif canonical == "version_group":
                doc["explicit_group"] = str(val)
            elif canonical == "supersedes":
                doc.setdefault("supersedes_refs", []).extend(_as_list(val))
            elif canonical == "superseded_by":
                doc.setdefault("superseded_by_refs", []).extend(_as_list(val))
            else:
                # merge into metadata if absent; if present and different, record conflict
                existing = doc.get("metadata", {}).get(canonical)
                if existing in (None, "", []):
                    doc.setdefault("metadata", {})[canonical] = val
                elif norm_ident(str(existing)) not in norm_ident(str(val)) and norm_ident(str(val)) not in norm_ident(str(existing)):
                    conflicts.append({
                        "kind": "metadata_value_conflict",
                        "doc_id": doc["doc_id"],
                        "field": canonical,
                        "existing_value": existing,
                        "new_value": val,
                        "source": source,
                        "raw_record": record,
                        "resolution": "both preserved; sidecar value kept separately for review",
                    })
                    doc.setdefault("metadata_conflict_values", {}).setdefault(canonical, []).append({"value": val, "source": source})
                else:
                    doc.setdefault("metadata_conflict_values", {}).setdefault(canonical, []).append({"value": val, "source": source})
    return conflicts


# ---------------------------------------------------------------------------
# Directory tree and digests
# ---------------------------------------------------------------------------

def build_directory_tree(root: Path, docs: List[Dict[str, Any]], work: Optional[Path] = None, out: Optional[Path] = None) -> List[Dict[str, Any]]:
    root = root.resolve()
    dirs: Dict[str, Dict[str, Any]] = {}
    for dirpath, dirnames, filenames in os.walk(root, followlinks=False):
        dp = Path(dirpath)
        if _is_excluded_path(dp, work, out):
            dirnames[:] = []
            continue
        dirnames[:] = [dn for dn in dirnames if dn not in EXCLUDE_DIRS and not _is_excluded_path(dp / dn, work, out)]
        try:
            rel = dp.resolve(strict=False).relative_to(root).as_posix()
        except Exception:
            rel = "."
        if rel == "":
            rel = "."
        try:
            st = dp.stat()
            mode = stat.S_IMODE(st.st_mode)
        except OSError:
            mode = 0
        readable = os.access(dp, os.R_OK | os.X_OK)
        dirs[rel] = {
            "rel_path": rel, "path": str(dp), "depth": 0 if rel == "." else rel.count("/") + 1,
            "direct_files": 0, "total_files": 0, "total_bytes": 0,
            "subdirs": [], "empty": True, "readable": bool(readable), "mode_octal": oct(mode),
        }
    # count files
    for doc in docs:
        rel = doc.get("rel_path", "")
        parent = str(Path(rel).parent.as_posix())
        if parent in ("", "."):
            parent = "."
        if parent in dirs:
            dirs[parent]["direct_files"] += 1
            dirs[parent]["empty"] = False
        # propagate totals to ancestors
        parts = [] if parent == "." else parent.split("/")
        for i in range(len(parts), -1, -1):
            key = "." if i == 0 else "/".join(parts[:i])
            if key in dirs:
                dirs[key]["total_files"] += 1
                dirs[key]["total_bytes"] += int(doc.get("size_bytes") or 0)
                dirs[key]["empty"] = False
    for rel, d in dirs.items():
        if rel == ".":
            d["subdirs"] = sorted(k for k in dirs if k != "." and "/" not in k)
        else:
            prefix = rel + "/"
            d["subdirs"] = sorted(k[len(prefix):] for k in dirs if k.startswith(prefix) and "/" not in k[len(prefix):])
    return [dirs[k] for k in sorted(dirs.keys())]


def compute_library_digest(docs: List[Dict[str, Any]]) -> str:
    lines = []
    for d in sorted(docs, key=lambda x: str(x.get("rel_path") or "").lower()):
        lines.append(f"{d.get('rel_path')}|{d.get('sha256') or 'unreadable'}|{d.get('size_bytes')}")
    return sha256_bytes("\n".join(lines).encode("utf-8"))


def parse_year(value: Any) -> Optional[int]:
    if value is None:
        return None
    m = re.search(r"(19|20)\d{2}", str(value))
    return int(m.group(0)) if m else None


def extract_date_iso(value: Any) -> Optional[str]:
    if value is None:
        return None
    s = str(value)
    m = re.search(r"((?:19|20)\d{2})[-/.]?(\d{1,2})[-/.]?(\d{1,2})?", s)
    if not m:
        return None
    y, mo, d = m.group(1), m.group(2) or "01", m.group(3) or "01"
    try:
        return f"{int(y):04d}-{int(mo):02d}-{int(d):02d}"
    except Exception:
        return None