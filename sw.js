// Service worker của SGFinder: mở được khi mất mạng, sound đã nghe được lưu lại để bấm tiếp.
const VER = 'sg-v4';
const SHELL = ['./', './index.html', './app.js', './app.css', './config.js', './favicon.svg', './manifest.webmanifest?v=2'];
const CDN = /^(https:\/\/(unpkg\.com|cdn\.tailwindcss\.com|fonts\.googleapis\.com|fonts\.gstatic\.com))/;

self.addEventListener('install', (e) => { e.waitUntil(caches.open(VER).then(c => c.addAll(SHELL)).then(() => self.skipWaiting())); });
self.addEventListener('activate', (e) => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== VER && k !== 'sg-sounds').map(k => caches.delete(k)))).then(() => self.clients.claim())); });

self.addEventListener('fetch', (e) => {
  const req = e.request; if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.hostname === 'fonts.gstatic.com' && /\.ttf$/i.test(url.pathname)) return; // font tải về ở mục Font chữ: không lưu vào bộ nhớ đệm
  // Âm thanh trong kho: lưu khi nghe lần đầu, lần sau mở ngay kể cả khi mất mạng
  if (url.origin === location.origin && /\/(sounds|gifs)\/[^/]+\.(mp3|wav|ogg|m4a|gif|mp4|webm)$/i.test(url.pathname)) {
    e.respondWith(caches.open('sg-sounds').then(async c => {
      const key = url.href;
      let hit = await c.match(key);
      if (!hit) {
        try { const full = await fetch(key); if (full.ok && full.status === 200) { await c.put(key, full.clone()); hit = full; } else return full; }
        catch (err) { return fetch(req); }
      }
      const range = req.headers.get('range');
      if (!range) return hit;
      // trình phát âm thanh hỏi từng đoạn: cắt đúng đoạn từ bản đã lưu
      const buf = await hit.clone().arrayBuffer(), m = /bytes=(\d*)-(\d*)/.exec(range) || [];
      const start = +m[1] || 0, end = m[2] ? Math.min(+m[2], buf.byteLength - 1) : buf.byteLength - 1;
      return new Response(buf.slice(start, end + 1), { status: 206, headers: {
        'Content-Type': hit.headers.get('Content-Type') || 'audio/mpeg', 'Content-Range': `bytes ${start}-${end}/${buf.byteLength}`,
        'Content-Length': String(end - start + 1), 'Accept-Ranges': 'bytes' } });
    }));
    return;
  }
  // Trang, dữ liệu, thư viện: lấy bản mới nếu có mạng, mất mạng thì dùng bản đã lưu
  if (url.origin === location.origin || CDN.test(req.url)) {
    e.respondWith(fetch(req).then(res => {
      if (res.ok || res.type === 'opaque') { const cp = res.clone(); caches.open(VER).then(c => c.put(req, cp)); }
      return res;
    }).catch(() => caches.match(req, { ignoreSearch: true }).then(r => r || caches.match('./index.html'))));
  }
});
