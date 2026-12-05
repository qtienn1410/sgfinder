#!/usr/bin/env python3
"""Quét thư mục gifs/ (hoặc memes/) và ghi index.json để trang web hiện "Kho GIF nhà làm" / "Meme Việt".

Chạy: python3 scripts/build_gif_index.py [gifs|memes]   (mặc định gifs)

Bỏ file .gif / .mp4 / .webm / .webp / .png vào gifs/ là đủ, GitHub Action tự chạy script này.
Tên hiển thị lấy từ tên file (gach-ngang-thanh-dau-cach). Muốn đặt tên có dấu hoặc thêm tag,
ghi vào gifs/meta.json, ví dụ:
  { "dang-ky-kenh.gif": { "name": "Đăng ký kênh", "tags": ["subscribe", "nút"] } }
Chỉ dùng thư viện chuẩn của Python.
"""
import json
import os
import struct
import sys

DIR = sys.argv[1] if len(sys.argv) > 1 else "gifs"
ROOT = os.path.join(os.path.dirname(__file__), "..", DIR)
EXTS = (".gif", ".mp4", ".webm", ".webp", ".png", ".jpg", ".jpeg")


def gif_size(path):
    try:
        with open(path, "rb") as f:
            head = f.read(10)
        if head[:3] == b"GIF":
            return struct.unpack("<HH", head[6:10])
    except OSError:
        pass
    return None


def png_size(path):
    try:
        with open(path, "rb") as f:
            head = f.read(24)
        if head[:8] == b"\x89PNG\r\n\x1a\n":
            return struct.unpack(">II", head[16:24])
    except OSError:
        pass
    return None


def jpg_size(path):
    try:
        with open(path, "rb") as f:
            if f.read(2) != b"\xff\xd8":
                return None
            while True:
                b = f.read(1)
                while b and b != b"\xff":
                    b = f.read(1)
                while b == b"\xff":
                    b = f.read(1)
                if not b:
                    return None
                if b[0] in (0xC0, 0xC1, 0xC2, 0xC3, 0xC5, 0xC6, 0xC7, 0xC9, 0xCA, 0xCB, 0xCD, 0xCE, 0xCF):
                    f.read(3)
                    h, w = struct.unpack(">HH", f.read(4))
                    return (w, h)
                ln = struct.unpack(">H", f.read(2))[0]
                f.seek(ln - 2, 1)
    except (OSError, struct.error):
        return None


def pretty(fn):
    base = os.path.splitext(fn)[0].replace("-", " ").replace("_", " ").strip()
    return base[:1].upper() + base[1:] if base else fn


def main():
    os.makedirs(ROOT, exist_ok=True)
    meta_path = os.path.join(ROOT, "meta.json")
    meta = {}
    if os.path.exists(meta_path):
        with open(meta_path, encoding="utf-8") as f:
            meta = json.load(f)
    items = []
    for fn in sorted(os.listdir(ROOT)):
        if not fn.lower().endswith(EXTS) or fn.startswith("."):
            continue
        p = os.path.join(ROOT, fn)
        m = meta.get(fn, {})
        it = {"file": fn, "name": m.get("name") or pretty(fn), "tags": m.get("tags", [])}
        size = gif_size(p) or png_size(p) or jpg_size(p)
        if m.get("w") and m.get("h"):
            size = (m["w"], m["h"])
        if size:
            it["w"], it["h"] = size
        if m.get("greenscreen"):
            it["green"] = True
        items.append(it)
    with open(os.path.join(ROOT, "index.json"), "w", encoding="utf-8") as f:
        json.dump(items, f, ensure_ascii=False, indent=1)
    print("Kho %s: %d file" % (DIR, len(items)))


if __name__ == "__main__":
    main()
