#!/usr/bin/env python3
"""Đo độ to của các mp3 trong sounds/ và ghi hệ số giảm âm "g" vào sounds/index.json,
để sound quá to được web tự vặn nhỏ lại cho đều với các sound khác.

Cần ffmpeg. Chỉ đo file chưa có "g" (thêm --all để đo lại hết).
Chạy: python3 scripts/loudness.py
"""
import json
import os
import re
import subprocess
import sys
from concurrent.futures import ThreadPoolExecutor

ROOT = os.path.join(os.path.dirname(__file__), "..", "sounds")
TARGET = -16.0      # LUFS, mức nghe thoải mái cho sound meme
MIN_GAIN = 0.2


def loudness(path):
    try:
        r = subprocess.run(["ffmpeg", "-hide_banner", "-nostats", "-i", path, "-af", "ebur128=framelog=quiet", "-f", "null", "-"],
                           capture_output=True, text=True, timeout=60)
        m = re.findall(r"I:\s+(-?[\d.]+) LUFS", r.stderr)
        return float(m[-1]) if m else None
    except Exception:
        return None


def main():
    idx_path = os.path.join(ROOT, "index.json")
    with open(idx_path, encoding="utf-8") as f:
        items = json.load(f)
    todo = [x for x in items if "--all" in sys.argv or "g" not in x]
    def work(x):
        lu = loudness(os.path.join(ROOT, x["file"]))
        if lu is None or lu < -70:
            x["g"] = 1
            return
        g = min(1.0, max(MIN_GAIN, 10 ** ((TARGET - lu) / 20)))
        x["g"] = round(g, 2)
    with ThreadPoolExecutor(max_workers=os.cpu_count() or 4) as ex:
        list(ex.map(work, todo))
    with open(idx_path, "w", encoding="utf-8") as f:
        json.dump(items, f, ensure_ascii=False, indent=1)
    quiet = sum(1 for x in items if x.get("g", 1) < 0.97)
    print("Đã đo %d file; %d sound sẽ được vặn nhỏ lại" % (len(todo), quiet))


if __name__ == "__main__":
    main()
