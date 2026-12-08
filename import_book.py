#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
韩语记单词 —— 课本数据与音频生成脚本

从《首尔大学韩国语1（总结 有音频）.xlsx》和两个教材 MP3 目录生成：
  book_data.js   16 课正文、语法表、音轨清单
  单词.csv        857 个单词（供 build.py 使用）
  book_audio/     教材音频副本，按课命名

用法：
    python3 import_book.py

设计要点：
- 内嵌音频是完整教材音轨，用 MP3 帧哈希定位到原文件，避免按文件名猜。
- 未标注的教材音轨按顺序归入相邻课，界面显示为「补充音频」。
- 脚本可重复运行；生成物每次都整体重建。
"""

import hashlib
import json
import os
import posixpath
import re
import shutil
import sys
import zipfile
import xml.etree.ElementTree as ET

HERE = os.path.dirname(os.path.abspath(__file__))
BOOK_ROOT = "/Users/zhoujiayi/Desktop/学习/韩语/首尔大学韩国语"
XLSX_PATH = os.path.join(BOOK_ROOT, "首尔大学韩国语1（总结 有音频）.xlsx")
GRAMMAR_XLSX_PATH = os.path.join(BOOK_ROOT, "首尔大学韩国语1（总结）.xlsx")
MP3_DIRS = [
    os.path.join(BOOK_ROOT, "首尔大学韩国语1学生用书1-8课MP3"),
    os.path.join(BOOK_ROOT, "首尔大学韩国语1学生用书9-16课MP3"),
]
OUT_DATA = os.path.join(HERE, "book_data.js")
OUT_CSV = os.path.join(HERE, "单词.csv")
OUT_AUDIO = os.path.join(HERE, "book_audio")

NS = "{http://schemas.openxmlformats.org/spreadsheetml/2006/main}"
R_NS = "{http://schemas.openxmlformats.org/officeDocument/2006/relationships}"
D_NS = "{http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing}"

SECTION_RE = re.compile(r"^\d+\s*(?:课)?\s*[-–—]\s*(语法和表达方式|口语|听力|读写)\s*(\d*)")
GROUP_RE = re.compile(r"^\d+\.")
SUBTITLE_RE = re.compile(r"^\d+\)?$")

TYPE_MAP = {
    "语法和表达方式": "grammar",
    "口语": "speaking",
    "听力": "listening",
    "读写": "reading",
}

BITRATE_V1 = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 0]
SAMPLERATE = [44100, 48000, 32000, 0]


# ---------------------------------------------------------------- xlsx 读取


def shared_strings(z):
    try:
        root = ET.fromstring(z.read("xl/sharedStrings.xml"))
    except KeyError:
        return []
    out = []
    for si in root.findall(NS + "si"):
        out.append("".join(t.text or "" for t in si.iter(NS + "t")))
    return out


def cell_text(c, ss):
    t = c.get("t")
    v = c.find(NS + "v")
    isv = c.find(NS + "is")
    if t == "s" and v is not None:
        return ss[int(v.text)]
    if t == "inlineStr" and isv is not None:
        return "".join(x.text or "" for x in isv.iter(NS + "t"))
    return v.text if v is not None else ""


def sheet_cells(z, path, ss):
    root = ET.fromstring(z.read(path))
    cells = {}
    for row in root.findall(NS + "sheetData/" + NS + "row"):
        for c in row.findall(NS + "c"):
            ref = c.get("r")
            if ref:
                cells[ref] = cell_text(c, ss)
    return cells, root


def row_of(ref):
    m = re.match(r"[A-Z]+(\d+)$", ref)
    return int(m.group(1)) if m else 0


def col_of(ref):
    m = re.match(r"([A-Z]+)\d+$", ref)
    return m.group(1) if m else ""


def workbook_sheets(z):
    wb = ET.fromstring(z.read("xl/workbook.xml"))
    rels = ET.fromstring(z.read("xl/_rels/workbook.xml.rels"))
    rid2target = {}
    for rel in rels:
        rid2target[rel.get("Id")] = rel.get("Target")
    out = []
    for sh in wb.find(NS + "sheets"):
        name = sh.get("name")
        rid = sh.get(R_NS + "id")
        target = rid2target.get(rid, "")
        if not target:
            continue
        path = target.lstrip("/")
        if not path.startswith("xl/"):
            path = "xl/" + path
        out.append((name, posixpath.normpath(path)))
    return out


def sheet_rels(z, sheet_path):
    base = posixpath.dirname(sheet_path)
    name = posixpath.basename(sheet_path)
    rel_path = posixpath.join(base, "_rels", name + ".rels")
    try:
        root = ET.fromstring(z.read(rel_path))
    except KeyError:
        return {}
    return {rel.get("Id"): rel.get("Target") for rel in root}


def resolve_target(base_dir, target):
    if target.startswith("/"):
        return target.lstrip("/")
    return posixpath.normpath(posixpath.join(base_dir, target))


# ---------------------------------------------------------------- MP3 帧


def mp3_payload(data):
    """从 OLE 容器或普通文件中取出 MP3 字节。"""
    i = data.find(b"ID3")
    if i >= 0:
        return data[i:]
    # 没有 ID3 时，从第一个合法帧同步字开始
    for j in range(len(data) - 4):
        b1 = data[j + 1]
        if data[j] == 0xFF and (b1 & 0xE0) == 0xE0:
            if ((b1 >> 3) & 3) == 3 and ((b1 >> 1) & 3) == 1:
                return data[j:]
    return data


def parse_frames(data):
    """返回 (帧 MD5 列表, 采样率)。"""
    if data[:3] == b"ID3":
        size = ((data[6] & 0x7F) << 21) | ((data[7] & 0x7F) << 14) | ((data[8] & 0x7F) << 7) | (data[9] & 0x7F)
        i = 10 + size
    else:
        i = 0
    out = []
    sr = 44100
    n = len(data)
    while i + 4 <= n:
        if data[i] != 0xFF or (data[i + 1] & 0xE0) != 0xE0:
            i += 1
            continue
        b1 = data[i + 1]
        b2 = data[i + 2]
        if ((b1 >> 3) & 3) != 3 or ((b1 >> 1) & 3) != 1:
            i += 1
            continue
        bitrate = BITRATE_V1[(b2 >> 4) & 0xF] * 1000
        sr = SAMPLERATE[(b2 >> 2) & 3]
        pad = (b2 >> 1) & 1
        if not bitrate or not sr:
            i += 1
            continue
        flen = int(144 * bitrate / sr) + pad
        if i + flen > n:
            break
        out.append(hashlib.md5(data[i:i + flen]).digest())
        i += flen
    return out, sr


def duration_of(frames, sr):
    if not frames or not sr:
        return 0.0
    return round(len(frames) * 1152.0 / sr, 1)


# ---------------------------------------------------------------- 音频索引


def natural_track_key(path):
    name = os.path.basename(path)
    m = re.search(r"_(1[AB])_Trk_?(\d+)\.mp3$", name, re.I)
    if not m:
        return (9, 0, name)
    return (0 if m.group(1).upper() == "1A" else 1, int(m.group(2)), name)


def build_track_index():
    paths = []
    for d in MP3_DIRS:
        if not os.path.isdir(d):
            sys.exit("找不到音频目录：%s" % d)
        for name in os.listdir(d):
            if name.lower().endswith(".mp3"):
                paths.append(os.path.join(d, name))
    paths.sort(key=natural_track_key)

    tracks = []
    index = {}
    for ti, path in enumerate(paths):
        data = open(path, "rb").read()
        frames, sr = parse_frames(data)
        if not frames:
            sys.exit("无法解析 MP3：%s" % path)
        tracks.append({
            "path": path,
            "name": os.path.basename(path),
            "half": "1A" if "_1A_" in os.path.basename(path).upper() else "1B",
            "frames": frames,
            "sr": sr,
            "bytes": len(data),
            "dur": duration_of(frames, sr),
        })
        for fi, digest in enumerate(frames):
            index.setdefault(digest, []).append((ti, fi))
    return tracks, index


def locate(emb_frames, tracks, index, run=60):
    n = len(emb_frames)
    if n < run:
        return None
    for frac in (0.5, 0.33, 0.66, 0.2, 0.8):
        base = int(n * frac)
        for start in range(max(0, base - 5), min(n - run, base + 6)):
            needle = emb_frames[start:start + run]
            if len(needle) < run:
                continue
            for ti, fi in index.get(needle[0], []):
                tf = tracks[ti]["frames"]
                if fi + run > len(tf):
                    continue
                if tf[fi:fi + run] == needle:
                    return ti, fi - start
    return None


# ---------------------------------------------------------------- 工作表解析


def parse_lesson_rows(cells, cn_col="C", ko_col="D"):
    """把一课工作表拆成板块与内容行。cn_col/ko_col 由表头识别。"""
    max_row = max((row_of(r) for r in cells), default=0)
    sections = []
    cur = None
    group = ""
    for r in range(1, max_row + 1):
        a = (cells.get("A%d" % r) or "").strip()
        b = (cells.get("%s%d" % (cn_col, r)) or "").strip()
        c = (cells.get("%s%d" % (ko_col, r)) or "").strip()
        if not a and not b and not c:
            continue
        m = SECTION_RE.match(a)
        if m:
            raw = m.group(1)
            num = m.group(2) or ""
            cur = {
                "raw": a,
                "kind": TYPE_MAP[raw],
                "base": raw,
                "num": num,
                "start": r,
                "end": max_row,
                "rows": [],
                "groups": {},
                "tracks": [],
            }
            sections.append(cur)
            group = ""
            if not (b or c):
                continue
        if cur is None:
            continue
        if a and GROUP_RE.match(a):
            group = a
            cur["groups"][r] = group
        if b or c:
            if b and c and b == c and SUBTITLE_RE.match(b):
                kind = "marker"
            else:
                kind = "text"
            cur["rows"].append({
                "cn": b,
                "ko": c,
                "group": group,
                "kind": kind,
            })
    for i, sec in enumerate(sections[:-1]):
        sec["end"] = sections[i + 1]["start"] - 1
    for sec in sections:
        sec["ranges"] = [(sec["start"], sec["end"])]
    return merge_duplicate_sections(sections)


def merge_duplicate_sections(sections):
    """同一课重复出现的同名语法板块合并成一个板块，保留各自的行范围。"""
    out = []
    by_key = {}
    for sec in sections:
        sec.setdefault("ranges", [(sec["start"], sec["end"])])
        key = (sec["kind"], sec["raw"])
        if sec["kind"] == "grammar" and key in by_key:
            first = by_key[key]
            first["rows"].extend(sec["rows"])
            first["groups"].update(sec["groups"])
            first["ranges"].extend(sec["ranges"])
            first["end"] = max(first["end"], sec["end"])
            continue
        out.append(sec)
        if sec["kind"] == "grammar":
            by_key[key] = sec
    return out


def section_at(sections, row):
    for sec in sections:
        for a, b in sec.get("ranges", [(sec["start"], sec["end"])]):
            if a <= row <= b:
                return sec
    return None


def group_at(sec, row):
    best = ""
    for r in sorted(sec.get("groups", {})):
        if r <= row:
            best = sec["groups"][r]
    return best


def human_title(sec, seen):
    base = sec["base"]
    num = sec["num"]
    title = base + (" " + num if num else "")
    seen[title] = seen.get(title, 0) + 1
    if seen[title] > 1:
        title += "（%d）" % seen[title]
    return title


def parse_grammar(cells):
    points = []
    cur = None
    for r in range(1, max((row_of(x) for x in cells), default=0) + 1):
        a = (cells.get("A%d" % r) or "").strip()
        no = (cells.get("B%d" % r) or "").strip()
        point = (cells.get("C%d" % r) or "").strip()
        typ = (cells.get("D%d" % r) or "").strip()
        content = (cells.get("E%d" % r) or "").strip()
        used = (cells.get("F%d" % r) or "").strip()
        form = (cells.get("G%d" % r) or "").strip()
        note = (cells.get("H%d" % r) or "").strip()
        if a and re.match(r"^\d+-\d+", no):
            lesson = 0
            try:
                lesson = int(no.split("-")[0]) if no else 0
            except ValueError:
                pass
            cur = {
                "no": no,
                "lesson": lesson,
                "point": point,
                "patterns": [],
            }
            points.append(cur)
        if cur is None:
            continue
        if typ or content or used or form or note:
            cur["patterns"].append({
                "type": typ,
                "content": content,
                "usedFor": used,
                "form": form,
                "note": note,
            })
    return points


def clean_num(v):
    try:
        return int(float(v))
    except (TypeError, ValueError):
        return 0


def detect_text_cols(cells):
    """按表头识别中文/韩文列；有音频版是 C/D，纯文本版是 B/C。"""
    cn, ko = "", ""
    for col in "ABCDEF":
        v = (cells.get(col + "2") or "").strip()
        if v == "中文":
            cn = col
        elif v == "韩文":
            ko = col
    return (cn or "C"), (ko or "D")


# ---------------------------------------------------------------- 主流程


def main():
    if not os.path.exists(XLSX_PATH):
        sys.exit("找不到 Excel：%s" % XLSX_PATH)

    z = zipfile.ZipFile(XLSX_PATH)
    ss = shared_strings(z)
    sheets = workbook_sheets(z)

    # ---------- 单词表
    word_cells, _ = sheet_cells(z, dict(sheets)["单词表"], ss)
    old_notes = {}
    if os.path.exists(OUT_CSV):
        import csv
        with open(OUT_CSV, encoding="utf-8-sig") as f:
            for row in csv.DictReader(f):
                if row.get("单词"):
                    old_notes[row["单词"].strip()] = (row.get("备注") or "").strip()
    words = []
    for r in range(2, max((row_of(x) for x in word_cells), default=0) + 1):
        lesson = clean_num(word_cells.get("B%d" % r, ""))
        word = (word_cells.get("C%d" % r, "") or "").strip()
        if not lesson or not word:
            continue
        words.append({
            "lesson": lesson,
            "word": word,
            "explain": (word_cells.get("D%d" % r, "") or "").strip(),
            "pos": (word_cells.get("E%d" % r, "") or "").strip(),
            "note": old_notes.get(word, ""),
        })
    if not words:
        sys.exit("单词表为空")
    with open(OUT_CSV, "w", encoding="utf-8-sig", newline="") as f:
        import csv
        w = csv.writer(f)
        w.writerow(["课时", "单词", "解释", "词性", "备注"])
        for x in words:
            w.writerow([x["lesson"], x["word"], x["explain"], x["pos"], x["note"]])

    # ---------- 语法表
    # 语法表以「总结」版为准；正文/音频仍使用带内嵌音频的版本。
    gz = zipfile.ZipFile(GRAMMAR_XLSX_PATH)
    gss = shared_strings(gz)
    gsheets = dict(workbook_sheets(gz))
    grammar_cells, _ = sheet_cells(gz, gsheets["语法表"], gss)
    grammar = parse_grammar(grammar_cells)
    gz.close()

    # ---------- 音轨索引
    tracks, index = build_track_index()

    # ---------- 每课
    lesson_sheets = []
    for name, path in sheets:
        m = re.match(r"^第(\d+)课\s*(.*)$", name)
        if m:
            lesson_sheets.append((int(m.group(1)), m.group(2), path))
    lesson_sheets.sort()

    lessons = []
    matched = {}       # lesson -> set(track index)
    track_meta = {}    # track index -> {lesson, section, label, kind, row}
    problems = []

    for n, title, path in lesson_sheets:
        cells, root = sheet_cells(z, path, ss)
        cn_col, ko_col = detect_text_cols(cells)
        sections = parse_lesson_rows(cells, cn_col, ko_col)
        if not sections:
            problems.append("第%d课没有解析到板块" % n)

        # 锚点 -> 内嵌音频 -> 教材音轨
        rels = sheet_rels(z, path)
        base_dir = posixpath.dirname(path)
        drawing = ""
        for rid, target in rels.items():
            low = (target or "").lower()
            if "drawings/drawing" in low and "vmldrawing" not in low:
                drawing = resolve_target(base_dir, target)
                break
        anchors = []
        if drawing and drawing in z.namelist():
            droot = ET.fromstring(z.read(drawing))
            for anchor in droot.iter():
                tag = anchor.tag.split("}")[-1]
                if tag not in ("twoCellAnchor", "oneCellAnchor"):
                    continue
                frm = anchor.find(D_NS + "from")
                if frm is None:
                    continue
                r = int(frm.find(D_NS + "row").text) + 1
                cnv = anchor.find(".//" + D_NS + "cNvPr")
                if cnv is None:
                    continue
                anchors.append((r, cnv.get("id")))

        anchors.sort(key=lambda x: (x[0], int(x[1]) if str(x[1]).isdigit() else 0))

        shape2rid = {}
        for oe in root.iter(NS + "oleObject"):
            shape2rid[oe.get("shapeId")] = oe.get(R_NS + "id")

        seen = {}
        for r, shape in anchors:
            rid = shape2rid.get(shape)
            target = rels.get(rid, "")
            if "embeddings/" not in target:
                continue
            emb_path = resolve_target(base_dir, target)
            if emb_path not in z.namelist():
                continue
            if emb_path in seen:
                continue
            data = z.read(emb_path)
            frames, _ = parse_frames(mp3_payload(data))
            loc = locate(frames, tracks, index)
            if not loc:
                problems.append("第%d课 %s 无法匹配到教材音轨" % (n, os.path.basename(emb_path)))
                continue
            seen[emb_path] = True
            ti = loc[0]
            if ti in matched.get(n, set()):
                continue
            matched.setdefault(n, set()).add(ti)
            # 找到该行所在板块；合并板块用 ranges 判断，不按首尾连续区间
            sec = section_at(sections, r)
            sec_i = sections.index(sec) if sec else -1
            group = group_at(sec, r) if sec else ""
            label = group if group and GROUP_RE.match(group) else (sec["raw"] if sec else "补充音频")
            track_meta[ti] = {
                "lesson": n,
                "section": sec,
                "si": sec_i,
                "label": label,
                "group": group,
                "at_range_end": bool(sec and r in {b for _, b in sec.get("ranges", [])}),
                "kind": sec["kind"] if sec else "extra",
                "row": r,
            }

        # 分组末尾、且明显长于该板块分句音轨的，视为整段音轨；显示在板块最前。
        by_sec = {}
        for ti, meta in track_meta.items():
            if meta["lesson"] != n or not meta["section"]:
                continue
            by_sec.setdefault(id(meta["section"]), []).append(ti)
        for tis in by_sec.values():
            sec = track_meta[tis[0]]["section"]
            if sec["kind"] != "grammar":
                continue
            group_durs = [tracks[ti]["dur"] for ti in tis if track_meta[ti].get("group")]
            if not group_durs:
                continue
            for ti in tis:
                meta = track_meta[ti]
                if not meta.get("group"):
                    continue
                others = [tracks[other]["dur"] for other in tis
                          if other != ti and track_meta[other].get("group")]
                if others and tracks[ti]["dur"] >= 1.3 * max(others):
                    meta["section_audio"] = True
                    meta["label"] = sec["raw"]

    # 用户确认：L05_03 / Trk_52 是第 5 课口语 1，不是语法 1 整段。
    l5_path = next(path for n, title, path in lesson_sheets if n == 5)
    l5_cells, _ = sheet_cells(z, l5_path, ss)
    l5_cn, l5_ko = detect_text_cols(l5_cells)
    l5_sections = parse_lesson_rows(l5_cells, l5_cn, l5_ko)
    l5_speaking1 = next(i for i, sec in enumerate(l5_sections)
                        if sec["kind"] == "speaking" and sec["num"] == "1")
    for ti, meta in track_meta.items():
        if meta["lesson"] == 5 and tracks[ti]["name"] == "Seoul Univ_1A_Trk_52.mp3":
            meta["section"] = l5_sections[l5_speaking1]
            meta["si"] = l5_speaking1
            meta["label"] = "5-口语1"
            meta["kind"] = "speaking"
            meta["group"] = ""
            meta["section_audio"] = False
    # 移走 Trk_52 后，5-语法和表达方式1 只剩两个语法点，没有整段音轨。
    for ti, meta in track_meta.items():
        if meta["lesson"] == 5 and meta["si"] == 0:
            meta["section_audio"] = False
            if meta.get("group"):
                meta["label"] = meta["group"]

    # ---------- 未标注音轨归课
    all_matched = set()
    for s in matched.values():
        all_matched |= s
    lesson_nums = [x[0] for x in lesson_sheets]
    first_last = {}
    for n in lesson_nums:
        if matched.get(n):
            first_last[n] = (min(matched[n]), max(matched[n]))

    for ti, t in enumerate(tracks):
        if ti in all_matched:
            continue
        lesson = 0
        # 找它前面最近的已标注课
        prev = None
        for n in lesson_nums:
            if n in first_last and first_last[n][1] < ti:
                prev = n
        if prev is not None:
            next_first = None
            for n in lesson_nums:
                if n > prev and n in first_last:
                    next_first = first_last[n][0]
                    break
            if next_first is None or ti < next_first:
                lesson = prev
            else:
                lesson = 0
        # 跨册的预备音轨不归前一课
        if prev is not None:
            halves = {tracks[i]["half"] for i in matched.get(prev, set())}
            if halves and t["half"] not in halves:
                lesson = 0
        track_meta[ti] = {
            "lesson": lesson,
            "section": None,
            "si": -1,
            "label": "预备/附录" if lesson == 0 else "补充音频",
            "kind": "extra",
            "row": 10 ** 6,
        }

    # ---------- 生成音轨清单与复制
    if os.path.isdir(OUT_AUDIO):
        shutil.rmtree(OUT_AUDIO)
    os.makedirs(OUT_AUDIO, exist_ok=True)

    by_lesson = {}
    for ti, meta in track_meta.items():
        by_lesson.setdefault(meta["lesson"], []).append(ti)

    out_tracks = []
    for lesson in sorted(by_lesson):
        items = by_lesson[lesson]
        row_items = sorted(items, key=lambda ti: (track_meta[ti]["row"], natural_track_key(tracks[ti]["path"])))
        file_seq = {ti: i + 1 for i, ti in enumerate(row_items)}
        display_items = sorted(items, key=lambda ti: (
            track_meta[ti]["si"] if track_meta[ti]["si"] >= 0 else 9999,
            0 if track_meta[ti].get("section_audio") else 1,
            track_meta[ti]["row"],
            natural_track_key(tracks[ti]["path"]),
        ))
        for seq, ti in enumerate(display_items, 1):
            t = tracks[ti]
            meta = track_meta[ti]
            fname = "L%02d_%02d.mp3" % (lesson, file_seq[ti])
            dst = os.path.join(OUT_AUDIO, fname)
            shutil.copyfile(t["path"], dst)
            out_tracks.append({
                "lesson": lesson,
                "seq": seq,
                "file": "book_audio/" + fname,
                "section": meta["section"]["raw"] if meta["section"] else "",
                "si": meta.get("si", -1),
                "kind": meta["kind"],
                "label": meta["label"],
                "original": t["name"],
                "bytes": t["bytes"],
                "dur": t["dur"],
            })

    # ---------- 组装课本数据
    track_by_lesson = {}
    for t in out_tracks:
        track_by_lesson.setdefault(t["lesson"], []).append(t)

    lessons_out = []
    for n, title, path in lesson_sheets:
        cells, _ = sheet_cells(z, path, ss)
        cn_col, ko_col = detect_text_cols(cells)
        sections = parse_lesson_rows(cells, cn_col, ko_col)
        seen_titles = {}
        out_sections = []
        for i, sec in enumerate(sections):
            if not sec["rows"]:
                continue
            sid = "l%02ds%d" % (n, i + 1)
            sec_tracks = [t for t in track_by_lesson.get(n, [])
                          if t.get("si") == i]
            out_sections.append({
                "id": sid,
                "type": sec["kind"],
                "title": human_title(sec, seen_titles),
                "rows": sec["rows"],
                "trackSeq": [t["seq"] for t in sec_tracks],
            })
        extras = [t for t in track_by_lesson.get(n, []) if t["kind"] == "extra"]
        for k, t in enumerate(extras, 1):
            extra_title = "发音 %d" % k if n else "预备/附录"
            t["label"] = extra_title
            out_sections.append({
                "id": "l%02dx%d" % (n, t["seq"]),
                "type": "extra",
                "title": extra_title,
                "rows": [],
                "trackSeq": [t["seq"]],
            })
        lessons_out.append({
            "n": n,
            "title": title,
            "sections": out_sections,
            "wordCount": sum(1 for w in words if w["lesson"] == n),
        })

    prep = [t for t in out_tracks if t["lesson"] == 0]
    if prep:
        lessons_out.insert(0, {
            "n": 0,
            "title": "预备 / 附录",
            "sections": [{
                "id": "l00x",
                "type": "extra",
                "title": "教材配套音频",
                "rows": [],
                "trackSeq": [t["seq"] for t in prep],
            }],
            "wordCount": 0,
        })

    data = {
        "lessons": lessons_out,
        "grammar": grammar,
        "tracks": out_tracks,
    }

    js = (
        "// 首尔大学韩国语 1 · 课本数据\n"
        "// 自动生成 by import_book.py，不要手工修改\n"
        "// 课数 %d · 单词 %d · 语法 %d · 音轨 %d\n"
        "window.BOOK_TEXT = %s;\n"
        % (len(lesson_sheets), len(words), len(grammar), len(out_tracks),
           json.dumps(data, ensure_ascii=False, separators=(",", ":")))
    )
    with open(OUT_DATA, "w", encoding="utf-8") as f:
        f.write(js)

    # ---------- 报告
    print("✓ 生成完成")
    print("  单词：%d 个（16 课）；语法：%d 个知识点" % (len(words), len(grammar)))
    print("  音轨：%d 段，%.1f MB" % (len(out_tracks), sum(t["bytes"] for t in out_tracks) / 1024 / 1024))
    for n, title, path in lesson_sheets:
        items = track_by_lesson.get(n, [])
        secs = [s for s in next(x for x in lessons_out if x["n"] == n)["sections"] if s["type"] != "extra"]
        print("  第%02d课 %s：%d 板块，%d 音轨（%s）"
              % (n, title, len(secs), len(items),
                 ", ".join("%s%d" % ("补" if t["kind"] == "extra" else "", t["seq"]) for t in items)))
    if prep:
        print("  预备/附录：%d 段" % len(prep))
    if problems:
        print("\n⚠ 有问题：")
        for p in problems:
            print("  -", p)
        sys.exit(1)
    print("\n检查通过：所有内嵌音频都匹配到了教材音轨。")


if __name__ == "__main__":
    main()
