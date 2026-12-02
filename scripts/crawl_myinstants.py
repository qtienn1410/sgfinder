#!/usr/bin/env python3
"""Gom danh sách sound từ MyInstants thành data/myinstants.json.

Chỉ lưu tên, đường dẫn mp3, màu nút và thể loại; file mp3 vẫn nằm trên MyInstants.
Chạy: python3 scripts/crawl_myinstants.py  (GitHub Action chạy mỗi tuần)
Chỉ dùng thư viện chuẩn của Python.
"""
import html
import json
import os
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request

BASE = "https://www.myinstants.com"
OUT = os.path.join(os.path.dirname(__file__), "..", "data", "myinstants.json")
UA = "Mozilla/5.0 (SGFinder catalog bot; +https://github.com/qtienn1410/sgfinder)"
DELAY = float(os.environ.get("CRAWL_DELAY", "0.8"))
VN_PAGES = int(os.environ.get("VN_PAGES", "200"))
CAT_PAGES = int(os.environ.get("CAT_PAGES", "15"))

# thể loại MyInstants -> thể loại trên SGFinder
CATEGORIES = {
    "memes": "Meme", "viral": "Meme", "tiktok trends": "Meme", "reactions": "Meme",
    "games": "Gaming", "anime & manga": "Anime", "pranks": "Hài hước",
    "sound effects": "Hiệu ứng", "movies": "Phim", "television": "Phim",
    "music": "Âm nhạc", "sports": "Thể thao",
}

BLOCK = re.compile(
    r'<div class="instant">\s*<div class="circle small-button-background" style="background-color:\s*([^;"]+);?"></div>'
    r'.*?onclick="play\(\'([^\']+)\',\s*\'[^\']*\',\s*\'([^\']+)\'\)"'
    r'.*?class="instant-link[^"]*">([^<]*)</a>',
    re.S,
)


def fetch(path):
    req = urllib.request.Request(BASE + path, headers={"User-Agent": UA, "Accept-Language": "vi,en;q=0.8"})
    for attempt in range(3):
        try:
            with urllib.request.urlopen(req, timeout=25) as r:
                if r.geturl().rstrip("/") != (BASE + path).split("?")[0].rstrip("/") and "page=" not in path:
                    pass
                return r.read().decode("utf-8", "replace")
        except urllib.error.HTTPError as e:
            if e.code in (404, 410):
                return ""
            time.sleep(2 + attempt * 3)
        except Exception:
            time.sleep(2 + attempt * 3)
    return ""


def parse(page):
    out = []
    for color, mp3, slug, name in BLOCK.findall(page):
        if not mp3.startswith("/media/sounds/"):
            continue
        out.append({
            "id": slug,
            "n": html.unescape(name).strip() or slug,
            "f": mp3[len("/media/sounds/"):],
            "c": color.strip().upper(),
        })
    return out


def main():
    items, order = {}, []

    def add(lst, vn=False, cat=None, rank=None):
        new = 0
        for it in lst:
            cur = items.get(it["id"])
            if not cur:
                cur = dict(it)
                items[it["id"]] = cur
                order.append(it["id"])
                new += 1
            if vn:
                cur["vn"] = 1
            if cat and "cat" not in cur:
                cur["cat"] = cat
            if rank is not None and "hot" not in cur:
                cur["hot"] = rank
        return new

    def walk(path, label, max_pages, **kw):
        total = 0
        for p in range(1, max_pages + 1):
            url = path + ("" if p == 1 else ("&" if "?" in path else "?") + "page=%d" % p)
            got = parse(fetch(url))
            time.sleep(DELAY)
            if not got:
                break
            total += add(got, **kw)
        print("%-34s +%d" % (label, total), file=sys.stderr)

    # Thịnh hành ở Việt Nam (giữ thứ tự để hiện đầu trang)
    trend = parse(fetch("/en/index/vn/"))
    add(trend, vn=True)
    for i, it in enumerate(trend):
        items[it["id"]]["tvn"] = i + 1
    # Thịnh hành quốc tế
    glob = parse(fetch("/en/index/us/"))
    add(glob)
    for i, it in enumerate(glob):
        items[it["id"]]["tg"] = i + 1

    walk("/en/best_of_all_time/vn/", "Hay nhất Việt Nam", VN_PAGES, vn=True)
    for slug, cat in CATEGORIES.items():
        walk("/en/categories/%s/" % urllib.parse.quote(slug), "Thể loại " + slug, CAT_PAGES, cat=cat)

    data = [items[k] for k in order]
    if len(data) < 50:
        sys.exit("Ít bất thường (%d), có thể MyInstants đổi giao diện; giữ nguyên file cũ" % len(data))
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    with open(OUT, "w", encoding="utf-8") as fh:
        json.dump({"updated": time.strftime("%Y-%m-%d"), "base": BASE + "/media/sounds/", "page": BASE + "/en/instant/", "items": data},
                  fh, ensure_ascii=False, separators=(",", ":"))
    print("Tổng: %d sound (%d Việt Nam)" % (len(data), sum(1 for d in data if d.get("vn"))), file=sys.stderr)


if __name__ == "__main__":
    main()
