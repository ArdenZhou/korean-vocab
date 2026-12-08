#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
把韩国国立国语院《韩国语基础词典》完整 JSON 导出压缩成网页检索索引。

数据源：
  전체 내려받기_한국어기초사전_json_YYYYMMDD/*.json

输出：
  krdict_index.json

索引只保留检索与结果展示需要的字段：
  word, pronunciation, pos, 中文对译, 韩文释义, target_code
完整 969MB JSON 不进入网页仓库。

许可：
  词典文本：CC BY-SA 2.0 KR
  必须署名：韩国国立国语院《韩国语基础词典》
"""

import glob
import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
DEFAULT_JSON_DIR = os.path.expanduser(
    "~/Desktop/学习/韩语/전체 내려받기_한국어기초사전_json_20261119"
)
JSON_DIR = os.environ.get("KRDICT_JSON_DIR", DEFAULT_JSON_DIR)
OUT_PATH = os.path.join(HERE, "krdict_index.json")
SOURCE_DATE = "20261119"
LICENSE = "CC BY-SA 2.0 KR"


def feats(value):
    if isinstance(value, dict):
        return [value]
    if isinstance(value, list):
        return [item for item in value if isinstance(item, dict)]
    return []


def feature(value, name):
    for f in feats(value):
        if f.get("att") == name:
            return str(f.get("val", "")).strip()
    return ""


def extract(entry):
    lemma = entry.get("Lemma") or {}
    word = feature(lemma.get("feat"), "writtenForm") if isinstance(lemma, dict) else ""
    word_form = entry.get("WordForm") or {}
    pronunciation = ""
    for f in feats(word_form.get("feat") if isinstance(word_form, dict) else None):
        if f.get("att") == "pronunciation":
            pronunciation = str(f.get("val", "")).strip()
            break
    pos = feature(entry.get("feat"), "partOfSpeech") or feature(entry.get("feat"), "pos")

    senses = entry.get("Sense") or []
    if isinstance(senses, dict):
        senses = [senses]
    zh = []
    definitions = []
    for sense in senses:
        if not isinstance(sense, dict):
            continue
        for f in feats(sense.get("feat")):
            if f.get("att") == "definition" and f.get("val"):
                definitions.append(str(f["val"]).strip())
        equivalents = sense.get("Equivalent") or []
        if isinstance(equivalents, dict):
            equivalents = [equivalents]
        for eq in equivalents:
            if not isinstance(eq, dict):
                continue
            data = {f.get("att"): f.get("val", "") for f in feats(eq.get("feat"))}
            if "중국어" in str(data.get("language", "")) and data.get("lemma"):
                zh.append(str(data["lemma"]).strip())

    return {
        "word": word,
        "pron": pronunciation,
        "pos": pos,
        "zh": list(dict.fromkeys([x for x in zh if x])),
        "def": definitions[:2],
        "code": str(entry.get("val", "")).strip(),
    }


def main():
    if not os.path.isdir(JSON_DIR):
        sys.exit("找不到词典 JSON 目录：%s\n可设置 KRDICT_JSON_DIR 指向它。" % JSON_DIR)

    files = sorted(glob.glob(os.path.join(JSON_DIR, "*_20261119.json")))
    if not files:
        sys.exit("目录里没有 *_20261119.json：%s" % JSON_DIR)

    entries = []
    with_zh = 0
    for path in files:
        with open(path, encoding="utf-8") as f:
            data = json.load(f)
        lexicon = data["LexicalResource"]["Lexicon"]
        batch = lexicon.get("LexicalEntry") or []
        for entry in batch:
            item = extract(entry)
            if not item["word"]:
                continue
            entries.append(item)
            if item["zh"]:
                with_zh += 1
        print("%s: %d (+%d total, %d with zh)" % (
            os.path.basename(path), len(batch), len(entries), with_zh))

    payload = {
        "version": SOURCE_DATE,
        "source": "韩国国立国语院《韩国语基础词典》",
        "license": LICENSE,
        "entries": entries,
    }
    with open(OUT_PATH, "w", encoding="utf-8") as f:
        json.dump(payload, f, ensure_ascii=False, separators=(",", ":"))

    print("entries=%d with_zh=%d pct=%.1f" % (
        len(entries), with_zh, with_zh / len(entries) * 100 if entries else 0))
    print("output=%s bytes=%d MB=%.2f" % (
        OUT_PATH, os.path.getsize(OUT_PATH), os.path.getsize(OUT_PATH) / 1048576))


if __name__ == "__main__":
    main()
