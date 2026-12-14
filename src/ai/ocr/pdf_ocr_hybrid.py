# -*- coding: utf-8 -*-
"""
pdf_ocr_hybrid.py v5.4.0 - استخراج Native/OCR از PDFهای فارسی، عربی و انگلیسی
بهینه‌سازی‌شده برای نامه‌های اداری و سازمانی (سربرگ، امضاهای تصویری، رونوشت، فوتر)
"""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import re
import shutil
import sys
import unicodedata
from collections import Counter
from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path
from typing import Any

try:
    import pymupdf as fitz
except ImportError:  # pragma: no cover
    try:
        import fitz
    except ImportError:
        fitz = None  # type: ignore[assignment]

VERSION = "5.4.0"
DEFAULT_LANG = "fas+ara+eng"

CID_TOKEN = re.compile(r"\(cid:\s*\d+\)", re.I)
PRES_FORMS = re.compile(r"[\uFB50-\uFDFF\uFE70-\uFEFE]")
ZERO_WIDTH = set("\u200b\u200c\u200d\u200e\u200f\u202a\u202b\u202c\u202d\u202e"
                 "\u2066\u2067\u2068\u2069\ufeff\u00ad")
ZWNJ = "\u200c"


# ============================================================
# 1. Console / متن‌های پایه
# ============================================================

def configure_console() -> None:
    for name in ("stdout", "stderr"):
        stream = getattr(sys, name, None)
        if stream is not None and hasattr(stream, "reconfigure"):
            try:
                stream.reconfigure(encoding="utf-8", errors="replace")
            except Exception:
                pass


def clean_text(value: str | None) -> str:
    """NFC + حذف فاصله‌های اضافه؛ ZWNJ حفظ می‌شود."""
    value = (value or "").replace("\x00", "")
    value = unicodedata.normalize("NFC", value)
    lines: list[str] = []
    for line in value.splitlines():
        line = re.sub(r"[ \t\u00a0]+", " ", line).strip()
        if line:
            lines.append(line)
        elif lines and lines[-1] != "":
            lines.append("")
    while lines and not lines[-1]:
        lines.pop()
    return "\n".join(lines)


# ============================================================
# 2. Bidi سبک: تبدیل ترتیب «بصری» به «منطقی»
# ============================================================

MIRROR = {"(": ")", ")": "(", "[": "]", "]": "[", "{": "}", "}": "{",
          "<": ">", ">": "<", "«": "»", "»": "«"}
NUM_SEP = set("./,:٬٫-+%،")


def _is_rtl_cp(o: int) -> bool:
    return ((0x0590 <= o <= 0x08FF) or (0xFB1D <= o <= 0xFDFF) or (0xFE70 <= o <= 0xFEFE)
            or (0x10800 <= o <= 0x10FFF) or (0x1E800 <= o <= 0x1EFFF))


def unit_class(s: str) -> str:
    """R=راست‌به‌چپ، L=لاتین، D=عدد، N=خنثی."""
    has_r = has_l = has_d = False
    for ch in s:
        o = ord(ch)
        cat = unicodedata.category(ch)
        if _is_rtl_cp(o):
            if cat == "Nd":
                has_d = True
            elif cat[0] in "LM" or 0xFB50 <= o <= 0xFEFE:
                has_r = True
        elif cat == "Nd":
            has_d = True
        elif cat[0] == "L":
            has_l = True
    if has_r:
        return "R"
    if has_l:
        return "L"
    if has_d:
        return "D"
    return "N"


def _levels(cls: list[str], texts: list[str], base_rtl: bool, w7: bool) -> list[int]:
    n = len(cls)
    base = 1 if base_rtl else 0
    c = list(cls)
    if w7:
        prev = None
        for i in range(n):
            if c[i] in ("R", "L"):
                prev = c[i]
            elif c[i] == "D" and prev == "L":
                c[i] = "L"
    for i in range(1, n - 1):
        if (c[i] == "N" and c[i - 1] == "D" and c[i + 1] == "D"
                and texts[i] and all(ch in NUM_SEP for ch in texts[i])):
            c[i] = "D"

    def eff(x):
        return None if x is None else ("R" if x in ("R", "D") else "L")

    i = 0
    while i < n:
        if c[i] == "N":
            j = i
            while j < n and c[j] == "N":
                j += 1
            l = eff(c[i - 1]) if i > 0 else None
            r = eff(c[j]) if j < n else None
            d = l if (l and l == r) else ("R" if base else "L")
            for k in range(i, j):
                c[k] = "r" if d == "R" else "l"
            i = j
        else:
            i += 1
    lv: list[int] = []
    prev_strong = None
    for k in c:
        if k in ("R", "r"):
            lv.append(1)
            prev_strong = "R"
        elif k in ("L", "l"):
            lv.append(0 if base == 0 else 2)
            prev_strong = "L"
        else:
            lv.append(2 if (base == 1 or prev_strong == "R") else 0)
    return lv


def _reorder(n: int, lv: list[int]) -> list[int]:
    idx = list(range(n))
    odd = [l for l in lv if l % 2 == 1]
    if not odd:
        return idx
    lv = list(lv)
    for level in range(max(lv), min(odd) - 1, -1):
        i = 0
        while i < n:
            if lv[i] >= level:
                j = i
                while j < n and lv[j] >= level:
                    j += 1
                idx[i:j] = idx[i:j][::-1]
                lv[i:j] = lv[i:j][::-1]
                i = j
            else:
                i += 1
    return idx


def _permute(texts: list[str], base_rtl: bool, w7: bool, mirror: bool) -> list[str]:
    cls = [unit_class(t) for t in texts]
    lv = _levels(cls, texts, base_rtl, w7)
    order = _reorder(len(texts), lv)
    out = []
    for k in order:
        t = texts[k]
        if mirror and lv[k] % 2 == 1 and len(t) == 1 and t in MIRROR:
            t = MIRROR[t]
        out.append(t)
    return out


ID_PATTERNS: list[re.Pattern] = [
    re.compile(p) for p in (
        r"\b\d{1,5}/\d{3,4}/\d{1,6}/[A-Za-z]{2,6}\b",
        r"\b\d{3}/\d{3}/\d{3,6}\b",
        r"\b\d{2}/\d{2}/\d{4}\b|\b\d{4}/\d{2}/\d{2}\b",
        r"\b[A-Z]{2,5}-\d{4}-\d{3,}\b",
    )]


def _pattern_score(units: list[str]) -> int:
    t = "".join(units)
    return sum(len(p.findall(t)) for p in ID_PATTERNS)


def visual_to_logical(texts: list[str], base_rtl: bool) -> list[str]:
    texts = list(texts)
    if len(texts) < 2:
        return texts
    cands: list[list[str]] = []
    for w7 in (True, False):
        c = _permute(texts, base_rtl, w7, True)
        if c not in cands:
            cands.append(c)
    ok = [c for c in cands if _permute(c, base_rtl, True, True) == texts]
    if len(ok) > 1:
        best = max(ok, key=_pattern_score)
        if _pattern_score(best) > _pattern_score(ok[0]):
            return best
    return ok[0] if ok else cands[0]


# ============================================================
# 3. بازسازی حروف عربی/فارسی: ZWNJ و فرم‌های نمایشی
# ============================================================

_NON_DUAL = set("ادذرزژوؤأإآةءٱ")


@lru_cache(maxsize=4096)
def _form(ch: str) -> str | None:
    o = ord(ch)
    if not (0xFB50 <= o <= 0xFDFF or 0xFE70 <= o <= 0xFEFE):
        return None
    name = unicodedata.name(ch, "")
    for suffix, tag in (("ISOLATED FORM", "ISO"), ("FINAL FORM", "FIN"),
                        ("INITIAL FORM", "INI"), ("MEDIAL FORM", "MED")):
        if name.endswith(suffix):
            return tag
    return None


@lru_cache(maxsize=4096)
def _base_last(ch: str) -> str:
    d = unicodedata.normalize("NFKC", ch)
    return d[-1] if d else ch


def restore_zwnj(s: str) -> str:
    if not PRES_FORMS.search(s):
        return s
    out = []
    n = len(s)
    for i, ch in enumerate(s):
        out.append(ch)
        if i + 1 < n:
            f = _form(ch)
            if f in ("FIN", "ISO") and _base_last(ch) not in _NON_DUAL:
                nxt = s[i + 1]
                nf = _form(nxt)
                if nf in ("INI", "ISO") and unicodedata.category(_base_last(nxt)).startswith("L"):
                    out.append(ZWNJ)
    return "".join(out)


def fix_presentation(s: str) -> str:
    return PRES_FORMS.sub(lambda m: unicodedata.normalize("NFKC", m.group()), s)


# ============================================================
# 4. نرمال‌سازی فارسی (ي/ك، کشیدگی، ارقام)
# ============================================================

AR_TO_FA_DIGITS = {ord(c): "۰۱۲۳۴۵۶۷۸۹"[i] for i, c in enumerate("٠١٢٣٤٥٦٧٨٩")}
ANY_DIGIT_TO_LATIN = {ord(c): str(i) for i, c in enumerate("۰۱۲۳۴۵۶۷۸۹")}
ANY_DIGIT_TO_LATIN.update({ord(c): str(i) for i, c in enumerate("٠١٢٣٤٥٦٧٨٩")})
_FA_ONLY = re.compile(r"[پچژگ۰-۹]")


def looks_persian(text: str) -> bool:
    if _FA_ONLY.search(text):
        return True
    fa = text.count("ی") + text.count("ک")
    ar = text.count("ي") + text.count("ك") + text.count("ى")
    return fa > ar and fa > 0


def persian_normalize(text: str, mode: str) -> tuple[str, bool]:
    if mode == "off" or not text:
        return text, False
    if mode == "auto" and not looks_persian(text):
        return text, False
    new = (text.replace("ي", "ی")
           .replace("ك", "ک")
           .replace("ى", "ی")
           .replace("\u0640", "")  # حذف کشیدگی (Tatweel) مثل «اقـتصاد» -> «اقتصاد»
           .translate(AR_TO_FA_DIGITS))
    return new, new != text


_ZW_PLURAL = re.compile(r"(?<=[\u0621-\u06CC]) (ها|های|هایی)(?=[\s.،؛:!؟)\]]|$)")
_ZW_MI = re.compile(r"(?<![\u0621-\u06CC])(ن?می) (?=[\u0621-\u06CC]{2})")

_MI_EXC = ("میز", "میدان", "میلیون", "میلیارد", "میوه", "میراث", "میان", "میهن", "میل", "میخ", "میکرو",
           "میزبان", "میرزا", "میلاد", "میثاق", "میگو", "میمون", "میرا", "میکده", "میعاد", "میقات", "میسر",
           "میناب", "مینا", "میتر", "میزان", "میدانی")
_ZW_MI_GLUED = re.compile(r"(?<![\u0621-\u06CC])(ن?می)([\u0621-\u06CC]{3,})(?![\u0621-\u06CC])")
_ZW_HA_GLUED = re.compile(r"(?<![\u0621-\u06CC])([\u0621-\u06CB]{3,})(ها|های|هایی)(?![\u0621-\u06CC])")


def _mi_sub(m):
    word = m.group(0)
    if word.startswith(_MI_EXC) or word.startswith("نمی") and word[1:].startswith(_MI_EXC):
        return word
    return m.group(1) + ZWNJ + m.group(2)


def fix_ocr_zwnj(text: str) -> str:
    text = _ZW_PLURAL.sub(ZWNJ + r"\1", text)
    text = _ZW_MI.sub(r"\1" + ZWNJ, text)
    text = _ZW_MI_GLUED.sub(_mi_sub, text)
    return _ZW_HA_GLUED.sub(lambda m: m.group(1) + ZWNJ + m.group(2), text)


_ID_TOKEN = re.compile(r"(?<![\w/])[A-Za-z0-9۰-۹]+(?:/[A-Za-z0-9۰-۹]+){2,}(?![\w/])")


def normalize_identifier(tok: str) -> str:
    parts = tok.split("/")
    rots = [parts[k:] + parts[:k] for k in range(len(parts))]
    cands = ["/".join(r) for r in rots] + ["/".join(r[::-1]) for r in rots]
    if any(p.search(tok) for p in ID_PATTERNS):
        return tok
    for c in cands:
        if any(p.search(c) for p in ID_PATTERNS):
            return c
    return tok


def ocr_postprocess(text: str, mode: str) -> str:
    text, changed = persian_normalize(text, mode)
    if mode != "off" and (changed or looks_persian(text)):
        text = fix_ocr_zwnj(text)
        text = re.sub(r"(?m)^-([۰-۹0-9]{1,2})(?=\s)", r"\1-", text)
        text = "\n".join(re.sub(r"(?<=\S) [«»] (?=\S)", " ، ", ln) if ("«" in ln) ^ ("»" in ln) or
                          re.search(r"(?<=\S) [«»] (?=\S)", ln) and ln.count("«") != ln.count("»") else ln
                          for ln in text.split("\n"))
    text = re.sub(r"(?<=[\d۰-۹])\s*/\s*(?=[\d۰-۹A-Za-z])", "/", text)
    text = _ID_TOKEN.sub(lambda m: normalize_identifier(m.group(0)), text)
    return text


def compare_words(text: str) -> list[str]:
    text = re.sub(r"<!--.*?-->", " ", text)
    text = fix_presentation(unicodedata.normalize("NFKC", text)).translate(ANY_DIGIT_TO_LATIN)
    text = text.replace("ي", "ی").replace("ك", "ک").replace("ى", "ی").replace("ة", "ه")
    text = re.sub(r"[\u064B-\u065F\u0640\u200e\u200f\u202a-\u202e\u2066-\u2069\u200c\u200d]", "", text)
    return [w.lower() for w in re.findall(r"\w+", text)]


def word_f1(a: list[str], b: list[str]) -> float:
    if not a or not b:
        return 0.0
    ca, cb = Counter(a), Counter(b)
    common = sum((ca & cb).values())
    if not common:
        return 0.0
    p, r = common / len(b), common / len(a)
    return 2 * p * r / (p + r)


# ============================================================
# 5. استخراج Native «منطقی» بر پایهٔ هندسهٔ حروف
# ============================================================

@dataclass
class Line:
    y: float
    x0: float
    x1: float
    size: float
    text: str
    src: str = "native"
    conf: float | None = None


def _is_mark(ch: str) -> bool:
    return unicodedata.category(ch)[0] == "M"


def _collect_chars(page: Any) -> tuple[list[list[dict]], list[Line]]:
    raw = page.get_text("rawdict", sort=False)
    mu_lines: list[list[dict]] = []
    rotated: list[Line] = []
    for b in raw.get("blocks", []):
        if b.get("type") != 0:
            continue
        for ln in b.get("lines", []):
            d = ln.get("dir", (1, 0))
            chars: list[dict] = []
            for sp in ln.get("spans", []):
                size = float(sp.get("size", 10) or 10)
                for c in sp.get("chars", []):
                    ch = c.get("c", "")
                    if not ch or ch in ZERO_WIDTH:
                        continue
                    x0, y0, x1, y1 = c["bbox"]
                    o = c.get("origin", (x0, y1))
                    chars.append({"c": ch, "x0": x0, "x1": x1, "y": float(o[1]), "size": size})
            if not chars:
                continue
            if abs(d[1]) > 0.2:
                txt = "".join(c["c"] for c in chars)
                bx = ln.get("bbox", (0, 0, 0, 0))
                rotated.append(Line((bx[1] + bx[3]) / 2, bx[0], bx[2], chars[0]["size"],
                                    fix_presentation(txt), "native_rotated"))
            else:
                mu_lines.append(chars)
    return mu_lines, rotated


def _cluster_rows(mu_lines: list[list[dict]]) -> list[list[dict]]:
    chars = [c for ln in mu_lines for c in ln]
    if not chars:
        return []
    chars.sort(key=lambda c: c["y"])
    rows: list[list[dict]] = []
    cur: list[dict] = []
    cur_y = 0.0
    for c in chars:
        if cur and abs(c["y"] - cur_y) > 0.52 * max(c["size"], max(x["size"] for x in cur)):
            rows.append(cur)
            cur = []
        cur.append(c)
        cur_y = sum(x["y"] for x in cur) / len(cur)
    if cur:
        rows.append(cur)
    return rows


_ATOM_CH = set("ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩/.-:_@#%+")
_ATOM_TOKEN = re.compile(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}|(?:https?://|www\.)\S+|[A-Za-z_][A-Za-z0-9_]*|[\d۰-۹٠-٩]+(?:[/.\-:,٬٫][\d۰-۹٠-٩]+)*|.", re.S)


def make_atoms(texts: list[str]) -> list[str]:
    out: list[str] = []
    i, n = 0, len(texts)
    while i < n:
        if len(texts[i]) == 1 and texts[i] in _ATOM_CH:
            j = i
            while j < n and len(texts[j]) == 1 and texts[j] in _ATOM_CH:
                j += 1
            out.extend(_ATOM_TOKEN.findall("".join(texts[i:j])))
            i = j
        else:
            out.append(texts[i])
            i += 1
    return out


def _is_rtl_cell(r: int, l: int, page_rtl: bool, align: bool | None = None) -> bool:
    if r == 0:
        return False
    if l == 0:
        return True
    if align is not None:
        return align
    if abs(r - l) <= 0.25 * (r + l):
        return page_rtl
    return r > l


def alignment_rtl(rows: list[list[dict]], page_width: float) -> bool | None:
    import statistics as st
    x0s, x1s = [], []
    for r in rows:
        a, b = min(c["x0"] for c in r), max(c["x1"] for c in r)
        if b - a >= 0.25 * page_width:
            x0s.append(a)
            x1s.append(b)
    if len(x0s) < 2:
        return None
    sd0, sd1 = st.pstdev(x0s), st.pstdev(x1s)
    if sd0 > 3 and sd1 < 0.5 * sd0:
        return True
    return None


def _row_to_line(row: list[dict], cell_gap: float, cell_sep: str, page_rtl: bool = True,
                 cell_order: str = "auto", align: bool | None = None) -> Line | None:
    size = sorted(c["size"] for c in row)[len(row) // 2]
    bases = [dict(c, marks="") for c in row if not _is_mark(c["c"])]
    marks = [c for c in row if _is_mark(c["c"])]
    for m in marks:
        cx = (m["x0"] + m["x1"]) / 2
        best, bd = None, 1e9
        for b in bases:
            if b["x0"] - 0.5 <= cx <= b["x1"] + 0.5:
                d = abs(cx - (b["x0"] + b["x1"]) / 2)
            else:
                d = min(abs(cx - b["x0"]), abs(cx - b["x1"])) + 1000
            if d < bd:
                best, bd = b, d
        if best is not None:
            best["marks"] += m["c"]
    if not bases:
        return None
    bases.sort(key=lambda b: (b["x0"] + b["x1"]) / 2)
    cells: list[list[str]] = [[]]
    prev = None
    pending_space = False
    for b in bases:
        if b["c"].isspace():
            pending_space = True
            continue
        if prev is None:
            pending_space = False
        if prev is not None:
            gap = b["x0"] - prev["x1"]
            if gap > cell_gap * size:
                cells.append([])
                pending_space = False
            elif gap > (0.12 if pending_space else 0.22) * size:
                cells[-1].append(" ")
                pending_space = False
            elif pending_space:
                if unit_class(cells[-1][-1]) == "R" and unit_class(b["c"]) == "R":
                    cells[-1].append(ZWNJ)
                else:
                    cells[-1].append(" ")
                pending_space = False
        cells[-1].append(b["c"] + b["marks"])
        prev = b if (prev is None or b["x1"] >= prev["x1"]) else prev
    cells = [c for c in cells if c]
    if not cells:
        return None
    total_r = total_l = 0
    cell_texts: list[str] = []
    for texts in cells:
        texts = make_atoms(texts)
        cls = [unit_class(t) for t in texts]
        r, l = cls.count("R"), cls.count("L")
        total_r += r
        total_l += l
        logical = "".join(visual_to_logical(texts, _is_rtl_cell(r, l, page_rtl, align)))
        logical = restore_zwnj(logical)
        cell_texts.append(re.sub(r" +", " ", fix_presentation(logical)).strip())
    if cell_order == "rtl" or (cell_order == "auto" and _is_rtl_cell(total_r, total_l, page_rtl, align)):
        cell_texts.reverse()
    text = cell_sep.join(t for t in cell_texts if t)
    if not text:
        return None
    return Line(sum(c["y"] for c in row) / len(row), min(c["x0"] for c in row),
                max(c["x1"] for c in row), size, text, "native")


def _prose_columns(lines_rows: list[Line], cell_sep: str) -> bool:
    multi = [l for l in lines_rows if cell_sep in l.text]
    if len(multi) < 3:
        return False
    prose = sum(all(len(c.strip()) >= 15 for c in l.text.split(cell_sep)) for l in multi)
    return prose >= 3 and prose / len(multi) >= 0.6


def extract_native_lines(page: Any, layout: str, cell_sep: str, cell_order: str = "auto",
                         cell_gap: float = 1.6) -> tuple[list[Line], str]:
    mu_lines, rotated = _collect_chars(page)
    allch = "".join(c["c"] for ln in mu_lines for c in ln)
    page_rtl = sum(unit_class(ch) == "R" for ch in allch) >= sum(unit_class(ch) == "L" for ch in allch)
    row_groups = _cluster_rows(mu_lines)
    align = alignment_rtl(row_groups, page.rect.width)

    def build(rows):
        return [ln for ln in (_row_to_line(r, cell_gap, cell_sep, page_rtl, cell_order, align)
                              for r in rows) if ln]

    used = layout
    if layout in ("rows", "auto"):
        lines = build(row_groups)
        lines.sort(key=lambda l: l.y)
        if layout == "auto":
            used = "blocks" if _prose_columns(lines, cell_sep) else "rows"
            if used == "blocks":
                lines = build(mu_lines)
    else:
        lines = build(mu_lines)
    return lines + rotated, used


def lines_to_text(lines: list[Line]) -> str:
    out: list[str] = []
    prev: Line | None = None
    for ln in lines:
        if prev is not None and ln.y - prev.y > 2.0 * max(ln.size, prev.size) and ln.src == prev.src:
            out.append("")
        out.append(ln.text)
        prev = ln
    return clean_text("\n".join(out))


# ============================================================
# 6. ارزیابی کیفیت Native + فونت‌ها
# ============================================================

def _script_of(ch: str) -> str:
    o = ord(ch)
    if (0x0600 <= o <= 0x06FF) or (0x0750 <= o <= 0x077F) or (0x08A0 <= o <= 0x08FF) \
            or (0xFB50 <= o <= 0xFDFF) or (0xFE70 <= o <= 0xFEFE):
        return "ar"
    if o < 0x80:
        return "latin"
    cat = unicodedata.category(ch)
    if cat[0] != "L":
        return "other"
    return "foreign"


def native_quality(text: str, raw_text: str = "") -> dict[str, Any]:
    replacement = text.count("\uFFFD")
    cid = len(CID_TOKEN.findall(text))
    controls = sum(1 for ch in text if unicodedata.category(ch) == "Cc" and ch not in "\n\r\t")
    letters = [ch for ch in text if ch.isalpha()]
    nonspace = len(re.sub(r"\s", "", text))
    letter_ratio = len(letters) / max(nonspace, 1)
    foreign = sum(1 for ch in letters if _script_of(ch) == "foreign")
    foreign_ratio = foreign / max(len(letters), 1)
    private = sum(1 for ch in text if unicodedata.category(ch) in ("Co", "Cs"))

    tokens = [t for t in re.split(r"[\s\u200c]+", text) if t]
    mixed = 0
    for t in tokens:
        sc = {_script_of(ch) for ch in t if ch.isalpha()}
        if "ar" in sc and "foreign" in sc:
            mixed += 1
    mixed_ratio = mixed / max(len(tokens), 1)
    avg_tok = (sum(len(t) for t in tokens) / len(tokens)) if tokens else 0
    long_share = (sum(1 for t in tokens if len(t) > 30) / len(tokens)) if tokens else 0

    flags: list[str] = []
    if replacement:
        flags.append("replacement_characters")
    if cid:
        flags.append("cid_placeholders")
    if controls:
        flags.append("unexpected_control_characters")
    if private:
        flags.append("private_use_characters")
    if mixed and (mixed >= 2 or mixed_ratio >= 0.02):
        flags.append("mixed_script_tokens")
    if len(letters) >= 20 and foreign_ratio >= 0.08:
        flags.append("foreign_script_letters")
    if len(text) >= 40 and (avg_tok > 25 or long_share >= 0.3):
        flags.append("implausible_token_length")
    if len(text) >= 100 and letter_ratio < 0.20:
        flags.append("low_letter_ratio")
    return {
        "replacement_chars": replacement,
        "cid_tokens": cid,
        "presentation_form_chars": len(PRES_FORMS.findall(raw_text or text)),
        "control_chars": controls,
        "mixed_script_tokens": mixed,
        "foreign_letter_ratio": round(foreign_ratio, 4),
        "avg_token_len": round(avg_tok, 2),
        "letter_ratio": round(letter_ratio, 4),
        "suspicious_flags": flags,
    }


HARD_FLAGS = {"replacement_characters", "cid_placeholders", "unexpected_control_characters",
              "private_use_characters", "mixed_script_tokens", "foreign_script_letters",
              "implausible_token_length", "font_without_tounicode"}

_SUBSET = re.compile(r"^[A-Z]{6}\+")
_STD_ENC = {"WinAnsiEncoding", "MacRomanEncoding", "StandardEncoding", "MacExpertEncoding"}


def inspect_fonts(doc: Any, page: Any, used_fonts: set[str]) -> list[dict[str, Any]]:
    result = []
    try:
        fonts = page.get_fonts(full=True)
    except Exception:
        return result
    seen = set()
    for item in fonts:
        try:
            xref = int(item[0])
            if xref in seen:
                continue
            seen.add(xref)
            basefont = str(item[3]) if len(item) > 3 else ""
            enc = str(item[5]) if len(item) > 5 else ""
            try:
                kind, value = doc.xref_get_key(xref, "ToUnicode")
            except Exception:
                kind, value = "unknown", ""
            has_tu = kind not in ("null", "none", "unknown") and bool(value)
            short = _SUBSET.sub("", basefont)
            used = short in used_fonts or basefont in used_fonts
            needs = (_SUBSET.match(basefont) is not None or enc.startswith("Identity")) and enc not in _STD_ENC
            result.append({
                "xref": xref, "basefont": basefont, "encoding": enc,
                "tounicode_key_type": kind, "has_tounicode_reference": has_tu,
                "used_by_text": used,
                "missing_tounicode_but_needed": bool(used and needs and not has_tu),
            })
        except Exception:
            continue
    return result


def used_font_names(page: Any) -> set[str]:
    names: set[str] = set()
    try:
        for b in page.get_text("dict", sort=False).get("blocks", []):
            for ln in b.get("lines", []):
                for sp in ln.get("spans", []):
                    if (sp.get("text") or "").strip():
                        names.add(str(sp.get("font", "")))
    except Exception:
        pass
    return names


# ============================================================
# 7. تصویر: پیش‌پردازش و OCR
# ============================================================

def check_tesseract(command, requested, tessdata):
    try:
        import pytesseract
        from PIL import Image  # noqa: F401
    except ImportError as exc:
        return None, "", f"Python OCR packages unavailable: {exc}"
    candidate = command or os.environ.get("TESSERACT_CMD") or shutil.which("tesseract")
    if not candidate:
        for guess in (Path(r"C:\Program Files\Tesseract-OCR\tesseract.exe"),
                      Path(r"C:\Program Files (x86)\Tesseract-OCR\tesseract.exe")):
            if guess.is_file():
                candidate = str(guess)
                break
    if candidate:
        exe = Path(candidate).expanduser()
        if not exe.is_file():
            resolved = shutil.which(str(candidate))
            if not resolved:
                return None, "", f"Tesseract executable not found: {candidate}"
            exe = Path(resolved)
        pytesseract.pytesseract.tesseract_cmd = str(exe)
        os.environ["PATH"] = str(exe.parent) + os.pathsep + os.environ.get("PATH", "")
    if tessdata:
        os.environ["TESSDATA_PREFIX"] = str(Path(tessdata).expanduser().resolve())
    try:
        installed = set(pytesseract.get_languages(config=""))
    except Exception as exc:
        return None, "", f"Tesseract is not callable: {exc}"
    wanted = [p for p in requested.split("+") if p]
    missing = [p for p in wanted if p not in installed]
    if missing:
        return None, "", ("Required Tesseract language data missing: " + ", ".join(missing)
                          + f"; installed languages: {', '.join(sorted(installed))}")
    return pytesseract, "+".join(wanted), "OK"


def page_has_ink(page: Any, min_ratio: float = 0.0003) -> bool:
    try:
        pix = page.get_pixmap(dpi=40, colorspace=fitz.csGRAY, alpha=False)
        s = pix.samples
        dark = len(s) - len(s.translate(None, bytes(range(0, 200)))) if isinstance(s, bytes) else 1
        return dark / max(len(s), 1) >= min_ratio
    except Exception:
        return True


def render_gray(page: Any, dpi: int, clip: Any = None):
    from PIL import Image
    pix = page.get_pixmap(dpi=dpi, clip=clip, colorspace=fitz.csGRAY, alpha=False)
    return Image.frombytes("L", (pix.width, pix.height), pix.samples)


def otsu_threshold(img) -> int:
    hist = img.histogram()[:256]
    total = sum(hist)
    if not total:
        return 128
    sum_all = sum(i * h for i, h in enumerate(hist))
    w_b = sum_b = 0
    best, thr = -1.0, 128
    for t in range(256):
        w_b += hist[t]
        if not w_b:
            continue
        w_f = total - w_b
        if not w_f:
            break
        sum_b += t * hist[t]
        m_b, m_f = sum_b / w_b, (sum_all - sum_b) / w_f
        var = w_b * w_f * (m_b - m_f) ** 2
        if var > best:
            best, thr = var, t
    return thr


def binarize(gray):
    t = otsu_threshold(gray)
    return gray.point(lambda v: 255 if v > t else 0)


def strip_table_lines(binary):
    try:
        import numpy as np
        from PIL import Image
    except ImportError:
        return binary, 0
    ink = (np.asarray(binary) < 128)
    h, w = ink.shape

    def long_runs(a, minlen):
        r, c = a.shape
        p = np.zeros((r, c + 2), dtype=np.int8)
        p[:, 1:-1] = a
        d = np.diff(p, axis=1)
        sr, sc = np.nonzero(d == 1)
        er, ec = np.nonzero(d == -1)
        keep = (ec - sc) >= minlen
        return sr[keep], sc[keep], ec[keep]

    mask = np.zeros_like(ink)
    count = 0
    r, s, e = long_runs(ink, max(60, int(0.06 * w)))
    for rr, ss, ee in zip(r, s, e):
        mask[rr, ss:ee] = True
    count += len(r)
    r, s, e = long_runs(ink.T, max(60, int(0.04 * h)))
    for cc, ss, ee in zip(r, s, e):
        mask[ss:ee, cc] = True
    count += len(r)
    if not count:
        return binary, 0
    grown = mask.copy()
    grown[1:, :] |= mask[:-1, :]
    grown[:-1, :] |= mask[1:, :]
    grown[:, 1:] |= mask[:, :-1]
    grown[:, :-1] |= mask[:, 1:]
    out = np.where(ink & ~grown, 0, 255).astype("uint8")
    return Image.fromarray(out), count


def tesseract_words(pytesseract, img, lang: str, psm: int, min_conf: float) -> list[dict]:
    d = pytesseract.image_to_data(img, lang=lang, config=f"--oem 3 --psm {psm}",
                                  output_type=pytesseract.Output.DICT)
    words = []
    for i, txt in enumerate(d["text"]):
        txt = re.sub(r"[\u200e\u200f\u202a-\u202e\u2066-\u2069]", "", txt or "").strip()
        try:
            conf = float(d["conf"][i])
        except Exception:
            conf = -1
        if not txt or conf < 0 or conf < min_conf:
            continue
        x, y, w, h = d["left"][i], d["top"][i], d["width"][i], d["height"][i]
        words.append({"text": txt, "x0": x, "y0": y, "x1": x + w, "y1": y + h, "conf": conf,
                      "line": (d["block_num"][i], d["par_num"][i], d["line_num"][i])})
    return words


def explained_fraction(ref_ink, words: list[dict], size, min_conf: float = 40.0) -> float:
    from PIL import Image, ImageChops, ImageDraw
    mask = Image.new("L", size, 0)
    dr = ImageDraw.Draw(mask)
    for w in words:
        if w["conf"] >= min_conf:
            dr.rectangle([w["x0"] - 2, w["y0"] - 2, w["x1"] + 2, w["y1"] + 2], fill=255)
    total = ref_ink.histogram()[255]
    if not total:
        return 1.0
    return ImageChops.multiply(ref_ink, mask).histogram()[255] / total


def mean_conf(words: list[dict]) -> float:
    tot = sum(max(len(w["text"]), 1) for w in words)
    return sum(w["conf"] * max(len(w["text"]), 1) for w in words) / tot if tot else 0.0


def _crop_pad(img, ref_ink, pad: int = 40):
    from PIL import ImageOps
    bb = ref_ink.getbbox()
    if not bb:
        return img, (0, 0)
    x0, y0 = max(bb[0] - pad, 0), max(bb[1] - pad, 0)
    x1, y1 = min(bb[2] + pad, img.width), min(bb[3] + pad, img.height)
    return ImageOps.expand(img.crop((x0, y0, x1, y1)), border=pad, fill=255), (x0 - pad, y0 - pad)


def _shift(words, dx, dy):
    for w in words:
        w["x0"] += dx; w["x1"] += dx; w["y0"] += dy; w["y1"] += dy
    return words


def _has_alnum(t: str) -> bool:
    return bool(re.search(r"\w", t))


def fill_gaps(pytesseract, clean, ref_ink, words, lang, args, rounds: int = 2):
    from PIL import Image, ImageChops, ImageDraw, ImageOps
    added = 0
    for _ in range(rounds):
        if not words:
            return words, added
        hs = sorted(w["y1"] - w["y0"] for w in words)
        med_h = max(hs[len(hs) // 2], 12)
        mask = Image.new("L", ref_ink.size, 0)
        dr = ImageDraw.Draw(mask)
        for w in words:
            dr.rectangle([w["x0"] - 3, w["y0"] - 3, w["x1"] + 3, w["y1"] + 3], fill=255)
        unexp = ImageChops.subtract(ref_ink, mask)
        col = unexp.resize((1, unexp.height), Image.BOX)
        vals = list(col.getdata())
        thr = 255 * 0.004
        bands, cur = [], None
        for y, v in enumerate(vals):
            if v >= thr:
                if cur and y - cur[1] <= 0.5 * med_h:
                    cur[1] = y
                else:
                    cur = [y, y]
                    bands.append(cur)
        new_total = 0
        for y0, y1 in bands:
            if y1 - y0 < 0.5 * med_h:
                continue
            ink = unexp.crop((0, y0, unexp.width, y1 + 1)).histogram()[255]
            if ink < 0.4 * med_h * med_h:
                continue
            pad = int(0.7 * med_h)
            single = (y1 - y0) <= 2.2 * med_h
            band = unexp.crop((0, y0, unexp.width, y1 + 1))
            colv = list(band.resize((band.width, 1), Image.BOX).getdata())
            chunks, cs, last = [], None, None
            for x, v in enumerate(colv):
                if v > 0:
                    if cs is None:
                        cs = x
                    elif x - last > 1.5 * med_h:
                        chunks.append((cs, last))
                        cs = x
                    last = x
            if cs is not None:
                chunks.append((cs, last))
            nw = []
            pads = ([int(0.3 * med_h), int(0.6 * med_h), int(0.9 * med_h)] if single else [pad])
            for cx0, cx1 in chunks:
                bx0, bx1 = max(cx0 - pad, 0), min(cx1 + pad, clean.width - 1)
                best_nw, best_score = [], -1.0
                for vp in pads:
                    vy0, vy1 = max(y0 - vp, 0), min(y1 + vp, clean.height - 1)
                    crop = ImageOps.expand(clean.crop((bx0, vy0, bx1 + 1, vy1 + 1)), border=20, fill=255)
                    for psm in ((13,) if single else (6, 4)):
                        cand = tesseract_words(pytesseract, crop, lang, psm, args.min_conf)
                        sc = sum(w["conf"] * len(w["text"]) for w in cand if _has_alnum(w["text"]))
                        if sc > best_score:
                            best_nw, best_score = _shift(cand, bx0 - 20, vy0 - 20), sc
                nw.extend(best_nw)
            for w in nw:
                cx, cy = (w["x0"] + w["x1"]) / 2, (w["y0"] + w["y1"]) / 2
                if not _has_alnum(w["text"]):
                    continue
                if any(o["x0"] <= cx <= o["x1"] and o["y0"] <= cy <= o["y1"] for o in words):
                    continue
                w["line"] = ("gap", y0, w["line"][2])
                words.append(w)
                new_total += 1
        added += new_total
        if not new_total:
            break
    return words, added


def run_ocr_passes(pytesseract, gray, lang: str, args) -> dict:
    binary = binarize(gray)
    clean, nlines = strip_table_lines(binary)
    ref_ink = clean.point(lambda v: 255 if v < 128 else 0)
    cropped, (cdx, cdy) = _crop_pad(clean, ref_ink)
    plan = [(f"gray_psm{args.psm}", gray, args.psm, (0, 0)),
            ("crop_clean_psm6", cropped, 6, (cdx, cdy)),
            ("clean_psm4", clean, 4, (0, 0))][: max(1, args.ocr_passes)]
    best, tried = None, []
    for name, img, psm, (dx, dy) in plan:
        words = _shift(tesseract_words(pytesseract, img, lang, psm, args.min_conf), dx, dy)
        cov = explained_fraction(ref_ink, words, gray.size)
        conf = mean_conf(words)
        tried.append({"pass": name, "words": len(words), "coverage": round(cov, 3), "conf": round(conf, 1)})
        cand = {"name": name, "words": words, "coverage": cov, "conf": conf}
        if best is None or (0.65 * cov + 0.35 * conf / 100) > (0.65 * best["coverage"] + 0.35 * best["conf"] / 100):
            best = cand
        if cov >= 0.97 and conf >= 85:
            break
    added = 0
    if best["coverage"] < 0.95:
        best["words"], added = fill_gaps(pytesseract, clean, ref_ink, best["words"], lang, args)
        if added:
            best["coverage"] = explained_fraction(ref_ink, best["words"], gray.size)
            best["conf"] = mean_conf(best["words"])
            tried.append({"pass": "gap_fill", "words": added, "coverage": round(best["coverage"], 3),
                          "conf": round(best["conf"], 1)})
    best["tried"] = tried
    best["table_lines_removed"] = nlines
    return best


# ============================================================
# 7b. پالایش توکن‌های مشکوک
# ============================================================

_WL_NUM = "0123456789/.-:,"
_WL_ID = "0123456789/.-:_ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz"
_WL_ALPHA = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz"
_NUMLIKE = re.compile(r"[\d/.\-:,٬٫]+")


def _is_numlike(t: str) -> bool:
    return bool(_NUMLIKE.fullmatch(t)) and any(ch.isdigit() for ch in t)


def _is_idlike(t: str) -> bool:
    return any(ch.isdigit() for ch in t) and any(ch.isalpha() or ch in "/-." for ch in t)


def _ocr_crop(pytesseract, img, lang: str, psm: int, wl: str | None, min_conf: float = 0.0):
    cfg = f"--oem 3 --psm {psm}" + (f" -c tessedit_char_whitelist={wl}" if wl else "")
    try:
        d = pytesseract.image_to_data(img, lang=lang, config=cfg, output_type=pytesseract.Output.DICT)
    except Exception:
        return "", 0.0
    ws = []
    for i, t in enumerate(d["text"]):
        t = re.sub(r"[\u200e\u200f\u202a-\u202e\u2066-\u2069]", "", t or "").strip()
        try:
            c = float(d["conf"][i])
        except Exception:
            c = -1
        if t and c >= min_conf:
            ws.append((t, c))
    if not ws:
        return "", 0.0
    tot = sum(len(t) for t, _ in ws)
    return " ".join(t for t, _ in ws), sum(c * len(t) for t, c in ws) / max(tot, 1)


def refine_tokens(pytesseract, gray, words: list[dict], lang: str, args) -> tuple[list[dict], list[dict], list[dict]]:
    from PIL import Image, ImageOps
    if not words or getattr(args, "no_refine", False):
        return words, [], []
    hs = sorted(w["y1"] - w["y0"] for w in words)
    med_h = max(hs[len(hs) // 2], 10)
    order = sorted(range(len(words)), key=lambda i: (words[i]["y0"] + words[i]["y1"]) / 2)
    rows: list[list[int]] = []
    row_cy: list[float] = []
    for i in order:
        cy = (words[i]["y0"] + words[i]["y1"]) / 2
        if rows and abs(cy - row_cy[-1]) <= 0.5 * med_h:
            rows[-1].append(i)
            row_cy[-1] = sum((words[k]["y0"] + words[k]["y1"]) / 2 for k in rows[-1]) / len(rows[-1])
        else:
            rows.append([i])
            row_cy.append(cy)
    kinds: dict[int, str] = {}
    for idxs in rows:
        cls = [unit_class(words[k]["text"]) for k in idxs]
        r_cnt = cls.count("R")
        l_cnt = cls.count("L")
        for k in idxs:
            t, c = words[k]["text"], words[k]["conf"]
            if _is_numlike(t):
                kinds[k] = "num"
            elif _is_idlike(t) and not re.search(r"[\u0600-\u06FF]", t):
                kinds[k] = "id"
            elif re.fullmatch(r"[A-Za-z]{1,6}", t) and r_cnt >= 2 * max(l_cnt - 1, 0) + 2 and c < 96:
                kinds[k] = "latin"
            elif c < 55 and len(t) >= 2:
                kinds[k] = "low"
    groups: list[tuple[str, list[int]]] = []
    for idxs in rows:
        idxs = sorted(idxs, key=lambda k: words[k]["x0"])
        cur: list[int] = []
        for k in idxs:
            kd = kinds.get(k)
            if kd in ("num", "id"):
                if cur and words[k]["x0"] - words[cur[-1]]["x1"] <= 1.2 * med_h:
                    cur.append(k)
                else:
                    if cur:
                        groups.append(("grp", cur))
                    cur = [k]
            else:
                if cur:
                    groups.append(("grp", cur))
                    cur = []
                if kd in ("latin", "low"):
                    groups.append((kd, [k]))
        if cur:
            groups.append(("grp", cur))
    groups = groups[:60]

    new_words: list[dict] = []
    changes: list[dict] = []
    uncertain: list[dict] = []
    replaced: set[int] = set()
    for kind, idxs in groups:
        gw = [words[k] for k in idxs]
        x0, y0 = min(w["x0"] for w in gw), min(w["y0"] for w in gw)
        x1, y1 = max(w["x1"] for w in gw), max(w["y1"] for w in gw)
        orig_text = " ".join(w["text"] for w in sorted(gw, key=lambda w: w["x0"]))
        orig_conf = mean_conf(gw)
        if kind == "grp":
            kind = "id" if any(re.search(r"[A-Za-z]", w["text"]) for w in gw) else "num"
        pad = int(0.4 * med_h) + 4
        crop = gray.crop((max(x0 - pad, 0), max(y0 - pad, 0), min(x1 + pad, gray.width), min(y1 + pad, gray.height)))
        if crop.height < 56:
            f = min(3, int(56 / max(crop.height, 1)) + 1)
            crop = crop.resize((crop.width * f, crop.height * f), Image.LANCZOS)
        crop = ImageOps.expand(crop, border=12, fill=255)
        if kind == "num":
            hyps = [("eng", 7, _WL_NUM, True), ("eng", 13, _WL_NUM, True), ("fas", 7, None, False)]
        elif kind == "id":
            hyps = [("eng", 7, _WL_ID, True), ("eng", 13, _WL_ID, True), ("fas+eng", 7, None, False)]
        elif kind == "latin":
            hyps = [("eng", 8, _WL_ALPHA, True), ("fas", 8, None, False)]
        else:
            hyps = [("fas+eng", 8, None, False)]
        results = []
        for lg, psm, wl, wl_flag in hyps:
            txt, cf = _ocr_crop(pytesseract, crop, lg, psm, wl)
            if not txt:
                continue
            if kind == "num" and not _is_numlike(txt.replace(" ", "")):
                continue
            if kind == "id" and not any(ch.isdigit() for ch in txt):
                continue
            if kind == "latin" and not re.fullmatch(r"[A-Za-z]+", txt) and wl_flag:
                continue
            results.append({"text": txt, "conf": round(cf, 1), "bonus": 8 if (wl_flag and kind in ("num", "id")) else 0,
                            "lang": lg})
        if not results:
            if kind in ("num", "id"):
                uncertain.append({"text": orig_text, "conf": round(orig_conf, 1), "kind": kind, "agree": 1,
                                  "reason": "unverified_single_reading", "alternatives": []})
            continue
        best = max(results, key=lambda r: r["conf"] + r["bonus"])
        take = False
        if best["conf"] >= orig_conf + 3 and best["text"] != orig_text:
            take = True
        if (kind in ("num", "id") and best["bonus"] and best["conf"] >= 60 and orig_conf < 92
                and best["conf"] + best["bonus"] >= orig_conf + 3 and best["text"] != orig_text):
            take = True
        if kind == "latin" and re.fullmatch(r"\d{6,}", orig_text):
            take = False
            uncertain.append({"text": orig_text, "conf": round(orig_conf, 1), "kind": "digits_in_text_line",
                              "reason": "suggested_alternative_not_applied",
                              "alternatives": [r["text"] for r in results], "agree": 1})
        if take and kind in ("latin", "low"):
            if len(best["text"]) < max(2, 0.7 * len(orig_text)) or best["conf"] < 70:
                take = False
        final_text, final_conf = (best["text"], best["conf"]) if take else (orig_text, orig_conf)
        alts = [r for r in results if r["text"] != final_text]
        if take:
            changes.append({"kind": kind, "from": orig_text, "to": final_text, "conf_from": round(orig_conf, 1),
                            "conf_to": final_conf, "alternatives": alts})
            replaced.update(idxs)
            new_words.append({"text": final_text, "x0": x0, "y0": y0, "x1": x1, "y1": y1, "conf": final_conf,
                              "line": words[idxs[0]]["line"], "refined": True})
        if kind in ("num", "id"):
            def _nr(t: str) -> str:
                return t.translate(ANY_DIGIT_TO_LATIN).replace(" ", "").lower()
            readings = [_nr(orig_text)] + [_nr(r["text"]) for r in results]
            agree = sum(1 for x in readings if x == _nr(final_text))
            disagree = any(_nr(a["text"]) != _nr(final_text) and a["conf"] >= final_conf - 10 for a in alts)
            if agree < 2 or final_conf < 80 or disagree:
                uncertain.append({"text": final_text, "conf": round(final_conf, 1), "kind": kind, "agree": agree,
                                  "readings": len(readings),
                                  "reason": "single_reading" if agree < 2 else ("disagreement" if disagree else "low_conf"),
                                  "alternatives": [a["text"] for a in alts]})
    out = [w for i, w in enumerate(words) if i not in replaced] + new_words
    return out, changes, uncertain


def words_to_lines(words: list[dict], scale: float, y_off: float, x_off: float,
                   layout: str, cell_sep: str, cell_gap: float = 1.5, cell_order: str = "auto") -> list[Line]:
    if not words:
        return []
    page_rtl = sum(unit_class(w["text"]) == "R" for w in words) >= sum(unit_class(w["text"]) == "L" for w in words)
    hs = sorted(w["y1"] - w["y0"] for w in words)
    med_h = max(hs[len(hs) // 2], 6)
    groups: dict[tuple, list[dict]] = {}
    for w in words:
        groups.setdefault(w["line"], []).append(w)
    glist = []
    for ws in groups.values():
        cy = sum((w["y0"] + w["y1"]) / 2 for w in ws) / len(ws)
        glist.append([cy, ws])
    glist.sort(key=lambda g: g[0])
    if layout == "rows":
        rows: list[list] = []
        for cy, ws in glist:
            if rows and abs(cy - rows[-1][0]) <= 0.5 * med_h:
                rows[-1][1].extend(ws)
                rows[-1][0] = sum((w["y0"] + w["y1"]) / 2 for w in rows[-1][1]) / len(rows[-1][1])
            else:
                rows.append([cy, list(ws)])
    else:
        rows = glist
    lines: list[Line] = []
    for cy, ws in rows:
        ws = sorted(ws, key=lambda w: (w["x0"] + w["x1"]) / 2)
        cells: list[list[dict]] = [[ws[0]]]
        for a, b in zip(ws, ws[1:]):
            if b["x0"] - a["x1"] > cell_gap * med_h:
                cells.append([b])
            else:
                cells[-1].append(b)
        r_tot = l_tot = 0
        ctexts = []
        for cell in cells:
            texts = [w["text"] for w in cell]
            cls = [unit_class(t) for t in texts]
            r, l = cls.count("R"), cls.count("L")
            r_tot += r
            l_tot += l
            ctexts.append(" ".join(visual_to_logical(texts, _is_rtl_cell(r, l, page_rtl))))
        if cell_order == "rtl" or (cell_order == "auto" and _is_rtl_cell(r_tot, l_tot, page_rtl)):
            ctexts.reverse()
        text = cell_sep.join(t for t in ctexts if t)
        if not re.search(r"\w", text):
            continue
        lines.append(Line(y_off + cy * scale, x_off + min(w["x0"] for w in ws) * scale,
                          x_off + max(w["x1"] for w in ws) * scale, med_h * scale, text, "ocr",
                          mean_conf(ws)))
    return lines


# ============================================================
# 8. OCR صفحه / ناحیه
# ============================================================

def ocr_page_lines(page: Any, pytesseract, lang: str, args, clip: Any = None) -> tuple[list[Line], dict]:
    gray = render_gray(page, args.dpi, clip)
    info = run_ocr_passes(pytesseract, gray, lang, args)
    info["words"], info["refined"], info["uncertain"] = refine_tokens(pytesseract, gray, info["words"], lang, args)
    scale = 72.0 / args.dpi
    x_off = clip.x0 if clip is not None else 0.0
    y_off = clip.y0 if clip is not None else 0.0
    lines = words_to_lines(info["words"], scale, y_off, x_off, "blocks" if args.layout == "blocks" else "rows", args.cell_sep, cell_order=args.cell_order)
    return lines, info


def image_rects(page: Any, min_area_ratio: float = 0.005) -> list[Any]:
    rects = []
    pr = page.rect
    try:
        for item in page.get_image_info():
            bb = item.get("bbox")
            if not bb:
                continue
            r = fitz.Rect(bb) & pr
            if not r.is_empty and r.width * r.height >= min_area_ratio * pr.width * pr.height:
                rects.append(r)
    except Exception:
        pass
    return rects


def rect_union_ratio(rects: list[Any], page_rect: Any) -> float:
    clipped = []
    for item in rects:
        try:
            r = fitz.Rect(item) & page_rect
            if not r.is_empty and r.width > 0 and r.height > 0:
                clipped.append(r)
        except Exception:
            continue
    total_area = page_rect.width * page_rect.height
    if total_area <= 0 or not clipped:
        return 0.0
    xs = sorted({r.x0 for r in clipped} | {r.x1 for r in clipped})
    union = 0.0
    for x0, x1 in zip(xs, xs[1:]):
        if x1 <= x0:
            continue
        xm = (x0 + x1) / 2
        ys = sorted((r.y0, r.y1) for r in clipped if r.x0 < xm < r.x1)
        if not ys:
            continue
        covered, (start, end) = 0.0, ys[0]
        for a, b in ys[1:]:
            if a <= end:
                end = max(end, b)
            else:
                covered += end - start
                start, end = a, b
        covered += end - start
        union += (x1 - x0) * covered
    return min(1.0, union / total_area)


def get_image_coverage(page: Any) -> float:
    try:
        rects = [i.get("bbox") for i in page.get_image_info() if i.get("bbox")]
        return rect_union_ratio(rects, page.rect)
    except Exception:
        return 0.0


# ============================================================
# 8b. استخراج تخصصی امضاهای اداری و ساختار سربرگ (نسخه ۵.۳.۲)
# ============================================================

def _split_signature_rows(pil_rgba):
    """
    کامپوزیت تصویر RGBA امضا روی پس‌زمینه سفید، حذف جوهر آبی (B - R > 35)،
    و جداسازی دقیق سطر اول (نام) و سطر دوم (کد پرسنلی) بر اساس شکاف سفید افقی بین دو باند متنی.
    """
    from PIL import Image, ImageOps
    im = pil_rgba.convert("RGBA")
    bg = Image.new("RGBA", im.size, (255, 255, 255, 255))
    comp = Image.alpha_composite(bg, im).convert("RGB")
    try:
        import numpy as np
        arr = np.array(comp, dtype=np.int16)
        R, G, B = arr[:, :, 0], arr[:, :, 1], arr[:, :, 2]
        is_blue = (B - R) > 35
        is_black = (R < 155) & (G < 155) & (B < 155) & (~is_blue)
        clean = np.where(is_black, 0, 255).astype(np.uint8)
        out = Image.fromarray(clean, mode="L")
        inv = out.point(lambda v: 255 - v)
        bb = inv.getbbox()
        if bb:
            out = out.crop((max(0, bb[0] - 4), max(0, bb[1] - 4),
                            min(out.width, bb[2] + 4), min(out.height, bb[3] + 4)))
        bin_arr = (np.array(out) < 128).astype(np.uint8)
        row_ink = bin_arr.sum(axis=1)
        bands = []
        in_b, st = False, 0
        for y, val in enumerate(row_ink):
            if val > 0 and not in_b:
                in_b, st = True, y
            elif val == 0 and in_b:
                in_b = False
                if y - st >= 5:
                    bands.append((st, y - 1))
        if in_b and len(row_ink) - st >= 5:
            bands.append((st, len(row_ink) - 1))
        if len(bands) >= 2:
            # شکاف دقیق بین اولین باند اصلی (نام) و دومین باند اصلی (شماره پرسنلی)
            split_y = (bands[0][1] + bands[1][0]) // 2 + 1
        else:
            split_y = int(out.height * 0.52)
    except ImportError:
        r_ch = comp.split()[0]
        out = r_ch.point(lambda v: 0 if v < 135 else 255)
        inv = out.point(lambda v: 255 - v)
        bb = inv.getbbox()
        if bb:
            out = out.crop((max(0, bb[0] - 4), max(0, bb[1] - 4),
                            min(out.width, bb[2] + 4), min(out.height, bb[3] + 4)))
        split_y = int(out.height * 0.52)

    top_raw = out.crop((0, 0, out.width, max(1, split_y)))
    bot_raw = out.crop((0, min(out.height - 1, split_y), out.width, out.height))

    def _prep(sub):
        sub_up = sub.resize((sub.width * 3, sub.height * 3), Image.BICUBIC)
        # آستانه‌گذاری مجدد پس از بزرگ‌نمایی برای تیز کردن نقاط حروف (مثل ژ) و لبه‌های ارقام
        sub_sharp = sub_up.point(lambda v: 0 if v < 175 else 255)
        return ImageOps.expand(sub_sharp, border=32, fill=255)

    return _prep(top_raw), _prep(bot_raw), _prep(out)


def _select_signature_code(readings: list[tuple[str, float]]) -> tuple[str, str]:
    """
    انتخاب محافظه‌کارانه شماره پرسنلی از چند قرائت OCR.
    readings شامل (متن نامزد، confidence) است. هیچ نگاشت عددی حدسی انجام نمی‌شود.
    """
    votes: dict[str, list[float]] = {}
    for raw_text, confidence in readings:
        canonical = (raw_text or "").translate(ANY_DIGIT_TO_LATIN)
        canonical = re.sub(r"\D", "", canonical)
        if re.fullmatch(r"\d{4,6}", canonical):
            votes.setdefault(canonical, []).append(float(confidence))

    if not votes:
        return "", "no_candidate"

    ranked = sorted(
        votes.items(),
        key=lambda item: (len(item[1]), sum(item[1]) / len(item[1]), max(item[1])),
        reverse=True,
    )
    best_code, best_conf = ranked[0]
    best_avg = sum(best_conf) / len(best_conf)
    runner_count = len(ranked[1][1]) if len(ranked) > 1 else 0

    if len(best_conf) >= 2 and best_avg >= 45.0 and len(best_conf) > runner_count:
        return best_code, "consensus"
    if len(best_conf) == 1 and best_conf[0] >= 90.0 and len(ranked) == 1:
        return best_code, "single_high_confidence"
    if len(ranked) > 1:
        return "", "conflicting_candidates"
    return "", "insufficient_confidence"


def _extract_embedded_signatures(doc: Any, page: Any, pytesseract) -> list[dict]:
    """
    استخراج مستقیم تصاویر XObject امضا (PNG با پس‌زمینه شفاف) از PDF، پاک‌سازی جوهر آبی،
    خواندن نام و شماره پرسنلی بدون عبور کاراکتر یونیکد در خط فرمان و مرتب‌سازی از راست به چپ.
    """
    from PIL import Image
    import io
    sigs: list[dict] = []
    seen_xrefs: set[int] = set()
    for item in page.get_images(full=True):
        xref = int(item[0])
        if xref in seen_xrefs:
            continue
        seen_xrefs.add(xref)
        try:
            info = doc.extract_image(xref)
        except Exception:
            continue
        if not info or not info.get("image"):
            continue
        w, h = info.get("width", 0), info.get("height", 0)
        if not (220 <= w <= 550 and 110 <= h <= 350):
            continue
        rects = page.get_image_rects(xref)
        x_center = rects[0].x0 + rects[0].width / 2.0 if rects else (500.0 - len(sigs) * 200.0)
        if rects and rects[0].y0 < 0.35 * page.rect.height:
            continue

        raw_im = Image.open(io.BytesIO(info["image"]))
        top_img, bot_img, full_img = _split_signature_rows(raw_im)

        # ۱. خواندن کل بلوک دوخطی و سطر بالا با مدل fas (بدون Whitelist یونیکد در CLI ویندوز)
        name_txt, _ = _ocr_crop(pytesseract, top_img, "fas", 7, None, min_conf=5.0)
        if len(name_txt.strip()) < 4:
            name_txt, _ = _ocr_crop(pytesseract, full_img, "fas", 6, None, min_conf=5.0)
        name_clean = re.sub(r"[^\u0600-\u06FF\s\u200c]", " ", name_txt)
        name_clean = re.sub(r"[۰-۹٠-٩]", " ", name_clean)
        name_tokens = [t for t in name_clean.split() if len(t) >= 2]
        full_name = " ".join(name_tokens)

        # ۲. استخراج کد پرسنلی با جمع‌آوری همه فرضیه‌ها و ارزیابی توافق/confidence
        code_readings: list[tuple[str, float]] = []
        for img_c, lg_c, psm_c, wl_c in (
            (bot_img, "fas", 7, None),
            (bot_img, "fas", 6, None),
            (bot_img, "fas", 8, None),
            (full_img, "fas", 6, None),
            (bot_img, "eng", 7, "0123456789"),
            (bot_img, "eng", 6, "0123456789"),
        ):
            c_txt, c_conf = _ocr_crop(pytesseract, img_c, lg_c, psm_c, wl_c, min_conf=0.0)
            c_lat = c_txt.translate(ANY_DIGIT_TO_LATIN)
            for candidate in re.findall(r"(?<!\d)\d{4,6}(?!\d)", c_lat):
                code_readings.append((candidate, c_conf))

        code_val, code_status = _select_signature_code(code_readings)
        if not code_val and code_status != "no_candidate":
            print(
                f"WARNING: personnel ID was not accepted ({code_status}); "
                f"OCR candidates={[(v, round(c, 1)) for v, c in code_readings]}",
                file=sys.stderr,
            )

        if full_name or code_val:
            sigs.append({
                "x_center": x_center,
                "name": full_name,
                "code": code_val,
            })
    sigs.sort(key=lambda s: -s["x_center"])
    return sigs


def _recover_full_letter_number(native_num: str, ocr_text: str) -> str:
    """
    بازیابی ارقام انتهایی شماره نامه (مثل ۴۵۳۰۰۰) از روی متن OCR کل صفحه
    وقتی صفرهای انتهایی در فونت Native جا افتاده باشند.
    """
    lat_nat = native_num.translate(ANY_DIGIT_TO_LATIN)
    parts = lat_nat.split("/")
    if len(parts) != 3:
        return native_num
    prefix, mid, suffix = parts
    # جستجو در خروجی OCR کل صفحه برای الگوی مشابه (حتی اگر یک رقم میانی با خطای کوچک OCR خوانده شده باشد)
    lat_ocr = ocr_text.translate(ANY_DIGIT_TO_LATIN)
    candidates = re.findall(rf"\b{re.escape(prefix)}/\d{{2,4}}/({re.escape(suffix)}\d+)\b", lat_ocr)
    if candidates:
        best_suf = max(candidates, key=len)
        return f"{prefix}/{mid}/{best_suf}".translate(_LATIN_TO_FA)
    return native_num


def postprocess_official_letter(text: str, page: Any, lines: list[Line], pytesseract, lang: str, ocr_ready: bool, ocr_text: str = "") -> str:
    out_lines = text.split("\n")

    # ۱. ادغام شعار دوخطی سربرگ حتی اگر سطر «اولویت: عادی» بین دو بخش آن افتاده باشد
    slogan_idx = next((idx for idx, l in enumerate(out_lines) if "اقتصاد مقاومتی" in l), None)
    sec_idx = next((idx for idx, l in enumerate(out_lines) if "امنیت ملی" in l), None)
    if slogan_idx is not None and sec_idx is not None and sec_idx > slogan_idx:
        line1 = out_lines[slogan_idx].strip()
        line2 = out_lines[sec_idx].strip()
        if "|" in line2:
            parts = [p.strip() for p in line2.split("|")]
            part2 = next((p for p in parts if "امنیت ملی" in p), "")
            rest = [p for p in parts if "امنیت ملی" not in p and p]
            out_lines[slogan_idx] = re.sub(r"\s+", " ", f"{line1} {part2}").strip()
            if rest:
                out_lines[sec_idx] = " | ".join(rest)
            else:
                out_lines.pop(sec_idx)
        else:
            out_lines[slogan_idx] = re.sub(r"\s+", " ", f"{line1} {line2}").strip()
            out_lines.pop(sec_idx)

    # ۲. برچسب‌گذاری تاریخ/شماره/پیوست و بازیابی ارقام انتهایی شماره نامه
    header_done = False
    fixed_header: list[str] = []
    for ln in out_lines:
        s = ln.strip()
        if not header_done:
            if re.fullmatch(r"[۰-۹0-9]{4}/[۰-۹0-9]{2}/[۰-۹0-9]{2}", s):
                fixed_header.append(f"تاریخ: {s}")
                continue
            if re.fullmatch(r"[۰-۹0-9]{2,4}/[۰-۹0-9]{2,4}/[۰-۹0-9]{2,7}", s):
                if ocr_text:
                    s = _recover_full_letter_number(s, ocr_text)
                fixed_header.append(f"شماره: {s}")
                continue
            if s in ("دارد", "ندارد", "دارد.", "ندارد."):
                fixed_header.append(f"پیوست: {s}")
                continue
            if s.startswith("جناب آقای") or s.startswith("موضوع"):
                header_done = True
        fixed_header.append(ln)
    out_lines = fixed_header

    # ۳. استخراج نام و شماره پرسنلی امضاکنندگان از تصاویر XObject داخل PDF
    if ocr_ready and pytesseract is not None:
        sigs = _extract_embedded_signatures(page.parent, page, pytesseract)
        if sigs:
            sig_labels = ["امضا اول", "امضا دوم", "امضا سوم"]
            sig_formatted: list[str] = []
            for idx_s, sg in enumerate(sigs):
                lbl = sig_labels[idx_s] if idx_s < len(sig_labels) else f"امضا {idx_s + 1}"
                parts = [p for p in (sg["name"], sg["code"]) if p]
                if parts:
                    sig_formatted.append(f"{lbl}: {' '.join(parts)}")
            if sig_formatted:
                inserted = False
                new_lines: list[str] = []
                for ln in out_lines:
                    new_lines.append(ln)
                    if not inserted and ln.strip().startswith("اداره کل ") and "رئیس محترم" not in ln and "جهت استحضار" not in ln:
                        new_lines.extend(sig_formatted)
                        inserted = True
                if not inserted:
                    new_lines.extend(sig_formatted)
                out_lines = new_lines

    # ۴. اصلاح فوتر بدون فاصله انداختن بین ارقام فارسی
    final_lines: list[str] = []
    for ln in out_lines:
        if ln.startswith("آدرس:") or "صندوق پستی" in ln:
            ln = re.sub(r":(?=[^\s/])", ": ", ln)
            ln = re.sub(r"(?<=[\u0621-\u064A])(?=[۰-۹0-9])", " ", ln)
            ln = re.sub(r"(?<=[۰-۹0-9])(?=[\u0621-\u064A])", " ", ln)
            ln = re.sub(r"\s+", " ", ln).strip()
        elif "agri-bank.com" in ln or "نمابر" in ln:
            fax_m = re.search(r"([۰-۹0-9]{7,10})", ln)
            fax_num = fax_m.group(1) if fax_m else ""
            emails = re.findall(r"(?:ECE:)?[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}", ln)
            if fax_num and emails:
                ln = f"نمابر دیجیتال: {fax_num} | پست الکترونیک: {' | '.join(emails)}"
        elif "bki.ir" in ln or "biki.ir" in ln:
            ln = "www.bki.ir"
        final_lines.append(ln)

    return "\n".join(final_lines)


# 9a. واژه‌نامهٔ تخصصی/اداری
# ============================================================

DEFAULT_LEXICON: dict[str, Any] = {
    "glued": {
        "شایانذکر": "شایان ذکر", "درصورتیکه": "در صورتی که", "درصورتی‌که": "در صورتی که",
        "بهعنوان": "به عنوان", "ازآنجاییکه": "از آنجایی که", "بااین": "با این",
    },
    "words": ["همچنان", "شایان", "ذکر", "عنوان", "اداره", "محترم", "نامه", "شماره", "مورخ", "بازگشت",
              "سوئیچ", "کارت", "مدل", "یعنی", "صورتی", "بانک", "تراکنش", "شعبه", "درخواست", "مطابق",
              "پیرو", "احتراما", "خواهشمند", "دستور", "اقدام", "مدیریت", "سیستم", "پشتیبان"],
    "context_misreads": {},
    "options": {"confusable": False},
}
_CONFUSABLE = {"ج": "چحخ", "چ": "جحخ", "ح": "جچخ", "خ": "جچح", "ک": "گ", "گ": "ک", "د": "ذ", "ذ": "د",
               "ر": "ز", "ز": "ر", "س": "ش", "ش": "س", "ص": "ض", "ض": "ص", "ط": "ظ", "ظ": "ط",
               "ع": "غ", "غ": "ع", "ف": "ق", "ق": "ف", "ی": "ي", "ي": "ی", "ه": "ة"}
_PUNCT_EDGE = re.compile(r"^([^\w\u0600-\u06FF]*)(.*?)([^\w\u0600-\u06FF]*)$", re.S)


def load_lexicon(path: str | None) -> dict[str, Any]:
    lex = {k: (json.loads(json.dumps(v)) if isinstance(v, dict) else list(v)) for k, v in DEFAULT_LEXICON.items()}
    if path:
        data = json.loads(Path(path).expanduser().read_text(encoding="utf-8"))
        for k, v in data.items():
            if isinstance(v, dict):
                lex.setdefault(k, {}).update(v)
            elif isinstance(v, list):
                lex.setdefault(k, []).extend(x for x in v if x not in lex.get(k, []))
    return lex


def _ctx_ok(v: Any, toks: list[str]) -> bool:
    if not isinstance(v, dict) or not v.get("context"):
        return not isinstance(v, dict)
    plain = {t.strip("،.:؛") for t in toks}
    return any(c in plain for c in v["context"])


def apply_lexicon(text: str, lex: dict[str, Any]) -> tuple[str, list[dict]]:
    log: list[dict] = []
    words = set(lex.get("words", []))
    glued = {k.replace(ZWNJ, ""): v for k, v in lex.get("glued", {}).items()}
    misreads = dict(lex.get("context_misreads", {}))
    misreads_ic = {k.lower(): v for k, v in misreads.items() if isinstance(v, dict) and v.get("ignore_case")}
    confusable_on = bool(lex.get("options", {}).get("confusable"))
    out_lines = []
    for li, line in enumerate(text.split("\n")):
        toks = line.split(" ")
        n_r = sum(unit_class(t) == "R" for t in toks)
        persian_line = n_r >= max(2, len(toks) // 2)
        new = []
        for t in toks:
            m = _PUNCT_EDGE.match(t)
            pre, core, post = (m.group(1), m.group(2), m.group(3)) if m else ("", t, "")
            key = core.replace(ZWNJ, "")
            repl, rule = None, None
            if key in glued:
                repl, rule = glued[key], "glued"
            elif persian_line and (core in misreads or core.lower() in misreads_ic) and _ctx_ok(
                    misreads.get(core, misreads_ic.get(core.lower())), toks):
                v = misreads.get(core, misreads_ic.get(core.lower()))
                repl, rule = (v["to"] if isinstance(v, dict) else v), "context_misread"
            elif confusable_on and len(key) >= 4 and key not in words and re.search(r"[\u0600-\u06FF]", key):
                for i, ch in enumerate(key):
                    for alt in _CONFUSABLE.get(ch, ""):
                        cand = key[:i] + alt + key[i + 1:]
                        if cand in words:
                            repl, rule = cand, "confusable_char"
                            break
                    if repl:
                        break
            if repl and repl != core:
                log.append({"line": li + 1, "from": core, "to": repl, "rule": rule})
                t = pre + repl + post
            new.append(t)
        out_lines.append(" ".join(new))
    return "\n".join(out_lines), log


def repair_native_lines(page: Any, lines: list[Line], pytesseract, lang: str, args) -> tuple[str, list[dict], int] | None:
    from PIL import ImageOps
    out_lines: list[str] = []
    changes: list[dict] = []
    unresolved = 0
    total_tokens = 0
    for ln in lines:
        toks = [t for t in ln.text.split(" ") if t]
        total_tokens += len(toks)
        if ln.src != "native" or not any(_token_corrupt(t) for t in toks):
            out_lines.append(ln.text)
            continue
        pr = page.rect
        clip = fitz.Rect(max(ln.x0 - 8, pr.x0), max(ln.y - 1.25 * ln.size, pr.y0),
                         min(ln.x1 + 8, pr.x1), min(ln.y + 0.55 * ln.size, pr.y1))
        best_txt, best_cf = "", -1.0
        try:
            gray = render_gray(page, max(args.dpi, 300), clip)
            for pad in (16, 32):
                img = ImageOps.expand(gray, border=pad, fill=255)
                for psm in (13,):
                    t, cf = _ocr_crop(pytesseract, img, lang, psm, None)
                    if t and cf > best_cf:
                        best_txt, best_cf = t, cf
        except Exception:
            pass
        r = fuse_native_ocr(ln.text, best_txt, allow_partial=True) if best_txt else None
        if r is None:
            text, ch, un = ln.text, [], sum(_token_corrupt(t) for t in toks)
        else:
            text, ch, un = r
        if un:
            text = " ".join("".join("\ufffd" if _token_corrupt(c) else c for c in t) if _token_corrupt(t) else t
                            for t in text.split(" "))
        unresolved += un
        for c in ch:
            c["via"] = "line_reocr"
        changes.extend(ch)
        out_lines.append(text)
    if total_tokens and unresolved / total_tokens > 0.08:
        return None
    return lines_to_text([Line(l.y, l.x0, l.x1, l.size, t, l.src) for l, t in zip(lines, out_lines)]), changes, unresolved


# ============================================================
# 9b. یکسان‌سازی قالب تاریخ (پیش‌فرض جدید: ymd = سال/ماه/روز)
# ============================================================

_D = "\\d۰-۹٠-٩"
_DATE_YMD = re.compile(rf"(?<![{_D}/])([{_D}]{{4}})([/.\-])([{_D}]{{1,2}})\2([{_D}]{{1,2}})(?![{_D}/])")
_DATE_DMY = re.compile(rf"(?<![{_D}/])([{_D}]{{1,2}})([/.\-])([{_D}]{{1,2}})\2([{_D}]{{4}})(?![{_D}/])")
_LATIN_TO_FA = {ord(str(i)): "۰۱۲۳۴۵۶۷۸۹"[i] for i in range(10)}
_LATIN_TO_AR = {ord(str(i)): "٠١٢٣٤٥٦٧٨٩"[i] for i in range(10)}


def normalize_dates(text: str, fmt: str) -> tuple[str, list[dict]]:
    log: list[dict] = []
    if fmt == "keep" or not text:
        return text, log

    def val(sx: str) -> int:
        return int(sx.translate(ANY_DIGIT_TO_LATIN))

    def script_of(sx: str):
        c = sx[0]
        if c in "۰۱۲۳۴۵۶۷۸۹":
            return _LATIN_TO_FA
        if c in "٠١٢٣٤٥٦٧٨٩":
            return _LATIN_TO_AR
        return {}

    def build(y: str, mo: str, d: str, match: str) -> str:
        tr = script_of(y)
        yv, mv, dv = val(y), val(mo), val(d)
        if not (1200 <= yv <= 1500 or 1800 <= yv <= 2200) or not 1 <= mv <= 12 or not 1 <= dv <= 31:
            return match
        ys = f"{yv:04d}".translate(tr)
        ms = f"{mv:02d}".translate(tr)
        ds = f"{dv:02d}".translate(tr)
        new = f"{ds}/{ms}/{ys}" if fmt == "dmy" else f"{ys}/{ms}/{ds}"
        if new != match:
            log.append({"from": match, "to": new})
        return new

    text = _DATE_YMD.sub(lambda m: build(m.group(1), m.group(3), m.group(4), m.group(0)), text)
    text = _DATE_DMY.sub(lambda m: build(m.group(4), m.group(3), m.group(1), m.group(0)), text)
    return text, log


# ============================================================
# 9. انتخاب بین Native و OCR
# ============================================================

def _token_corrupt(t: str) -> bool:
    if "\ufffd" in t or CID_TOKEN.search(t):
        return True
    for ch in t:
        cat = unicodedata.category(ch)
        if cat in ("Co", "Cs", "Cc") or (cat[0] == "L" and _script_of(ch) == "foreign"):
            return True
    return False


def _tok_key(t: str) -> str:
    w = compare_words(t)
    return "".join(w) if w else t


def _wc_sim(bad: str, cand: str) -> float:
    import difflib
    a = "".join(ch for ch in bad if not (unicodedata.category(ch)[0] == "L" and _script_of(ch) == "foreign"
                                          or unicodedata.category(ch) in ("Co", "Cs", "Cc") or ch == "\ufffd"))
    b = "".join(compare_words(cand)) or cand
    a = "".join(compare_words(a)) or a
    if abs(len(bad) - len(cand)) > 2 or not b:
        return 0.0
    if not a:
        return 0.6 if abs(len(bad) - len(cand)) <= 1 else 0.0
    return difflib.SequenceMatcher(None, a, b, autojunk=False).ratio()


def _merge_chars(native_tok: str, ocr_tok: str) -> str:
    m = _PUNCT_EDGE.match(native_tok)
    pre, core, post = (m.group(1), m.group(2), m.group(3)) if m else ("", native_tok, "")
    m2 = _PUNCT_EDGE.match(ocr_tok)
    ocore = m2.group(2) if m2 else ocr_tok
    a = core.replace(ZWNJ, "")
    b = ocore.replace(ZWNJ, "").replace("ي", "ی").replace("ك", "ک")
    if len(a) != len(b) or not a:
        return ocr_tok
    out, k = [], 0
    for ch in core:
        if ch == ZWNJ:
            out.append(ch)
            continue
        out.append(b[k] if _token_corrupt(ch) else ch)
        k += 1
    return pre + "".join(out) + post


def fuse_native_ocr(native: str, ocr: str, allow_partial: bool = False):
    import difflib
    lines = native.split("\n")
    toks: list[tuple[int, str]] = [(li, t) for li, ln in enumerate(lines) for t in ln.split(" ") if t]
    if not toks:
        return None
    bad = [_token_corrupt(t) for _, t in toks]
    nbad = sum(bad)
    if nbad == 0 or nbad / len(toks) > 0.5:
        return None
    otoks = [t for t in ocr.replace("\n", " ").split(" ") if t]
    if not otoks:
        return None
    nk = [("\x00bad%d" % i) if bad[i] else _tok_key(t) for i, (_, t) in enumerate(toks)]
    ok = [_tok_key(t) for t in otoks]
    sm = difflib.SequenceMatcher(None, nk, ok, autojunk=False)
    new = [t for _, t in toks]
    changes: list[dict] = []
    resolved = 0
    for op, i1, i2, j1, j2 in sm.get_opcodes():
        idx_bad = [i for i in range(i1, i2) if bad[i]]
        if not idx_bad:
            continue
        pool = list(range(j1, j2))
        for i in idx_bad:
            scored = sorted(((-_wc_sim(toks[i][1], otoks[j]), j) for j in pool))
            if scored and -scored[0][0] >= 0.5:
                sc, j = -scored[0][0], scored[0][1]
                pool.remove(j)
                merged_tok = _merge_chars(toks[i][1], otoks[j])
                changes.append({"line": toks[i][0] + 1, "from": toks[i][1], "to": merged_tok, "sim": round(sc, 2),
                                "ocr_token": otoks[j]})
                new[i] = merged_tok
                resolved += 1
    if resolved < nbad:
        votes: dict[str, Counter] = {}
        for ch_ in changes:
            a_, b_ = ch_["from"].replace(ZWNJ, ""), ch_["to"].replace(ZWNJ, "")
            if len(a_) == len(b_):
                for x, y in zip(a_, b_):
                    if _token_corrupt(x):
                        votes.setdefault(x, Counter())[y.replace("ي", "ی").replace("ك", "ک")] += 1
        gmap = {k: v.most_common(1)[0][0] for k, v in votes.items()}
        for i in range(len(toks)):
            if bad[i] and new[i] == toks[i][1]:
                fixed = "".join(gmap.get(c, c) for c in toks[i][1])
                if not _token_corrupt(fixed):
                    changes.append({"line": toks[i][0] + 1, "from": toks[i][1], "to": fixed,
                                    "rule": "learned_glyph_map"})
                    new[i] = fixed
                    resolved += 1
        if resolved < nbad and not allow_partial:
            return None
    out_lines: list[list[str]] = [[] for _ in lines]
    for (li, _), t in zip(toks, new):
        out_lines[li].append(t)
    result = "\n".join(" ".join(l) for l in out_lines)
    if allow_partial:
        return result, changes, nbad - resolved
    return result, changes


def choose_text(native: str, ocr: str, native_hard: bool, ocr_conf: float, fusion_log: list | None = None) -> tuple[str, str, str, float]:
    if not ocr:
        return native, ("native_fallback_ocr_empty" if native else "ocr_empty"), "empty_fallback", 0.0
    if not native:
        return ocr, "full_page_ocr", "success", 0.0
    nw, ow = compare_words(native), compare_words(ocr)
    sim = word_f1(nw, ow)
    if native_hard:
        if sim >= 0.35:
            fused = fuse_native_ocr(native, ocr)
            if fused:
                if fusion_log is not None:
                    fusion_log.extend(fused[1])
                return fused[0], "native_repaired_by_ocr", f"fused_{len(fused[1])}_tokens", sim
        return ocr, "full_page_ocr", "native_rejected_corrupt", sim
    common = sum((Counter(nw) & Counter(ow)).values())
    native_in_ocr = common / max(len(nw), 1)
    if sim >= 0.70:
        return native, "native_verified_by_ocr", "agree_use_native", sim
    if native_in_ocr >= 0.75:
        return native, "native_verified_by_ocr", "native_subset_of_ocr", sim
    if sim < 0.40 and ocr_conf >= 60:
        return ocr, "full_page_ocr", "disagree_use_ocr", sim
    return native, "native_low_ocr_conf", "disagree_use_native", sim


def ocr_extra_lines(native_lines: list[Line], ocr_lines: list[Line], known_text: str = "",
                    min_conf: float = 60.0) -> list[Line]:
    all_native = Counter(w for l in native_lines for w in compare_words(l.text))
    all_native.update(compare_words(known_text))
    extras: list[Line] = []
    for ol in ocr_lines:
        ow = compare_words(ol.text)
        toks_ = [t for t in re.split(r"[\s|]+", ol.text) if t]
        if toks_ and all(len(t) <= 3 for t in toks_) and len(re.findall(r"\w", ol.text)) < 8:
            continue
        if not ow or (ol.conf is not None and ol.conf < min_conf):
            continue
        near = [l for l in native_lines if abs(l.y - ol.y) <= 1.0 * max(l.size, ol.size)]
        width = max(ol.x1 - ol.x0, 1.0)
        if any(min(l.x1, ol.x1) - max(l.x0, ol.x0) >= 0.3 * width for l in near):
            continue
        cnt = Counter(w for l in near for w in compare_words(l.text))
        cov_near = sum((Counter(ow) & cnt).values()) / len(ow)
        cov_all = sum((Counter(ow) & all_native).values()) / len(ow)
        if cov_near >= 0.7 or (cov_all >= 0.8 and len(ow) >= 3):
            continue
        extras.append(Line(ol.y, ol.x0, ol.x1, ol.size, ol.text, "ocr_extra", ol.conf))
    return extras


def merge_extras_into_text(selected: str, native_lines: list[Line], extras: list[Line]) -> str:
    sel = [l for l in selected.split("\n") if l.strip()]
    nat = [l for l in native_lines if l.src.startswith("native")]
    if len(sel) == len(nat):
        items = [(n.y, t) for n, t in zip(nat, sel)]
    else:
        items = [(1e9 + i, t) for i, t in enumerate(sel)]
    items += [(e.y, e.text) for e in extras]
    items.sort(key=lambda it: it[0])
    return "\n".join(t for _, t in items)


def unaccounted_ink(page: Any) -> tuple[float, float]:
    from PIL import Image, ImageChops, ImageDraw
    try:
        mu_lines, _ = _collect_chars(page)
        dpi = 100
        g = render_gray(page, dpi)
        binary = g.point(lambda v: 0 if v < 160 else 255)
        cleaned, _n = strip_table_lines(binary)
        ink = cleaned.point(lambda v: 255 if v < 128 else 0)
        mask = Image.new("L", g.size, 0)
        dr = ImageDraw.Draw(mask)
        sc = dpi / 72.0
        for ln in mu_lines:
            for c in ln:
                dr.rectangle([c["x0"] * sc - 3, (c["y"] - 1.0 * c["size"]) * sc - 3,
                              c["x1"] * sc + 3, (c["y"] + 0.4 * c["size"]) * sc + 3], fill=255)
        un = ImageChops.subtract(ink, mask)
        tot, u = ink.histogram()[255], un.histogram()[255]
        return (u / tot if tot else 0.0), u / float(g.size[0] * g.size[1])
    except Exception:
        return 0.0, 0.0


# ============================================================
# 10. تحلیل صفحه
# ============================================================

def _finish_ocr_lines(lines_: list[Line], args, corrections: list[dict]) -> None:
    for e in lines_:
        e.text = ocr_postprocess(e.text, args.normalize)
        if args.lexicon_mode != "off":
            e.text, c2 = apply_lexicon(e.text, args.lexicon_data)
            corrections.extend(c2)


def _rect_ok(r: Any) -> bool:
    return r.width >= 15 and r.height >= 10


def _unread_entry(rect: Any, page: Any, reason: str) -> dict:
    pct = 100.0 * rect.width * rect.height / max(page.rect.width * page.rect.height, 1)
    return {"bbox": [round(v, 1) for v in rect], "page_area_pct": round(pct, 2), "reason": reason}


def _has_text_inside(rect: Any, lines: list[Line]) -> bool:
    return any(rect.contains(fitz.Point((l.x0 + l.x1) / 2, l.y)) for l in lines)


def ocr_small_images(page: Any, pytesseract, lang: str, args) -> tuple[list[Line], list[dict], list[dict], list[dict]]:
    import copy
    a2 = copy.copy(args)
    a2.ocr_passes = 1
    new_lines: list[Line] = []
    unread: list[dict] = []
    refined: list[dict] = []
    uncertain: list[dict] = []
    rects = [r for r in image_rects(page, 0.001) if _rect_ok(r)][:6]
    for r in rects:
        rl, info = ocr_page_lines(page, pytesseract, lang, a2, clip=r)
        good = [w for w in info["words"] if _has_alnum(w["text"]) and w["conf"] >= 60
                and len(re.findall(r"\w", w["text"])) >= 2]
        keep = [l for l in rl if (l.conf or 0) >= 60 and len(re.findall(r"\w", l.text)) >= 2]
        if good and keep:
            new_lines.extend(keep)
            refined.extend(info.get("refined", []))
            uncertain.extend(info.get("uncertain", []))
            if len(keep) < len(rl):
                unread.append(_unread_entry(r, page, "partial_low_confidence_lines_dropped"))
        else:
            unread.append(_unread_entry(r, page, "image_without_recognised_text"))
    return new_lines, unread, refined, uncertain


def analyze_page(page, idx, total, args, pytesseract, effective_lang, ocr_ready):
    mu_text = clean_text(fix_presentation(page.get_text("text", sort=False)))
    lines, layout_used = extract_native_lines(page, args.layout, args.cell_sep, args.cell_order)
    native = lines_to_text(lines)
    if not native and mu_text:
        native = mu_text
    native, fa_native = persian_normalize(native, args.normalize)

    raw_for_flags = page.get_text("text", sort=False)
    quality = native_quality(native, raw_for_flags)
    used = used_font_names(page)
    fonts = inspect_fonts(page.parent, page, used)
    flags = list(quality["suspicious_flags"])
    if native and any(f["missing_tounicode_but_needed"] for f in fonts):
        flags.append("font_without_tounicode")

    coverage = get_image_coverage(page)
    sparse = len(native) < args.min_native_chars
    if sparse:
        flags.append("sparse_native_text")
    has_image = coverage >= args.image_threshold
    if has_image:
        flags.append("significant_image_area")
    un_ratio, un_frac = (0.0, 0.0)
    if native and args.mode == "auto":
        un_ratio, un_frac = unaccounted_ink(page)
        if un_ratio >= 0.25 and un_frac >= 0.0015:
            flags.append("unaccounted_ink")
    hard = bool(HARD_FLAGS.intersection(flags))

    if coverage >= 0.6 and native:
        page_type = "scanned_text_layer"
    elif has_image and native:
        page_type = "hybrid"
    elif has_image:
        page_type = "scanned"
    elif not native:
        page_type = "empty_or_vector_only"
    elif hard:
        page_type = "native_suspicious"
    else:
        page_type = "native_text"

    selected, method = native, "native"
    ocr_text, ocr_status, ocr_error = "", "not_attempted", ""
    sim, passes = None, []
    ocr_conf = 0.0
    fusion_log: list[dict] = []
    refined_log: list[dict] = []
    uncertain: list[dict] = []
    corrections: list[dict] = []
    unread: list[dict] = []
    ol: list[Line] = []
    derived: list[str] = []

    if args.mode == "off":
        should_ocr, ocr_status = False, "disabled"
    elif args.mode == "full":
        should_ocr = True
    else:
        should_ocr = has_image or sparse or hard or ("unaccounted_ink" in flags)

    if should_ocr and not ocr_ready:
        ocr_status, ocr_error = "unavailable", args.ocr_diagnostic
    elif should_ocr and not page_has_ink(page):
        ocr_status, method = "blank_page_skipped", "native"
    elif should_ocr:
        try:
            use_regions = (args.mode == "auto" and page_type == "hybrid" and not hard)
            if use_regions:
                region_lines: list[Line] = []
                kept = list(lines)
                for rect in [r for r in image_rects(page, 0.001) if _rect_ok(r)]:
                    rl, info = ocr_page_lines(page, pytesseract, effective_lang, args, clip=rect)
                    passes.append({"region": [round(v, 1) for v in rect], "tried": info["tried"]})
                    refined_log.extend(info.get("refined", []))
                    uncertain.extend(info.get("uncertain", []))
                    if any(_has_alnum(w["text"]) for w in info["words"]):
                        region_lines.extend(rl)
                        kept = [k for k in kept if not rect.contains(fitz.Point((k.x0 + k.x1) / 2, k.y))]
                    else:
                        unread.append(_unread_entry(rect, page, "image_without_recognised_text"))
                merged = sorted(kept + region_lines, key=lambda l: l.y)
                ocr_text = lines_to_text(sorted(region_lines, key=lambda l: l.y))
                ocr_text = ocr_postprocess(ocr_text, args.normalize)
                if region_lines:
                    selected = ocr_postprocess(lines_to_text(merged), args.normalize)
                    method, ocr_status = "native_plus_region_ocr", "success"
                    derived.append(ocr_text)
                else:
                    method, ocr_status = "native", "no_text_in_images"
            else:
                ol, info = ocr_page_lines(page, pytesseract, effective_lang, args)
                ocr_text = lines_to_text(ol)
                ocr_text = ocr_postprocess(ocr_text, args.normalize)
                ocr_conf = info["conf"]
                passes = info["tried"]
                refined_log.extend(info.get("refined", []))
                uncertain.extend(info.get("uncertain", []))
                selected, method, ocr_status, sim = choose_text(native, ocr_text, hard, ocr_conf, fusion_log)
                if method == "full_page_ocr":
                    derived.append(selected)
                elif method == "native_repaired_by_ocr":
                    derived.append(" ".join(c["to"] for c in fusion_log))
                if ocr_status == "native_rejected_corrupt" and native and (sim or 0) >= 0.35:
                    rep_res = repair_native_lines(page, lines, pytesseract, effective_lang, args)
                    if rep_res:
                        selected, rch, un = rep_res
                        selected = persian_normalize(selected, args.normalize)[0]
                        fusion_log.extend(rch)
                        method = "native_repaired_by_line_ocr"
                        derived.append(" ".join(c["to"] for c in rch))
                        ocr_status = f"repaired_{len(rch)}_tokens" + (f"_gaps_{un}" if un else "")
                if method.startswith("native") and native and method != "native_plus_region_ocr":
                    extras = ocr_extra_lines(lines, ol, known_text=selected)
                    if extras:
                        _finish_ocr_lines(extras, args, corrections)
                        derived.append("\n".join(e.text for e in extras))
                        selected = persian_normalize(merge_extras_into_text(selected, lines, extras),
                                                     args.normalize)[0]
                        method = method + "+ocr_extra"
                        ocr_status = f"{ocr_status}|extras_{len(extras)}_lines"
                good_ol = [l for l in ol if (l.conf or 0) >= 60 and len(re.findall(r"\w", l.text)) >= 2]
                for rect in [r for r in image_rects(page, 0.001) if _rect_ok(r)]:
                    if not _has_text_inside(rect, good_ol) and not _has_text_inside(rect, list(lines)):
                        unread.append(_unread_entry(rect, page, "image_without_recognised_text"))
        except Exception as exc:  # pragma: no cover
            selected, method = native, ("native_fallback_ocr_error" if native else "ocr_error")
            ocr_status, ocr_error = "error_fallback", f"{type(exc).__name__}: {exc}"

    if args.mode == "auto" and ocr_ready and native and not should_ocr and method == "native":
        sm_lines, sm_unread, sm_ref, sm_unc = ocr_small_images(page, pytesseract, effective_lang, args)
        unread.extend(sm_unread)
        refined_log.extend(sm_ref)
        uncertain.extend(sm_unc)
        if sm_lines:
            _finish_ocr_lines(sm_lines, args, corrections)
            derived.append("\n".join(e.text for e in sm_lines))
            for e in sm_lines:
                e.src = "ocr_extra"
            for e in sm_lines:
                if e.conf is not None and (e.conf < 80 or len(re.findall(r"\w", e.text)) <= 3):
                    uncertain.append({"text": e.text, "conf": round(e.conf, 1), "kind": "image_text",
                                      "reason": "low_conf_image_text", "agree": 1, "alternatives": []})
            selected = persian_normalize(lines_to_text(sorted(list(lines) + sm_lines, key=lambda l: l.y)),
                                         args.normalize)[0]
            method, ocr_status = "native_plus_image_ocr", f"images_{len(sm_lines)}_lines"

    if args.lexicon_mode != "off" and selected and method in ("full_page_ocr", "native_plus_region_ocr"):
        selected, corrections = apply_lexicon(selected, args.lexicon_data)
    if args.zwnj_to_space:
        selected = selected.replace(ZWNJ, " ")
    selected, date_changes = normalize_dates(selected, args.date_format)

    # پس‌پردازش ساختاری نامه‌های اداری (شعار سربرگ، تاریخ/شماره/پیوست، امضاکنندگان و فوتر)
    if selected and not getattr(args, "no_letter_struct", False):
        selected = postprocess_official_letter(selected, page, lines, pytesseract, effective_lang, ocr_ready, ocr_text)
        # حذف تصاویر امضا و لوگوهای تزئینی سربرگ (یک‌چهارم بالایی صفحه با مساحت زیر ۲٪) از لیست نواحی خوانده‌نشده
        unread = [
            u for u in unread
            if not (0.50 * page.rect.height <= u["bbox"][1] <= 0.90 * page.rect.height)
            and not (u["bbox"][1] < 0.25 * page.rect.height and u["page_area_pct"] < 2.0)
        ]

    def _nrm(t: str) -> str:
        return re.sub(r"[\s\u200c]+", "", t.translate(ANY_DIGIT_TO_LATIN)).lower()
    der_norm = _nrm("\n".join(derived))
    sel_norm = _nrm(selected)
    uncertain = [u for u in uncertain if _nrm(u["text"]) in der_norm and _nrm(u["text"]) in sel_norm]
    reasons: list[str] = []
    if uncertain and args.numeric_review == "strict":
        reasons.append("uncertain_numeric_or_identifier_tokens")
    big_unread = [u for u in unread if u["page_area_pct"] >= args.review_min_region_pct]
    if big_unread:
        reasons.append("unread_image_regions")
    if ocr_status in ("disagree_use_native", "disagree_use_ocr"):
        reasons.append("native_ocr_disagreement")
    if "\ufffd" in selected:
        reasons.append("unresolved_glyphs")
    if should_ocr and not ocr_ready:
        reasons.append("ocr_unavailable")
    if ocr_conf and ocr_conf < 70 and "ocr" in method:
        reasons.append("low_ocr_confidence")
    if hard and method == "native":
        reasons.append("corrupt_native_unrepaired")

    report = {
        "page": idx, "total_pages": total, "page_type": page_type,
        "needs_review": bool(reasons), "review_reasons": reasons, "unread_regions": unread,
        "native_chars": len(native), "ocr_chars": len(ocr_text), "output_chars": len(selected),
        "image_coverage_ratio": round(coverage, 5),
        "native_quality": quality,
        "detection_flags": sorted(set(flags)),
        "native_hard_corruption": hard, "layout_used": layout_used,
        "ocr_attempted": should_ocr, "ocr_method": method, "ocr_status": ocr_status,
        "ocr_error": ocr_error, "ocr_mean_conf": round(ocr_conf, 1),
        "native_ocr_similarity": None if sim is None else round(sim, 3),
        "ocr_passes": passes, "fonts": fonts,
        "unaccounted_ink_ratio": round(un_ratio, 3),
        "refined_tokens": refined_log, "uncertain_tokens": uncertain,
        "fusion_changes": fusion_log, "lexicon_corrections": corrections, "date_changes": date_changes,
    }
    return native, ocr_text, selected, report


# ============================================================
# 11. اجرای اصلی
# ============================================================

def parse_pages(spec: str | None, total: int) -> list[int]:
    if not spec:
        return list(range(1, total + 1))
    pages: set[int] = set()
    for part in spec.split(","):
        part = part.strip()
        if not part:
            continue
        if "-" in part:
            a, b = part.split("-", 1)
            lo = int(a) if a else 1
            hi = int(b) if b else total
            pages.update(range(lo, hi + 1))
        else:
            pages.add(int(part))
    return sorted(p for p in pages if 1 <= p <= total)


def main() -> int:
    configure_console()
    ap = argparse.ArgumentParser(description="PDF Native Text + OCR (Persian/Arabic/English)")
    ap.add_argument("pdf", help="مسیر PDF ورودی")
    ap.add_argument("-o", "--output")
    ap.add_argument("--mode", choices=("auto", "full", "off"), default="full")
    ap.add_argument("--lang", default=DEFAULT_LANG)
    ap.add_argument("--dpi", type=int, default=300)
    ap.add_argument("--psm", type=int, default=3)
    ap.add_argument("--ocr-passes", type=int, default=3, help="حداکثر تعداد تلاش OCR برای هر صفحه (1..3)")
    ap.add_argument("--min-conf", type=float, default=10.0, help="حداقل confidence کلمات OCR")
    ap.add_argument("--layout", choices=("auto", "rows", "blocks"), default="auto")
    ap.add_argument("--cell-sep", default=" | ")
    ap.add_argument("--cell-order", choices=("auto", "rtl", "ltr"), default="auto")
    ap.add_argument("--normalize", choices=("auto", "on", "off"), default="auto")
    ap.add_argument("--lexicon", help="فایل JSON واژه‌نامه")
    ap.add_argument("--lexicon-mode", choices=("safe", "off"), default="safe")
    ap.add_argument("--id-pattern", action="append", default=[])
    ap.add_argument("--lexicon-confusable", action="store_true")
    ap.add_argument("--review-min-region-pct", type=float, default=0.3)
    ap.add_argument("--numeric-review", choices=("strict", "off"), default="strict")
    ap.add_argument("--fail-on-review", action="store_true")
    ap.add_argument("--date-format", choices=("ymd", "dmy", "keep"), default="ymd",
                    help="قالب تاریخ در خروجی: ymd=سال/ماه/روز (پیش‌فرض)، dmy=روز/ماه/سال، keep=بدون تغییر")
    ap.add_argument("--no-letter-struct", action="store_true", help="غیرفعال‌کردن ساختاردهی خودکار نامه اداری")
    ap.add_argument("--report", action="store_true", help="Deprecated: sidecar reports are no longer generated in v5.4.0")
    ap.add_argument("--zwnj-to-space", action="store_true")
    ap.add_argument("--no-refine", action="store_true")
    ap.add_argument("--min-native-chars", type=int, default=45)
    ap.add_argument("--image-threshold", type=float, default=0.08)
    ap.add_argument("--pages")
    ap.add_argument("--password")
    ap.add_argument("--tesseract-cmd")
    ap.add_argument("--tessdata")
    ap.add_argument("--keep-empty-pages", action="store_true")
    ap.add_argument("--check", action="store_true")
    args = ap.parse_args()

    if not 100 <= args.dpi <= 600:
        ap.error("--dpi must be between 100 and 600")
    if args.min_native_chars < 0:
        ap.error("--min-native-chars cannot be negative")
    if not 0 < args.image_threshold <= 1:
        ap.error("--image-threshold must be in (0, 1]")
    if not 1 <= args.ocr_passes <= 3:
        ap.error("--ocr-passes must be 1..3")

    src = Path(args.pdf).expanduser().resolve()
    if not src.is_file() or src.suffix.lower() != ".pdf":
        ap.error(f"PDF file not found or invalid: {src}")

    pytesseract, effective_lang, diagnostic = None, "", "OCR disabled"
    if args.mode != "off":
        pytesseract, effective_lang, diagnostic = check_tesseract(args.tesseract_cmd, args.lang, args.tessdata)
    args.ocr_diagnostic = diagnostic
    args.lexicon_data = load_lexicon(args.lexicon)
    if args.lexicon_confusable:
        args.lexicon_data.setdefault("options", {})["confusable"] = True
    for pat in args.id_pattern:
        ID_PATTERNS.append(re.compile(pat))
    ocr_ready = args.mode != "off" and pytesseract is not None

    if args.check:
        print(f"PyMuPDF: {getattr(fitz, 'VersionBind', 'unknown')}")
        print(f"OCR mode: {args.mode}")
        print(f"Tesseract: {diagnostic}")
        try:
            import numpy  # noqa: F401
            print("numpy: OK (table-line removal enabled)")
        except ImportError:
            print("numpy: missing (table-line removal disabled)")
        return 2 if (args.mode != "off" and not ocr_ready) else 0

    out = (Path(args.output).expanduser().resolve() if args.output else src.with_name(src.stem + "_ocr.txt"))
    out.parent.mkdir(parents=True, exist_ok=True)
    pages_output, diagnostics = [], []
    doc = fitz.open(src)
    try:
        if doc.needs_pass:
            if not args.password or not doc.authenticate(args.password):
                raise RuntimeError("PDF is encrypted; use --password.")
        total = len(doc)
        wanted = parse_pages(args.pages, total)
        print("=" * 72)
        print(f"PDF OCR v{VERSION} | {src.name} | pages={len(wanted)}/{total}")
        print(f"Mode={args.mode} | layout={args.layout} | OCR={'ready' if ocr_ready else diagnostic}")
        print("=" * 72)
        for idx in wanted:
            page = doc[idx - 1]
            native, ocr_text, selected, row = analyze_page(page, idx, total, args, pytesseract,
                                                           effective_lang, ocr_ready)
            diagnostics.append(row)
            if selected or args.keep_empty_pages:
                qc = ""
                if row["needs_review"]:
                    qc = (f"\n<!-- review: {', '.join(row['review_reasons'])} | unread_regions="
                          f"{len(row['unread_regions'])} | uncertain_tokens={len(row['uncertain_tokens'])} -->")
                pages_output.append(f"<!-- page:{idx} -->{qc}\n{selected}")
            print(f"[{idx}/{total}]{' ⚠ REVIEW' if row['needs_review'] else ''} {row['page_type']} | {row['ocr_method']} | "
                  f"native={len(native)} OCR={len(ocr_text)} out={len(selected)}"
                  + (f" | flags={','.join(f for f in row['detection_flags'] if f in HARD_FLAGS)}"
                     if row["native_hard_corruption"] else ""))
            if row["ocr_error"]:
                print(f"  WARNING: {row['ocr_error']}", file=sys.stderr)
    finally:
        doc.close()

    review_pages = [r for r in diagnostics if r["needs_review"]]
    header = [f"# PDF OCR output | version={VERSION}", f"# source={src.name}", f"# mode={args.mode}",
              f"# language={effective_lang or args.lang}", f"# date_format={args.date_format}",
              f"# pages_needing_review={[r['page'] for r in review_pages] or 'none'}",
              "# Stored text is logical Unicode (visual order converted to logical; presentation forms normalized).",
              ""]
    out.write_text("\n\n".join(header + pages_output) + "\n", encoding="utf-8", newline="\n")
    if args.report:
        print("WARNING: --report is deprecated and ignored in v5.4.0; only the final TXT is generated.", file=sys.stderr)
    print("\nDONE")
    print(f"Pages needing review: {[r['page'] for r in review_pages] or 'none'}")
    print(f"TXT: {out}")
    return 3 if (args.fail_on_review and review_pages) else 0




# ============================================================
# 12. Programmatic Copilot Adapter (ADR-010 SHA-256 + Smart Worklist)
# ============================================================

def compute_file_sha256(file_path: str | Path) -> str:
    """Compute immutable SHA-256 digest of original raw file bytes before extraction (ADR-010)."""
    h = hashlib.sha256()
    with open(file_path, "rb") as fh:
        for block in iter(lambda: fh.read(65536), b""):
            h.update(block)
    return h.hexdigest()


def get_ocr_engine_profile(command: str | None = None, lang: str = DEFAULT_LANG, tessdata: str | None = None) -> dict[str, Any]:
    """Return structured OCR runtime profile without raising if PyMuPDF/Tesseract are absent."""
    pytesseract_mod, effective_lang, diagnostic = check_tesseract(command, lang, tessdata)
    has_fitz = fitz is not None
    try:
        import numpy  # noqa: F401
        has_numpy = True
    except ImportError:
        has_numpy = False
    return {
        "engine": "pdf_ocr_hybrid",
        "version": VERSION,
        "default_lang": DEFAULT_LANG,
        "effective_lang": effective_lang or lang,
        "pymupdf_available": has_fitz,
        "pymupdf_version": getattr(fitz, "VersionBind", None) if has_fitz else None,
        "tesseract_ready": pytesseract_mod is not None,
        "tesseract_diagnostic": diagnostic,
        "table_line_removal_available": has_numpy,
        "modes": ["auto", "full", "off"],
        "features": [
            "native_char_geometry_bidi_logical_order",
            "zwnj_and_presentation_form_restoration",
            "otsu_binarization_and_table_line_stripping",
            "multi_pass_coverage_gap_fill_ocr",
            "numeric_and_id_token_refinement",
            "signature_xobject_personnel_code_extraction",
            "smart_worklist_review_flags",
            "raw_file_bytes_sha256_provenance",
        ],
    }


def extract_pdf_with_report(
    pdf_path: str | Path,
    mode: str = "auto",
    lang: str = DEFAULT_LANG,
    dpi: int = 300,
    date_format: str = "ymd",
    no_letter_struct: bool = False,
    tesseract_cmd: str | None = None,
    tessdata: str | None = None,
) -> dict[str, Any]:
    """Programmatic entrypoint for the Copilot Document Intelligence worker."""
    if fitz is None:
        raise RuntimeError("PyMuPDF (pymupdf/fitz) is not installed in this environment.")
    src = Path(pdf_path).expanduser().resolve()
    if not src.is_file():
        raise FileNotFoundError(f"PDF not found: {src}")
    source_sha256 = compute_file_sha256(src)
    pytesseract_mod, effective_lang, diagnostic = (
        (None, "", "OCR disabled") if mode == "off" else check_tesseract(tesseract_cmd, lang, tessdata)
    )
    ocr_ready = mode != "off" and pytesseract_mod is not None
    ns = argparse.Namespace(
        mode=mode, lang=lang, dpi=dpi, psm=3, ocr_passes=3, min_conf=10.0,
        layout="auto", cell_sep=" | ", cell_order="auto", normalize="auto",
        lexicon=None, lexicon_mode="safe", id_pattern=[], lexicon_confusable=False,
        review_min_region_pct=0.3, numeric_review="strict", fail_on_review=False,
        date_format=date_format, no_letter_struct=no_letter_struct, report=False,
        zwnj_to_space=False, no_refine=False, min_native_chars=45, image_threshold=0.08,
        ocr_diagnostic=diagnostic, lexicon_data={"exact": {}, "words": [], "options": {}},
    )
    pages_out: list[str] = []
    diagnostics: list[dict[str, Any]] = []
    doc = fitz.open(src)
    try:
        total = len(doc)
        for idx in range(1, total + 1):
            _, _, selected, row = analyze_page(doc[idx - 1], idx, total, ns, pytesseract_mod, effective_lang, ocr_ready)
            diagnostics.append(row)
            if selected:
                pages_out.append(f"<!-- page:{idx} -->\n{selected}")
    finally:
        doc.close()
    review_pages = [r["page"] for r in diagnostics if r["needs_review"]]
    return {
        "engine": "pdf_ocr_hybrid",
        "version": VERSION,
        "source_name": src.name,
        "source_sha256": source_sha256,
        "byte_size": src.stat().st_size,
        "mode": mode,
        "ocr_ready": ocr_ready,
        "ocr_diagnostic": diagnostic,
        "page_count": len(diagnostics),
        "review_pages": review_pages,
        "needs_worklist_review": bool(review_pages),
        "pages": diagnostics,
        "combined_text": "\n\n".join(pages_out),
    }


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except KeyboardInterrupt:
        print("Interrupted.", file=sys.stderr)
        raise SystemExit(130)
    except Exception as exc:
        configure_console()
        print(f"FATAL: {type(exc).__name__}: {exc}", file=sys.stderr)
        raise SystemExit(1)
