# SGFinder

**👉 Mở web: [qtienn1410.github.io/sgfinder](https://qtienn1410.github.io/sgfinder/)**

Bảng nút bấm sound meme, hiệu ứng dựng phim và GIF cho người làm video. Bố cục lấy cảm hứng từ MyInstants: bấm nút là nghe, bấm lần nữa là dừng. Có chế độ xem dạng danh sách, chỉnh âm lượng, phím tắt 1–9 cho sound đã lưu (Esc dừng tất cả).

Chạy trên GitHub Pages. Mã giao diện nằm ở `src/app.jsx` (React + Tailwind), được dịch sẵn thành `app.js` và `app.css` để trang mở nhanh: sửa `src/` rồi chạy `npm install && npm run build`, hoặc đẩy lên `main` để GitHub Action `build.yml` tự dịch.

## Các mục

- **Việt Nam:** hơn 1.800 sound meme tiếng Việt từ MyInstants, xếp theo độ hot.
- **Thịnh hành:** khoảng 4.000 sound quốc tế, lọc theo Meme, Gaming, Anime, Hiệu ứng…
- **Hiệu ứng:** tìm SFX dựng phim trên Freesound (whoosh, pop, chuyển cảnh…), chỉ lấy loại CC0 hoặc CC BY nên dùng được cho video kiếm tiền. Loại CC BY có nút copy dòng ghi nguồn.
- **GIF:** hai nguồn tách riêng:
  - **Kho nhà làm:** GIF/clip lưu ngay trong repo (thư mục `gifs/`), không cần key. Có sẵn 3 GIF phông xanh: Đăng ký kênh, Bấm chuông, Còn tiếp.
  - **GIPHY:** GIF và sticker nền trong suốt, tải được MP4 để kéo thẳng vào CapCut, Premiere. GIPHY không cho tải về lưu lại trên repo, nên chỉ tìm và tải lẻ từng cái.
- **Nhạc nền:** nhạc người thật sáng tác từ ccMixter, giấy phép CC BY (dùng được cho video kiếm tiền, nhớ ghi nguồn: có nút copy dòng ghi nguồn), cùng nhạc tự soạn bằng Web Audio tải ra WAV.
- **Đã lưu:** sound và GIF đã thả tim, cùng mp3 tự thêm từ máy (lưu trong trình duyệt).

Mỗi sound có trang riêng với nút tải mp3, **báo sound lỗi** (khách mở báo lỗi trên GitHub, admin xem và đánh dấu xong ở tab Báo lỗi của Trang quản trị), **cắt sound** (chọn đoạn, nghe thử, tải .wav), chia sẻ, và sound liên quan. Link chia sẻ dạng `…/s/<id>/` hiện đúng tên sound khi gửi qua Messenger/Discord.

Sound trong kho được **cân âm lượng tự động** (sound quá to được vặn nhỏ lại). Web **cài được lên điện thoại như app** (trên Chrome: menu → Thêm vào màn hình chính), sound đã nghe vẫn bấm được khi mất mạng.

## Key GIPHY và Freesound

Hai mục GIF và Hiệu ứng cần key (miễn phí):

- GIPHY: https://developers.giphy.com → Create an App → API.
- Freesound: https://freesound.org/apiv2/apply

Có ba cách dùng, chọn một:

1. **Mỗi người tự dán:** bấm biểu tượng bánh răng trên trang, dán key. Key chỉ lưu trong trình duyệt đó.
2. **Key chung trong `config.js`:** điền key vào `config.js`. Ai mở mã nguồn trang cũng thấy key, chỉ nên dùng key miễn phí.
3. **Cloudflare Worker:** dựng `worker/worker.js` theo hướng dẫn trong file (hoặc `npx wrangler deploy` trong thư mục `worker/`), rồi điền link worker vào ô `proxy`. Worker giữ key Freesound và cho tải thẳng mp3 MyInstants chưa có trong repo.

GIPHY không đi qua Worker: GIPHY yêu cầu gọi thẳng từ trình duyệt và cấm lưu lại GIF của họ, nên mỗi người dùng key GIPHY riêng (hoặc key chung trong `config.js`). Key GIPHY miễn phí giới hạn 100 lượt/giờ.

Không bao giờ commit key thật vào repo nếu không muốn người khác dùng.

## Dữ liệu

- `data/myinstants.json`: danh sách sound MyInstants (tên, file mp3, màu nút). Tạo bằng `python3 scripts/crawl_myinstants.py`; GitHub Action `crawl-myinstants.yml` tự chạy mỗi tuần. File mp3 vẫn nằm trên MyInstants.
- `sounds/`: hơn 1.600 mp3 tiếng Việt lưu sẵn trong repo (tải về được ngay, không cần Worker). Thêm sound bằng Trang quản trị, hoặc bỏ mp3 vào `sounds/` và thêm một dòng vào `sounds/index.json`.
- `s/`: trang chia sẻ cho từng sound, tạo bằng `scripts/build_share_pages.py`. `scripts/loudness.py` đo độ to để cân âm lượng. Action `sounds.yml` tự chạy cả hai khi có sound mới.
- `data/bgm.json`: danh sách nhạc CC BY từ ccMixter, tạo bằng `scripts/crawl_bgm.py`, chạy chung Action hằng tuần.

## Tài khoản (Supabase)

Đăng nhập Google để đồng bộ sound đã lưu, mp3 tự thêm, lịch sử bấm và cài đặt giữa các máy; có bảng **Top tuần** và gợi ý “người cùng gu cũng dùng”. Người dùng phải tick đồng ý trước khi đăng nhập và tự xoá được tài khoản. Phần này chỉ bật khi `config.js` có `supabaseUrl` và `supabaseKey`; hướng dẫn dựng: [docs/huong-dan-supabase.md](docs/huong-dan-supabase.md). Action `supabase-keepalive.yml` ghé Supabase mỗi 3 ngày để project không bị tạm dừng.

## Trang quản trị

Vào `#/admin` (hoặc Cài đặt → Trang quản trị) để thêm, đổi tên, xoá sound trong `sounds/` và GIF trong `gifs/` ngay trên web. Đăng nhập bằng token GitHub (fine-grained, chỉ chọn repo này, quyền **Contents: Read and write**). Chỉ tài khoản có quyền sửa repo mới dùng được: chủ repo thêm người vào **Settings → Collaborators**. Mỗi thay đổi là một commit, xem và khôi phục ở tab Commits.

## Thêm GIF vào Kho nhà làm

1. Trên GitHub, mở thư mục `gifs/` → **Add file → Upload files**, kéo file `.gif`, `.mp4`, `.webm` vào rồi Commit.
2. Đặt tên file không dấu, gạch ngang, ví dụ `cuoi-xiu.gif`. Muốn tên có dấu, tag hoặc nhãn "Phông xanh" thì thêm một dòng vào `gifs/meta.json`.
3. GitHub Action `gif-index.yml` tự cập nhật `gifs/index.json`, khoảng 1–2 phút sau GIF hiện trên web.

Chỉ bỏ vào đây GIF tự làm hoặc có giấy phép cho phép chia sẻ lại; mỗi file nên dưới 10 MB cho trang tải nhanh.

## Chạy thử trên máy

```
python3 -m http.server 8000
```

rồi mở http://localhost:8000. Mở file `index.html` trực tiếp sẽ không tải được danh sách sound.

Sound meme thuộc về người đăng gốc trên MyInstants; hiệu ứng thuộc tác giả trên Freesound theo giấy phép ghi kèm; GIF thuộc GIPHY.
