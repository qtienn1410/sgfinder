#!/usr/bin/env python3
"""Tạo trang riêng s/<id>/index.html cho từng sound và sitemap.xml.

Mỗi trang là một trang thật cho Google đọc được: tên sound, mô tả, nút nghe, nút tải
(sound có trong kho), link mở trong SGFinder và các sound liên quan. Gửi link lên
Messenger/Discord vẫn hiện đúng tên sound.

Chạy: python3 scripts/build_share_pages.py   (Action chạy sau mỗi lần cập nhật danh sách)
"""
import datetime
import html
import json
import os
import shutil

HERE = os.path.dirname(__file__)
ROOT = os.path.join(HERE, "..")
OUT = os.path.join(ROOT, "s")
SITE = os.environ.get("SITE_URL", "https://sgfinder.net/")
RELATED = 12

TPL = """<!DOCTYPE html><html lang="vi"><head><meta charset="utf-8">
<title>{title}</title>
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="description" content="{desc}">
<link rel="canonical" href="{url}">
<meta property="og:type" content="website"><meta property="og:site_name" content="SGFinder">
<meta property="og:title" content="{name}"><meta property="og:description" content="{desc}">
<meta property="og:url" content="{url}"><meta property="og:image" content="{site}og.png">
<meta property="og:image:width" content="1200"><meta property="og:image:height" content="630">
<meta name="twitter:card" content="summary_large_image"><meta name="theme-color" content="#ef3b3b">
<link rel="icon" href="../../favicon.svg"><link rel="stylesheet" href="../../share.css">
<script type="application/ld+json">{ld}</script>
</head><body>
<header class="top"><a class="logo" href="../../"><img src="../../logo-icon.svg" alt="" width="28" height="28">SGFinder</a>
<a class="open" href="../../#/{tab}">{tabname}</a></header>
<main>
<nav class="crumb"><a href="../../">SGFinder</a> › <a href="../../#/{tab}">{tabname}</a></nav>
<h1 translate="no">{name}</h1>
<p class="lead">{lead}</p>
<div class="card">
<button class="play" type="button" aria-label="Nghe {name}" style="--c:{color}" onclick="var a=document.getElementById('a');if(a.paused){{a.currentTime=0;a.play()}}else a.pause()"></button>
<div class="ctl"><audio id="a" src="{audio}" preload="none" controls></audio>
<div class="btns">{dl}<a class="btn main" href="../../#/s/{q}">Mở trong SGFinder</a></div></div>
</div>
<p class="note">{note}</p>
<h2>Sound liên quan</h2>
<ul class="rel">{rel}</ul>
<p class="more"><a href="../../#/{tab}">Xem tất cả {count} sound {kind} trên SGFinder →</a></p>
</main>
<footer>SGFinder – sound meme, hiệu ứng, GIF và nhạc nền cho người làm video. <a href="../../">sgfinder.net</a></footer>
</body></html>
"""


def esc(s):
    return html.escape(str(s), quote=True)


def load():
    """Trả về danh sách sound theo thứ tự hiển thị: (id, tên, có tiếng Việt, mục, màu, link nghe, link tải hoặc None)."""
    try:
        with open(os.path.join(ROOT, "data", "myinstants.json"), encoding="utf-8") as f:
            mi = json.load(f)
    except OSError:
        mi = {"items": []}
    base = mi.get("base", "https://www.myinstants.com/media/sounds/")
    with open(os.path.join(ROOT, "sounds", "index.json"), encoding="utf-8") as f:
        repo = json.load(f)
    by_file = {(r.get("mi") or r["file"]): r for r in repo}
    used, out = set(), []
    for x in mi.get("items", []):
        r = by_file.get(x["f"])
        if r:
            used.add(r["file"])
            audio = "../../sounds/" + r["file"]
            dl = audio
        else:
            audio, dl = base + x["f"], None
        out.append(dict(id=x["id"], name=x["n"], vn=bool(x.get("vn")), cat=x.get("cat") or "",
                        color=x.get("c") or "#ef3b3b", audio=audio, dl=dl))
    for r in repo:
        if r["file"] in used:
            continue
        audio = "../../sounds/" + r["file"]
        out.append(dict(id="k-" + os.path.splitext(r["file"])[0], name=r["name"],
                        vn="tiếng việt" in (r.get("tags") or []), cat=r.get("cat") or "",
                        color="#ef3b3b", audio=audio, dl=audio))
    return [x for x in out if x["id"] and "/" not in x["id"] and not x["id"].startswith(".")], mi.get("updated")


def related(items, i, groups):
    """Các sound cùng nhóm (tiếng Việt / quốc tế) đứng gần trong danh sách."""
    pool, pos = groups[items[i]["vn"]]
    k = pos[i]
    lo = max(0, k - RELATED // 3)
    return [items[j] for j in pool[lo:lo + RELATED + 1] if j != i][:RELATED]


def page(items, i, counts, groups):
    it = items[i]
    name = it["name"]
    vn = it["vn"]
    kind = "tiếng Việt" if vn else "quốc tế"
    title = ("%s – Âm thanh meme tiếng Việt, tải mp3 | SGFinder" if vn else "%s – Sound effect meme, tải mp3 | SGFinder") % name
    cat = (" thuộc mục " + it["cat"]) if it["cat"] else ""
    desc = "Nghe và tải sound “%s”%s miễn phí. Sound meme %s để chèn vào video TikTok, CapCut, Reels, YouTube." % (name, cat, kind)
    lead = "Sound meme %s%s. Bấm nút đỏ để nghe, tải mp3 về chèn vào video TikTok, CapCut hay Premiere." % (kind, cat)
    if it["dl"]:
        dl = '<a class="btn" href="%s" download>Tải mp3</a>' % esc(it["dl"])
        note = "File mp3 đã được cân âm lượng sẵn, kéo thẳng vào phần mềm dựng phim là dùng được."
    else:
        dl = ""
        note = "Muốn tải mp3, cắt đoạn hay lưu vào danh sách yêu thích thì bấm “Mở trong SGFinder”."
    url = SITE + "s/" + it["id"] + "/"
    ld = json.dumps({"@context": "https://schema.org", "@type": "AudioObject", "name": name, "description": desc,
                     "url": url, "contentUrl": it["audio"] if it["audio"].startswith("http") else SITE + it["audio"][6:],
                     "encodingFormat": "audio/mpeg", "inLanguage": "vi" if vn else "en",
                     "isPartOf": {"@type": "WebSite", "name": "SGFinder", "url": SITE}}, ensure_ascii=False).replace("</", "<\\/")
    rel = "".join('<li><a href="../%s/" style="--c:%s"><span></span>%s</a></li>' % (esc(r["id"]), esc(r["color"]), esc(r["name"]))
                  for r in related(items, i, groups))
    tab = "vn" if vn else "world"
    return TPL.format(title=esc(title), desc=esc(desc), url=esc(url), site=SITE, name=esc(name), ld=ld,
                      tab=tab, tabname="Sound Việt Nam" if vn else "Sound thịnh hành", lead=esc(lead),
                      color=esc(it["color"]), audio=esc(it["audio"]), dl=dl, q=esc(it["id"]), note=esc(note),
                      rel=rel, count="{:,}".format(counts[vn]).replace(",", "."), kind=kind)


def sitemap(items, updated):
    day = updated or datetime.date.today().isoformat()
    urls = ['  <url><loc>%s</loc><lastmod>%s</lastmod><changefreq>weekly</changefreq><priority>1.0</priority></url>' % (SITE, day)]
    urls += ['  <url><loc>%ss/%s/</loc><lastmod>%s</lastmod></url>' % (SITE, esc(x["id"]), day) for x in items]
    with open(os.path.join(ROOT, "sitemap.xml"), "w", encoding="utf-8") as f:
        f.write('<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'
                + "\n".join(urls) + "\n</urlset>\n")


def main():
    items, updated = load()
    seen, uniq = set(), []
    for x in items:
        if x["id"] not in seen:
            seen.add(x["id"])
            uniq.append(x)
    items = uniq
    counts = {True: sum(1 for x in items if x["vn"]), False: sum(1 for x in items if not x["vn"])}
    groups = {}
    for v in (True, False):
        pool = [j for j, x in enumerate(items) if x["vn"] == v]
        groups[v] = (pool, {j: k for k, j in enumerate(pool)})
    if os.path.isdir(OUT):
        shutil.rmtree(OUT)
    os.makedirs(OUT)
    for i, it in enumerate(items):
        d = os.path.join(OUT, it["id"])
        os.makedirs(d, exist_ok=True)
        with open(os.path.join(d, "index.html"), "w", encoding="utf-8") as f:
            f.write(page(items, i, counts, groups))
    sitemap(items, updated)
    print("Đã tạo %d trang sound và sitemap.xml" % len(items))


if __name__ == "__main__":
    main()
