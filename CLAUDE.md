# SGFinder – ghi chú cho Claude

Web bảng nút sound meme, hiệu ứng, GIF và nhạc nền cho người làm video. Chủ repo: Tiến (qtienn1410). Admin: Tiến và Minto (mangomint1805). Trả lời bằng tiếng Việt, ngắn gọn.

## Cách làm việc

- Đẩy thẳng lên `main`, không mở PR. Trước khi đẩy: `git pull --rebase`; nếu chỉ xung đột ở `app.js`, `app.css`, `index.html` (file dịch) thì lấy bản trên `main` rồi chạy lại `npm run build`.
- Sửa giao diện ở `src/app.jsx`, rồi `npm install && npm run build`. Không sửa tay `app.js`, `app.css` (Action `build.yml` cũng tự dịch lại khi đẩy `src/`).
- Kiểm tra trước khi báo xong: chạy `python3 -m http.server 8000`, mở ở 390px và ~1200px, chụp ảnh, xem console không lỗi.
- Ghi commit bằng tiếng Việt, nói rõ đổi gì.

## Cấu trúc

- `src/app.jsx`: toàn bộ giao diện React (một file). `index.html`: khung trang, CSS riêng (nút arcade `.mbtn`, `.srow`…).
- `config.js`: key công khai (KLIPY, GIPHY, Freesound, Supabase URL + publishable key). Chỉ để key miễn phí/công khai ở đây; không bao giờ đưa key `secret`/`service_role`.
- `data/myinstants.json`: danh sách ~6.000 sound, tạo bằng `scripts/crawl_myinstants.py` (Action hằng tuần). `sounds/`: ~1.600 mp3 trong repo, `sounds/index.json` (có trường `mi` = tên file gốc MyInstants, `g` = hệ số cân âm lượng).
- `gifs/`: Kho GIF nhà làm; `gifs/index.json` do `scripts/build_gif_index.py` tạo.
- `memes/`: Kho ảnh meme Việt (hiện ở mục Ảnh Meme → Meme Việt khi có ít nhất 1 ảnh); `memes/index.json` do `python3 scripts/build_gif_index.py memes` tạo. Thêm ảnh qua Trang quản trị → Kho ảnh meme.
- `s/<id>/`: trang chia sẻ từng sound, do `scripts/build_share_pages.py` tạo.
- `supabase/functions/file/`: Edge Function tải hộ file (nút Tải). `worker/`: Cloudflare Worker thay thế (không bắt buộc).
- `docs/huong-dan-supabase.md`: các bước dựng Supabase (SQL, Google login, admins, key, Edge Function).

## Nguồn dữ liệu và luật của họ

- MyInstants: chỉ gom danh sách, file mp3 vẫn nằm bên họ (trừ `sounds/`).
- GIPHY: phải gọi từ trình duyệt, không cache, không lưu file của họ vào repo, không trộn chung lưới với nguồn khác, ghi "Powered by GIPHY".
- KLIPY: ghi "Powered by KLIPY". Openverse: gọi thẳng từ trình duyệt, chỉ lấy `license_type=commercial`, có nút copy dòng ghi nguồn.
- Không tự lấy ảnh nhân vật có bản quyền hay ảnh người thật để làm icon sound.

## Supabase

- Bảng: favorites, settings, my_sounds, plays, history, reports, admins (RLS bật hết). Hàm: count_play, bump_history, top_sounds, also_liked, delete_me, is_admin.
- Đăng nhập Google, có ô đồng ý trước khi đăng nhập và nút xoá tài khoản. Máy chủ ở Tokyo.
- Số người online dùng Realtime Presence (kênh `sgfinder-online`), không lưu vào database. Chỉ chủ web thấy con số này: bảng `owners` + hàm `is_owner()` (docs mục 10).

## Ngôn ngữ (Tiếng Việt / English)

- Chữ trong code vẫn viết tiếng Việt. Bản tiếng Anh nằm ở `i18n/en.json`: khoá là câu tiếng Việt y nguyên, giá trị là câu tiếng Anh. Lớp `I18N` trong `src/app.jsx` đổi chữ trên màn hình khi người dùng chọn English.
- **Thêm hoặc sửa chữ trên giao diện thì thêm luôn dòng dịch vào `i18n/en.json`**, nếu không bản tiếng Anh sẽ hiện tiếng Việt chỗ đó.
- Câu có phần thay đổi (vd `'Đã lưu ' + tên`): khoá kết thúc bằng dấu cách, `“ " ( : @` là tiền tố; khoá bắt đầu bằng dấu cách hoặc `"` là hậu tố.
- Tên sound, tên bài, tên GIF: đặt `translate="no"` trên phần tử để giữ nguyên.
- `data/quotes.json`: mỗi câu có thêm trường `en`.
- Ngôn ngữ mặc định: tiếng Việt nếu trình duyệt có tiếng Việt hoặc múi giờ Việt Nam, còn lại tiếng Anh (mở mục Thịnh hành). Nút VI/EN trên thanh đầu trang; link `?lang=en` / `?lang=vi` để chia sẻ.

## Bảng "Có gì mới"
- `data/updates.json`: mỗi lần ra tính năng đáng kể thì **thêm một mục lên đầu danh sách** với `id` mới (dùng ngày `YYYY-MM-DD`, cùng ngày thì thêm hậu tố `-2`), `title`/`title_en`, `items` gồm `text`/`text_en` và `go` (tuỳ chọn, ví dụ `#/meme`).
- Người quay lại web sẽ thấy bảng một lần cho mỗi `id` mới (lưu ở localStorage `sg-seen-update`). Khách mới không thấy. Sửa lỗi nhỏ thì không cần thêm.

## Mục Font chữ
- `data/fonts.json` (danh sách, xếp theo độ phổ biến) và `data/fonts-ttf.json` (link TTF đầy đủ trên fonts.gstatic.com) do `scripts/build_fonts.py` tạo; Action `fonts.yml` chạy hằng tuần. Không sửa tay hai file này.
- Danh sách "Gợi ý cho video" là mảng `FONT_PICKS` trong `src/app.jsx` (id theo Fontsource).

## Nhạc hay dùng (mục Nhạc nền)
- `music/`: file nhạc + `music/index.json` (`file`, `name`, `artist`, `by` = creator hay dùng, `tags`) và `music/meta.json`. Thêm qua Trang quản trị → Nhạc hay dùng.
- Nhạc tự soạn bằng code (mảng `BGM`) không còn hiện trên web từ 6/12/2026; code engine vẫn để lại.

## Mục Tham khảo
- `data/ref.json`: mỗi kênh `{id, name, channel, desc, music:[{yt, name, artist?, views, note?}], sfx:[{name, title, artist, url, page}]}`. Nhạc chỉ là link YouTube (nghe nhúng + copy tên); hiệu ứng là bản CC0 tương tự (Freesound/Wikimedia qua Openverse), tải được.

## MCP (dùng SGFinder từ Claude, Cursor…)
- `supabase/functions/mcp/index.ts`: Edge Function `mcp`, Streamable HTTP (chỉ POST JSON-RPC, trả JSON), **Verify JWT tắt**. Link: `https://skhbzjjozeqthaxnvbxq.supabase.co/functions/v1/mcp`. Đọc dữ liệu từ các JSON công khai trên sgfinder.net (cache 10 phút).
- Công cụ: search_sounds, trending_sounds, search_music, search_memes, creator_references. Sửa code xong phải deploy lại trên Supabase (Edge Functions → mcp → Code).
- Trang hướng dẫn: `#/mcp` (`McpPage` trong `src/app.jsx`).
