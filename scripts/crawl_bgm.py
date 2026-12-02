#!/usr/bin/env python3
"""Gom nhạc nền do người thật sáng tác, giấy phép CC BY (được dùng cho video kiếm tiền,
chỉ cần ghi nguồn) từ ccMixter thành data/bgm.json.

Chạy: python3 scripts/crawl_bgm.py  (GitHub Action chạy mỗi tuần). Chỉ dùng thư viện chuẩn.
"""
import json
import os
import sys
import time
import urllib.parse
import urllib.request

OUT = os.path.join(os.path.dirname(__file__), "..", "data", "bgm.json")
API = "https://ccmixter.org/api/query"
UA = "Mozilla/5.0 (SGFinder catalog bot; +https://github.com/qtienn1410/sgfinder)"
PER = int(os.environ.get("BGM_PER_TAG", "120"))

# (tag trên ccMixter, thể loại trên SGFinder)
QUERIES = [
    ("chill", "Lo-fi"), ("downtempo", "Lo-fi"), ("lofi", "Lo-fi"), ("hip_hop", "Hip-hop"),
    ("cinematic", "Cinematic"), ("ambient", "Cinematic"), ("piano", "Cinematic"), ("orchestral", "Cinematic"),
    ("electronic", "Gaming"), ("chiptune", "Gaming"), ("dubstep", "Gaming"), ("drum_and_bass", "Gaming"),
    ("funk", "Vui nhộn"), ("happy", "Vui nhộn"), ("ukulele", "Vui nhộn"), ("acoustic", "Vui nhộn"),
    ("jazz", "Jazz"), ("rock", "Rock"),
]
BAD_TAGS = {"ai", "ai_generated", "suno", "udio"}


def secs(ps):
    try:
        parts = [int(p) for p in str(ps).split(":")]
    except ValueError:
        return 0
    s = 0
    for p in parts:
        s = s * 60 + p
    return s


def query(tag):
    qs = urllib.parse.urlencode({"f": "json", "tags": tag, "lic": "by", "sort": "rank", "limit": PER})
    req = urllib.request.Request(API + "?" + qs, headers={"User-Agent": UA})
    for attempt in range(3):
        try:
            with urllib.request.urlopen(req, timeout=30) as r:
                return json.loads(r.read().decode("utf-8", "replace"))
        except Exception:
            time.sleep(2 + attempt * 3)
    return []


def main():
    seen, out = set(), []
    for tag, cat in QUERIES:
        n = 0
        for x in query(tag):
            uid = x.get("upload_id")
            if uid in seen:
                continue
            tags = set(t for t in (x.get("upload_tags") or "").split(",") if t)
            if tags & BAD_TAGS or "instrumental" not in tags:
                continue
            if "Attribution" not in (x.get("license_name") or "") or "NonCommercial" in (x.get("license_name") or ""):
                continue
            mp3 = next((f for f in x.get("files") or [] if (f.get("download_url") or "").lower().endswith(".mp3")), None)
            if not mp3:
                continue
            dur = secs((mp3.get("file_format_info") or {}).get("ps"))
            if dur < 30 or dur > 600:
                continue
            seen.add(uid)
            out.append({
                "id": "cc%s" % uid,
                "n": x.get("upload_name") or "Không tên",
                "a": x.get("user_real_name") or x.get("user_name") or "",
                "u": mp3["download_url"],
                "d": dur,
                "cat": cat,
                "lic": x.get("license_name"),
                "licUrl": x.get("license_url"),
                "page": x.get("file_page_url"),
            })
            n += 1
            if n >= 25:
                break
        print("%-14s +%d" % (tag, n), file=sys.stderr)
        time.sleep(0.5)
    if len(out) < 20:
        sys.exit("Ít bất thường (%d bài), giữ nguyên file cũ" % len(out))
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    with open(OUT, "w", encoding="utf-8") as fh:
        json.dump({"updated": time.strftime("%Y-%m-%d"), "source": "ccMixter", "items": out}, fh, ensure_ascii=False, separators=(",", ":"))
    print("Tổng: %d bài" % len(out), file=sys.stderr)


if __name__ == "__main__":
    main()
