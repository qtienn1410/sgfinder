// Cloudflare Worker cho SGFinder (không bắt buộc).
// Việc nó làm:
//  1. Giữ key GIPHY và Freesound ở phía máy chủ, mọi người vào trang dùng chung mà không thấy key.
//  2. Cho tải trực tiếp mp3 từ MyInstants, Freesound, GIPHY (vốn bị trình duyệt chặn tải chéo trang).
//
// Cách dựng (miễn phí):
//  - Vào dash.cloudflare.com → Workers & Pages → Create → Worker, dán file này vào, bấm Deploy.
//  - Settings → Variables and Secrets: thêm secret GIPHY_KEY, FREESOUND_KEY,
//    và biến ALLOW_ORIGIN = https://qtienn1410.github.io (địa chỉ trang SGFinder).
//  - Dán link worker (https://...workers.dev) vào ô "Địa chỉ proxy" trong Cài đặt hoặc config.js.

const FILE_HOSTS = [/^www\.myinstants\.com$/, /^cdn\.freesound\.org$/, /^media\d?\.giphy\.com$/, /^i\.giphy\.com$/];

export default {
  async fetch(req, env) {
    const origin = req.headers.get('Origin') || '';
    const allow = (env.ALLOW_ORIGIN || '*').split(',').map(s => s.trim());
    const okOrigin = allow.includes('*') || allow.includes(origin);
    const cors = {
      'Access-Control-Allow-Origin': allow.includes('*') ? '*' : (okOrigin ? origin : allow[0]),
      'Access-Control-Allow-Methods': 'GET, OPTIONS',
      'Vary': 'Origin',
    };
    if (req.method === 'OPTIONS') return new Response(null, { headers: cors });
    if (req.method !== 'GET') return new Response('Chỉ hỗ trợ GET', { status: 405, headers: cors });
    if (!okOrigin && origin) return new Response('Origin không được phép', { status: 403, headers: cors });

    const url = new URL(req.url);
    const path = url.pathname;

    try {
      if (path.startsWith('/giphy/')) {
        if (!env.GIPHY_KEY) return new Response('Chưa cài GIPHY_KEY', { status: 500, headers: cors });
        const sub = path.slice('/giphy/'.length);
        if (!/^(gifs|stickers)\/(search|trending)$/.test(sub)) return new Response('Không hỗ trợ', { status: 404, headers: cors });
        const up = new URL('https://api.giphy.com/v1/' + sub + url.search);
        up.searchParams.set('api_key', env.GIPHY_KEY);
        return pass(await fetch(up, { cf: { cacheTtl: 300 } }), cors, 'public, max-age=300');
      }
      if (path === '/freesound/search/text/' || path === '/freesound/search/text') {
        if (!env.FREESOUND_KEY) return new Response('Chưa cài FREESOUND_KEY', { status: 500, headers: cors });
        const up = new URL('https://freesound.org/apiv2/search/text/' + url.search);
        up.searchParams.set('token', env.FREESOUND_KEY);
        return pass(await fetch(up, { cf: { cacheTtl: 600 } }), cors, 'public, max-age=600');
      }
      if (path === '/file') {
        const target = new URL(url.searchParams.get('u') || '');
        if (target.protocol !== 'https:' || !FILE_HOSTS.some(r => r.test(target.hostname))) {
          return new Response('Nguồn không được phép', { status: 400, headers: cors });
        }
        const r = await fetch(target, { headers: { 'User-Agent': 'SGFinder' }, cf: { cacheTtl: 86400 } });
        return pass(r, cors, 'public, max-age=86400');
      }
      return new Response('SGFinder proxy đang chạy', { headers: cors });
    } catch (e) {
      return new Response('Lỗi proxy', { status: 502, headers: cors });
    }
  },
};

function pass(r, cors, cache) {
  const h = new Headers(cors);
  const ct = r.headers.get('Content-Type'); if (ct) h.set('Content-Type', ct);
  h.set('Cache-Control', cache);
  return new Response(r.body, { status: r.status, headers: h });
}
