// Supabase Edge Function "file": tải hộ file âm thanh / GIF từ vài trang được phép,
// để nút Tải trên SGFinder lưu thẳng về máy (trình duyệt vốn chặn tải chéo trang).
// Chỉ cho các nguồn trong ALLOW_HOSTS, chỉ cho trang SGFinder gọi. Không lưu gì.

const ALLOW_HOSTS = [
  /^www\.myinstants\.com$/,
  /^cdn\.freesound\.org$/,
  /^prod-\d+\.storage\.jamendo\.com$/,
  /^upload\.wikimedia\.org$/,
  /^static\.klipy\.com$/,
];
const ALLOW_ORIGINS = ["https://sgfinder.net", "https://www.sgfinder.net", "https://qtienn1410.github.io", "http://localhost:8000", "http://localhost:8765"];
const MAX_BYTES = 30 * 1024 * 1024;

Deno.serve(async (req) => {
  const origin = req.headers.get("Origin") ?? "";
  const cors: Record<string, string> = {
    "Access-Control-Allow-Origin": ALLOW_ORIGINS.includes(origin) ? origin : ALLOW_ORIGINS[0],
    "Access-Control-Allow-Methods": "GET, OPTIONS",
    "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
    "Vary": "Origin",
  };
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
  if (req.method !== "GET") return new Response("Chỉ hỗ trợ GET", { status: 405, headers: cors });
  if (origin && !ALLOW_ORIGINS.includes(origin)) return new Response("Không được phép", { status: 403, headers: cors });

  let target: URL;
  try { target = new URL(new URL(req.url).searchParams.get("u") ?? ""); }
  catch { return new Response("Thiếu link", { status: 400, headers: cors }); }
  if (target.protocol !== "https:" || !ALLOW_HOSTS.some((r) => r.test(target.hostname))) {
    return new Response("Nguồn không được phép", { status: 400, headers: cors });
  }

  const up = await fetch(target, { headers: { "User-Agent": "SGFinder" }, redirect: "follow" });
  const finalHost = new URL(up.url).hostname;
  if (!ALLOW_HOSTS.some((r) => r.test(finalHost)) && !/\.jamendo\.com$|\.wikimedia\.org$|\.freesound\.org$|\.klipy\.com$/.test(finalHost)) {
    return new Response("Nguồn không được phép", { status: 400, headers: cors });
  }
  const len = Number(up.headers.get("Content-Length") ?? 0);
  if (len > MAX_BYTES) return new Response("File quá lớn", { status: 413, headers: cors });

  const h = new Headers(cors);
  h.set("Content-Type", up.headers.get("Content-Type") ?? "application/octet-stream");
  if (len) h.set("Content-Length", String(len));
  h.set("Cache-Control", "public, max-age=86400");
  return new Response(up.body, { status: up.status, headers: h });
});
