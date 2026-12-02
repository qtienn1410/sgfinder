#!/usr/bin/env python3
"""Tạo trang chia sẻ s/<id>/index.html cho từng sound, để gửi link lên Messenger/Discord
hiện đúng tên sound. Mỗi trang chỉ chứa thẻ xem trước rồi chuyển ngay về trang sound trong web.

Chạy: python3 scripts/build_share_pages.py   (Action chạy sau mỗi lần cập nhật danh sách)
"""
import html
import json
import os
import shutil

HERE = os.path.dirname(__file__)
ROOT = os.path.join(HERE, "..")
OUT = os.path.join(ROOT, "s")
SITE = os.environ.get("SITE_URL", "https://qtienn1410.github.io/sgfinder/")

TPL = """<!DOCTYPE html><html lang="vi"><head><meta charset="utf-8">
<title>{t} – SGFinder</title>
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta property="og:type" content="website"><meta property="og:site_name" content="SGFinder">
<meta property="og:title" content="{t}"><meta property="og:description" content="{d}">
<meta property="og:url" content="{u}"><meta property="og:image" content="{site}og.png">
<meta property="og:image:width" content="1200"><meta property="og:image:height" content="630">
<meta name="twitter:card" content="summary_large_image"><meta name="theme-color" content="#ef3b3b">
<link rel="icon" href="../../favicon.svg"><link rel="canonical" href="{u}">
<meta http-equiv="refresh" content="0;url=../../#/s/{q}">
<script>location.replace('../../#/s/{q}')</script>
</head><body><a href="../../#/s/{q}">Mở “{t}” trên SGFinder</a></body></html>
"""


def ids():
    out = {}
    try:
        with open(os.path.join(ROOT, "data", "myinstants.json"), encoding="utf-8") as f:
            mi = json.load(f)
    except OSError:
        mi = {"items": []}
    with open(os.path.join(ROOT, "sounds", "index.json"), encoding="utf-8") as f:
        repo = json.load(f)
    used = set()
    by_file = {(r.get("mi") or r["file"]): r for r in repo}
    for x in mi.get("items", []):
        r = by_file.get(x["f"])
        if r:
            used.add(r["file"])
        desc = ("Sound meme tiếng Việt" if x.get("vn") else "Sound meme") + ". Bấm là nghe, tải mp3 về chèn vào video."
        out[x["id"]] = (x["n"], desc)
    for r in repo:
        if r["file"] in used:
            continue
        sid = "k-" + os.path.splitext(r["file"])[0]
        out[sid] = (r["name"], "Sound trong kho SGFinder. Bấm là nghe, tải mp3 về chèn vào video.")
    return out


def main():
    items = ids()
    if os.path.isdir(OUT):
        shutil.rmtree(OUT)
    os.makedirs(OUT)
    for sid, (name, desc) in items.items():
        if not sid or "/" in sid or sid.startswith("."):
            continue
        d = os.path.join(OUT, sid)
        os.makedirs(d, exist_ok=True)
        with open(os.path.join(d, "index.html"), "w", encoding="utf-8") as f:
            f.write(TPL.format(t=html.escape(name), d=html.escape(desc), u=html.escape(SITE + "s/" + sid + "/"),
                               q=html.escape(sid), site=SITE))
    print("Đã tạo %d trang chia sẻ" % len(items))


if __name__ == "__main__":
    main()
