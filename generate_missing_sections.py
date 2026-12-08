#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""为教材中确实没有音轨的 3 个板块生成韩语 TTS 音频，并挂回 book_data。

运行前先跑 import_book.py；本脚本只是补缺，不会替代教材原音。
"""
import json
import os
import re
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
DATA = os.path.join(HERE, "book_data.js")
AUDIO = os.path.join(HERE, "book_audio")
VOICE = os.environ.get("KOREAN_TTS_VOICE", "Eddy")


def load_data():
    raw = open(DATA, encoding="utf-8").read()
    start = raw.index("window.BOOK_TEXT = ") + len("window.BOOK_TEXT = ")
    end = raw.rindex(";")
    return json.loads(raw[start:end]), raw[:start], raw[end:]


def main():
    data, prefix, suffix = load_data()
    made = []
    for lesson in data["lessons"]:
        n = lesson["n"]
        for si, sec in enumerate(lesson["sections"]):
            if sec["type"] not in ("speaking", "listening"):
                continue
            if sec.get("trackSeq") or not sec.get("rows"):
                continue
            text = "\n".join(r.get("ko", "") for r in sec["rows"] if r.get("ko"))
            if not text.strip():
                continue
            seqs = [t["seq"] for t in data["tracks"] if t["lesson"] == n]
            seq = (max(seqs) + 1) if seqs else 1
            name = "L%02d_TTS%d.m4a" % (n, seq)
            out = os.path.join(AUDIO, name)
            aiff = "/tmp/hangeul_tts_%02d_%d.aiff" % (n, seq)
            subprocess.run(["say", "-v", VOICE, "-o", aiff, text], check=True)
            subprocess.run(["afconvert", "-f", "m4af", "-d", "aac", aiff, out], check=True)
            os.remove(aiff)
            size = os.path.getsize(out)
            data["tracks"].append({
                "lesson": n,
                "seq": seq,
                "file": "book_audio/" + name,
                "section": sec["title"],
                "si": si,
                "kind": sec["type"],
                "label": sec["title"],
                "original": "TTS",
                "bytes": size,
                "dur": 0,
            })
            sec["trackSeq"] = [seq]
            made.append((n, sec["title"], name, size))

    if not made:
        print("没有缺音频板块")
        return
    header = re.sub(r"音轨 \d+", "音轨 %d" % len(data["tracks"]), prefix)
    raw = header + json.dumps(data, ensure_ascii=False, separators=(",", ":")) + suffix
    open(DATA, "w", encoding="utf-8").write(raw)
    for item in made:
        print("generated", item)


if __name__ == "__main__":
    main()
