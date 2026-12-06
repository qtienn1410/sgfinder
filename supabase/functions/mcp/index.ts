// Supabase Edge Function "mcp": máy chủ MCP (Model Context Protocol) của SGFinder.
// Cho Claude, Cursor, ChatGPT… tìm sound meme, nhạc nền, GIF/ảnh meme trong kho SGFinder.
// Giao thức: Streamable HTTP, chỉ POST JSON-RPC, trả JSON (không stream, không phiên).
// Dữ liệu đọc từ các file JSON công khai trên sgfinder.net, giữ trong bộ nhớ 10 phút. Không lưu gì của người dùng.
// Khi deploy: TẮT "Verify JWT" (các app AI không gửi token Supabase).

const SITE = "https://sgfinder.net";
const VERSION = "1.0.0";
const PROTOCOLS = ["2025-06-18", "2025-03-26", "2024-11-05"];
const TTL = 10 * 60 * 1000;
const UA = { "User-Agent": "SGFinder-MCP/1.0 (+https://sgfinder.net)" };

const cors: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "content-type, accept, authorization, mcp-session-id, mcp-protocol-version, apikey, x-client-info",
  "Access-Control-Expose-Headers": "mcp-session-id",
};

// ---------- dữ liệu ----------
const cache = new Map<string, { t: number; v: unknown }>();
async function getJSON<T>(url: string, fallback: T): Promise<T> {
  const c = cache.get(url);
  if (c && Date.now() - c.t < TTL) return c.v as T;
  try {
    const r = await fetch(url, { headers: UA });
    if (!r.ok) throw new Error(String(r.status));
    const v = await r.json();
    cache.set(url, { t: Date.now(), v });
    return v as T;
  } catch {
    return (c?.v as T) ?? fallback;
  }
}

const norm = (s: string) =>
  (s || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/đ/g, "d").replace(/\s+/g, " ").trim();
const words = (q: string) => norm(q).split(" ").filter(Boolean);
const hit = (hay: string, ws: string[]) => ws.every((w) => hay.includes(w));
const clamp = (n: unknown, d: number, max: number) => Math.max(1, Math.min(max, Math.floor(Number(n) || d)));
const enc = (s: string) => encodeURIComponent(s);

type MiItem = { id: string; n: string; f: string; vn?: number; tvn?: number; tg?: number; cat?: string };
type RepoItem = { file: string; name: string; cat?: string; tags?: string[]; mi?: string };

async function sounds() {
  const [mi, repo] = await Promise.all([
    getJSON<{ base: string; items: MiItem[] }>(`${SITE}/data/myinstants.json`, { base: "", items: [] }),
    getJSON<RepoItem[]>(`${SITE}/sounds/index.json`, []),
  ]);
  const byMi = new Map<string, RepoItem>();
  repo.forEach((r) => r.mi && byMi.set(r.mi, r));
  const used = new Set<string>();
  const out = mi.items.map((x) => {
    const r = byMi.get(x.f);
    if (r) used.add(r.file);
    return {
      name: x.n,
      vn: !!x.vn,
      trendVN: x.tvn || 0,
      trendWorld: x.tg || 0,
      category: r?.cat || x.cat || "",
      mp3: r ? `${SITE}/sounds/${enc(r.file)}` : mi.base + encodeURI(x.f),
      page: `${SITE}/s/${enc(x.id)}/`,
      _h: norm([x.n, r?.cat, ...(r?.tags || [])].join(" ")),
    };
  });
  repo.forEach((r) => {
    if (used.has(r.file)) return;
    out.push({
      name: r.name, vn: (r.tags || []).includes("tiếng việt"), trendVN: 0, trendWorld: 0, category: r.cat || "",
      mp3: `${SITE}/sounds/${enc(r.file)}`, page: `${SITE}/#/s/k-${enc(r.file.replace(/\.[^.]+$/, ""))}`,
      _h: norm([r.name, r.cat, ...(r.tags || [])].join(" ")),
    });
  });
  return out;
}
const strip = <T extends { _h?: string }>(x: T) => { const { _h, ...rest } = x; return rest; };

async function openverse(q: string, kind: "music" | "sound_effect", n: number) {
  const p = new URLSearchParams({ q, page_size: String(Math.min(20, n * 2)), mature: "false" });
  if (kind === "music") { p.set("category", "music"); p.set("license_type", "commercial"); } else { p.set("license", "cc0"); }
  try {
    const r = await fetch(`https://api.openverse.org/v1/audio/?${p}`, { headers: UA });
    const d = await r.json();
    return ((d.results || []) as Record<string, unknown>[])
      .filter((x) => x.url && (kind === "music" || ((x.duration as number) || 0) < 15000))
      .slice(0, n)
      .map((x) => ({
        name: x.title, artist: x.creator, mp3: x.url, page: x.foreign_landing_url,
        license: `${String(x.license || "").toUpperCase()} ${x.license_version || ""}`.trim(),
        credit: x.attribution || "", durationSec: x.duration ? Math.round((x.duration as number) / 1000) : null,
      }));
  } catch { return []; }
}

// ---------- công cụ ----------
const TOOLS = [
  {
    name: "search_sounds",
    title: "Tìm sound meme / hiệu ứng",
    description:
      "Tìm sound meme và hiệu ứng âm thanh trong kho SGFinder (gần 6.000 sound Việt Nam và thế giới: trời ơi, bruh, vine boom…). " +
      "Gõ từ khoá tiếng Việt có dấu hoặc không dấu, hoặc tiếng Anh. Trả về tên, link mp3 tải trực tiếp và link trang nghe trên sgfinder.net. " +
      "Đặt free_license=true để chỉ lấy hiệu ứng CC0 (miễn phí bản quyền, an toàn cho video kiếm tiền) từ Freesound/Wikimedia.",
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string", description: "Từ khoá, ví dụ: 'bất ngờ', 'bruh', 'tiếng cười', 'whoosh'" },
        limit: { type: "integer", minimum: 1, maximum: 30, default: 10 },
        vietnamese_only: { type: "boolean", default: false, description: "Chỉ lấy sound Việt Nam" },
        free_license: { type: "boolean", default: false, description: "Chỉ lấy hiệu ứng CC0, dùng được cho video kiếm tiền" },
      },
      required: ["query"],
    },
    annotations: { readOnlyHint: true, openWorldHint: true },
  },
  {
    name: "trending_sounds",
    title: "Sound đang hot",
    description: "Danh sách sound meme đang được dùng nhiều nhất, ở Việt Nam (region='vn') hoặc thế giới (region='world').",
    inputSchema: {
      type: "object",
      properties: {
        region: { type: "string", enum: ["vn", "world"], default: "vn" },
        limit: { type: "integer", minimum: 1, maximum: 50, default: 15 },
      },
    },
    annotations: { readOnlyHint: true },
  },
  {
    name: "search_music",
    title: "Tìm nhạc nền",
    description:
      "Tìm nhạc nền cho video. source='popular': nhạc các kênh/creator hay dùng (review phim, kịch tính, Phonk, Naruto, Conan, Undertale…), " +
      "chỉ có link nghe YouTube và tên bài để tìm trong CapCut, CÓ THỂ DÍNH BẢN QUYỀN. source='licensed': nhạc có giấy phép (Jamendo, Wikimedia… qua Openverse), " +
      "tải mp3 được, dùng được cho video kiếm tiền nếu ghi nguồn đúng giấy phép. Để trống query với source='popular' để xem các thư mục.",
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string", description: "Tên bài, tâm trạng hoặc thể loại: 'review phim', 'phonk', 'chill', 'epic', 'news'…" },
        source: { type: "string", enum: ["popular", "licensed"], default: "popular" },
        limit: { type: "integer", minimum: 1, maximum: 30, default: 10 },
      },
    },
    annotations: { readOnlyHint: true, openWorldHint: true },
  },
  {
    name: "search_memes",
    title: "Tìm ảnh meme / GIF",
    description:
      "Tìm ảnh meme (100 mẫu meme kinh điển của Imgflip như Drake, Two Buttons…, và kho Meme Việt) cùng GIF phông xanh của SGFinder. Trả về link ảnh tải trực tiếp.",
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string", description: "Từ khoá, ví dụ 'drake', 'mèo', 'đăng ký kênh'. Để trống để xem các mẫu phổ biến nhất." },
        limit: { type: "integer", minimum: 1, maximum: 30, default: 10 },
      },
    },
    annotations: { readOnlyHint: true, openWorldHint: true },
  },
  {
    name: "creator_references",
    title: "Nhạc & hiệu ứng theo kênh",
    description: "Nhạc nền và hiệu ứng mà các kênh nổi tiếng hay dùng (ví dụ MrBeast). Để trống channel để xem danh sách kênh.",
    inputSchema: {
      type: "object",
      properties: { channel: { type: "string", description: "Tên kênh, ví dụ 'MrBeast'" } },
    },
    annotations: { readOnlyHint: true },
  },
];

const fmtViews = (v: number) => v >= 1e6 ? `${(v / 1e6).toFixed(1)}M views` : v >= 1e3 ? `${Math.round(v / 1e3)}K views` : v ? `${v} views` : "";

async function callTool(name: string, a: Record<string, unknown>) {
  if (name === "search_sounds") {
    const q = String(a.query || "").slice(0, 100), n = clamp(a.limit, 10, 30);
    if (a.free_license) {
      const r = await openverse(q || "sound effect", "sound_effect", n);
      return { note: "Hiệu ứng CC0: dùng tự do, kể cả video kiếm tiền, không cần ghi nguồn.", results: r };
    }
    const ws = words(q);
    let list = (await sounds()).filter((s) => (!a.vietnamese_only || s.vn) && (!ws.length || hit(s._h, ws)));
    list.sort((x, y) => (Number(!!y.trendVN || !!y.trendWorld) - Number(!!x.trendVN || !!x.trendWorld)) || (x.name.length - y.name.length));
    list = list.slice(0, n);
    return { results: list.map(strip), more: `${SITE}/#/vn`, note: list.length ? undefined : "Không tìm thấy, thử từ khoá khác hoặc tiếng Anh." };
  }
  if (name === "trending_sounds") {
    const vn = a.region !== "world", n = clamp(a.limit, 15, 50);
    const key = vn ? "trendVN" : "trendWorld";
    const list = (await sounds()).filter((s) => s[key] > 0).sort((x, y) => x[key] - y[key]).slice(0, n);
    return { region: vn ? "Việt Nam" : "Thế giới", results: list.map(strip), more: `${SITE}/#/${vn ? "vn" : "world"}` };
  }
  if (name === "search_music") {
    const q = String(a.query || "").slice(0, 100), n = clamp(a.limit, 10, 30);
    if (a.source === "licensed") {
      const r = await openverse(q || "background", "music", n);
      return { note: "Nhạc có giấy phép: tải được. Giấy phép CC BY… cần ghi nguồn theo trường 'credit'.", results: r, more: `${SITE}/#/bgm` };
    }
    type M = { yt?: string; file?: string; name: string; artist?: string; group?: string; by?: string; tags?: string[]; views?: number };
    const all = await getJSON<M[]>(`${SITE}/music/index.json`, []);
    const warn = "Nhạc các kênh hay dùng: CÓ THỂ DÍNH BẢN QUYỀN (YouTube/Facebook/TikTok có thể tắt tiếng hoặc chặn kiếm tiền). Chỉ có link nghe và tên bài để tìm trong thư viện nhạc của CapCut/TikTok.";
    const ws = words(q);
    if (!ws.length) {
      const groups = new Map<string, number>();
      all.forEach((m) => groups.set(m.group || "Khác", (groups.get(m.group || "Khác") || 0) + 1));
      return { note: warn, folders: [...groups].map(([g, c]) => ({ folder: g, tracks: c })), tip: "Gọi lại với query là tên thư mục hoặc tên bài." };
    }
    const list = all
      .filter((m) => hit(norm([m.name, m.artist, m.group, m.by, ...(m.tags || [])].join(" ")), ws))
      .sort((x, y) => (y.views || 0) - (x.views || 0))
      .slice(0, n)
      .map((m) => ({
        name: m.name, artist: m.artist || "", folder: m.group || "", views: fmtViews(m.views || 0),
        listen: m.yt ? `https://www.youtube.com/watch?v=${m.yt}` : `${SITE}/music/${enc(m.file || "")}`,
        ...(m.file ? { mp3: `${SITE}/music/${enc(m.file)}` } : {}),
      }));
    return { note: warn, results: list, more: `${SITE}/#/bgm` };
  }
  if (name === "search_memes") {
    const q = String(a.query || "").slice(0, 100), n = clamp(a.limit, 10, 30), ws = words(q);
    type F = { file: string; name?: string; tags?: string[] };
    const [imgflip, memes, gifs] = await Promise.all([
      getJSON<{ data?: { memes?: { name: string; url: string; width: number; height: number }[] } }>("https://api.imgflip.com/get_memes", {}),
      getJSON<F[]>(`${SITE}/memes/index.json`, []),
      getJSON<F[]>(`${SITE}/gifs/index.json`, []),
    ]);
    const pool = [
      ...memes.map((m) => ({ name: m.name || m.file, type: "Meme Việt", image: `${SITE}/memes/${enc(m.file)}`, _h: norm([m.name, ...(m.tags || [])].join(" ")) })),
      ...gifs.map((g) => ({ name: g.name || g.file, type: "GIF phông xanh SGFinder", image: `${SITE}/gifs/${enc(g.file)}`, _h: norm([g.name, ...(g.tags || [])].join(" ")) })),
      ...(imgflip.data?.memes || []).map((m) => ({ name: m.name, type: "Meme kinh điển (mẫu Imgflip)", image: m.url, _h: norm(m.name) })),
    ];
    const list = pool.filter((x) => !ws.length || hit(x._h, ws)).slice(0, n).map(strip);
    return { results: list, more: `${SITE}/#/meme`, note: list.length ? undefined : "Không tìm thấy, thử từ khoá tiếng Anh (ví dụ 'drake', 'cat')." };
  }
  if (name === "creator_references") {
    type Ch = { id: string; name: string; channel?: string; desc?: string; music?: { yt: string; name: string; artist?: string; note?: string; views?: number }[]; sfx?: { name: string; title?: string; url: string; page?: string }[] };
    const data = await getJSON<Ch[]>(`${SITE}/data/ref.json`, []);
    const q = norm(String(a.channel || ""));
    if (!q) return { channels: data.map((c) => ({ channel: c.name, description: c.desc, music: c.music?.length || 0, sfx: c.sfx?.length || 0 })) };
    const c = data.find((x) => norm(x.name).includes(q) || q.includes(norm(x.name)) || x.id === q);
    if (!c) return { note: "Chưa có kênh này.", channels: data.map((x) => x.name) };
    return {
      channel: c.name, youtube: c.channel, description: c.desc,
      music: (c.music || []).map((m) => ({ name: m.name, artist: m.artist || "", usedIn: m.note || "", listen: `https://www.youtube.com/watch?v=${m.yt}`, views: fmtViews(m.views || 0) })),
      sound_effects_cc0: (c.sfx || []).map((s) => ({ name: s.name, mp3: s.url, source: s.page })),
      note: "Nhạc: chỉ để nghe và tìm tên bài, có thể dính bản quyền. Hiệu ứng: bản CC0 tương tự, dùng tự do.",
      more: `${SITE}/#/ref`,
    };
  }
  throw Object.assign(new Error(`Không có công cụ ${name}`), { code: -32602 });
}

// ---------- JSON-RPC ----------
type Req = { jsonrpc: "2.0"; id?: string | number | null; method: string; params?: Record<string, unknown> };
const ok = (id: Req["id"], result: unknown) => ({ jsonrpc: "2.0", id, result });
const err = (id: Req["id"], code: number, message: string) => ({ jsonrpc: "2.0", id: id ?? null, error: { code, message } });

async function handle(m: Req) {
  if (!m || m.jsonrpc !== "2.0" || typeof m.method !== "string") return err(m?.id, -32600, "Invalid Request");
  const isNote = m.id === undefined;
  switch (m.method) {
    case "initialize": {
      const want = String(m.params?.protocolVersion || "");
      return ok(m.id, {
        protocolVersion: PROTOCOLS.includes(want) ? want : PROTOCOLS[0],
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: "sgfinder", title: "SGFinder", version: VERSION, websiteUrl: SITE },
        instructions:
          "SGFinder là kho sound meme, hiệu ứng, nhạc nền, GIF và ảnh meme cho người làm video (tiếng Việt). " +
          "Luôn đưa link mp3/ảnh và link trang sgfinder.net cho người dùng. Với nhạc từ source='popular', luôn nhắc có thể dính bản quyền.",
      });
    }
    case "ping": return ok(m.id, {});
    case "tools/list": return ok(m.id, { tools: TOOLS });
    case "tools/call": {
      const name = String(m.params?.name || "");
      if (!TOOLS.some((t) => t.name === name)) return err(m.id, -32602, `Unknown tool: ${name}`);
      try {
        const data = await callTool(name, (m.params?.arguments as Record<string, unknown>) || {});
        return ok(m.id, { content: [{ type: "text", text: JSON.stringify(data, null, 1) }], structuredContent: data });
      } catch (e) {
        return ok(m.id, { content: [{ type: "text", text: `Lỗi: ${(e as Error).message}` }], isError: true });
      }
    }
    case "resources/list": return ok(m.id, { resources: [] });
    case "prompts/list": return ok(m.id, { prompts: [] });
    default:
      if (isNote) return null; // notifications/initialized, notifications/cancelled…
      return err(m.id, -32601, `Method not found: ${m.method}`);
  }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
  if (req.method === "GET") {
    const accept = req.headers.get("accept") || "";
    if (accept.includes("text/event-stream")) return new Response("SSE not supported", { status: 405, headers: { ...cors, Allow: "POST" } });
    return new Response(
      `SGFinder MCP server ${VERSION}\nThêm link này vào Claude, Cursor hoặc ChatGPT dưới dạng MCP server (Streamable HTTP).\nHướng dẫn: ${SITE}/#/mcp\n`,
      { headers: { ...cors, "content-type": "text/plain; charset=utf-8" } },
    );
  }
  if (req.method === "DELETE") return new Response(null, { status: 405, headers: { ...cors, Allow: "POST" } });
  if (req.method !== "POST") return new Response("Method not allowed", { status: 405, headers: { ...cors, Allow: "POST" } });

  let body: unknown;
  try { body = await req.json(); } catch { return Response.json(err(null, -32700, "Parse error"), { status: 400, headers: cors }); }
  const batch = Array.isArray(body);
  const msgs = (batch ? body : [body]) as Req[];
  if (!msgs.length) return Response.json(err(null, -32600, "Invalid Request"), { status: 400, headers: cors });
  const out = (await Promise.all(msgs.map(handle))).filter(Boolean);
  if (!out.length) return new Response(null, { status: 202, headers: cors });
  return Response.json(batch ? out : out[0], { headers: cors });
});
