#!/usr/bin/env python3
"""Tạo data/fonts.json (danh sách font cho mục Font chữ) và data/fonts-ttf.json (link TTF đầy đủ).

- Danh sách font Google + subset (có 'vietnamese' hay không) + độ đậm: Fontsource API.
- Độ phổ biến: metadata của fonts.google.com (lỗi thì xếp theo tên).
- Link TTF đầy đủ (không bị cắt subset, cài vào máy gõ tiếng Việt được): gọi CSS API của Google
  với User-Agent cũ, Google trả về file .ttf nguyên bản cho từng độ đậm.
Chỉ dùng thư viện chuẩn của Python. GitHub Action chạy hằng tuần.
"""
import json
import os
import re
import sys
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor

OUT = os.path.join(os.path.dirname(__file__), "..", "data")
UA_OLD = "Wget/1.21.4"
CATS = {"sans-serif": "s", "serif": "r", "display": "d", "handwriting": "h", "monospace": "m"}


def get(url, ua="sgfinder-bot", timeout=40):
    req = urllib.request.Request(url, headers={"User-Agent": ua})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return r.read().decode("utf-8")


def popularity():
    try:
        raw = get("https://fonts.google.com/metadata/fonts")
        raw = raw[raw.index("{"):]
        lst = json.loads(raw).get("familyMetadataList", [])
        return {f["family"]: f.get("popularity", 99999) for f in lst if f.get("family")}
    except Exception as e:  # noqa
        print("Không lấy được độ phổ biến:", e, file=sys.stderr)
        return {}


def ttf_urls(family, weights):
    fam = urllib.parse.quote(family) + ":wght@" + ";".join(str(w) for w in weights)
    try:
        css = get("https://fonts.googleapis.com/css2?family=" + fam, ua=UA_OLD, timeout=30)
    except Exception:
        try:  # một số font không nhận danh sách độ đậm
            css = get("https://fonts.googleapis.com/css2?family=" + urllib.parse.quote(family), ua=UA_OLD, timeout=30)
        except Exception:
            return {}
    out = {}
    for block in re.findall(r"@font-face\s*{([^}]*)}", css):
        if "italic" in block:
            continue
        w = re.search(r"font-weight:\s*(\d+)", block)
        u = re.search(r"url\((https://fonts\.gstatic\.com/[^)]+\.ttf)\)", block)
        if w and u:
            out[w.group(1)] = u.group(1).replace("https://fonts.gstatic.com/", "")
    return out


def main():
    src = json.loads(get("https://api.fontsource.org/v1/fonts"))
    pop = popularity()
    fonts = [f for f in src if f.get("type") == "google" and f.get("category") in CATS and "normal" in (f.get("styles") or ["normal"])]
    fonts.sort(key=lambda f: (pop.get(f["family"], 99999), f["family"].lower()))
    with ThreadPoolExecutor(16) as ex:
        ttfs = list(ex.map(lambda f: ttf_urls(f["family"], sorted(f.get("weights") or [400])), fonts))
    rows, ttf_map = [], {}
    for f, t in zip(fonts, ttfs):
        if not t:
            continue
        ws = sorted(int(w) for w in t)
        rows.append([f["id"], f["family"], CATS[f["category"]], 1 if "vietnamese" in f.get("subsets", []) else 0, ws])
        ttf_map[f["id"]] = t
    if len(rows) < 500:
        try:
            print(get("https://fonts.googleapis.com/css2?family=Anton", ua=UA_OLD)[:600], file=sys.stderr)
        except Exception as e:  # noqa
            print("css2 lỗi:", e, file=sys.stderr)
        sys.exit("Quá ít font (%d), có gì đó sai, không ghi file" % len(rows))
    with open(os.path.join(OUT, "fonts.json"), "w", encoding="utf-8") as fh:
        json.dump({"fonts": rows}, fh, ensure_ascii=False, separators=(",", ":"))
    with open(os.path.join(OUT, "fonts-ttf.json"), "w", encoding="utf-8") as fh:
        json.dump(ttf_map, fh, ensure_ascii=False, separators=(",", ":"))
    print("Font: %d (tiếng Việt: %d), có độ phổ biến: %s" % (len(rows), sum(r[3] for r in rows), bool(pop)))


if __name__ == "__main__":
    main()
