# SGFinder

**👉 Mở web: [qtienn1410.github.io/sgfinder](https://qtienn1410.github.io/sgfinder/)**

Bảng nút bấm sound meme, hiệu ứng dựng phim và GIF cho người làm video. Bố cục lấy cảm hứng từ MyInstants: bấm nút là nghe, bấm lần nữa là dừng.

Chỉ một file `index.html` (React + Tailwind qua CDN), chạy trên GitHub Pages, không cần build.

## Các mục

- **Việt Nam:** hơn 1.800 sound meme tiếng Việt từ MyInstants, xếp theo độ hot.
- **Thịnh hành:** khoảng 4.000 sound quốc tế, lọc theo Meme, Gaming, Anime, Hiệu ứng…
- **Hiệu ứng:** tìm SFX dựng phim trên Freesound (whoosh, pop, chuyển cảnh…), chỉ lấy loại CC0 hoặc CC BY nên dùng được cho video kiếm tiền. Loại CC BY có nút copy dòng ghi nguồn.
- **GIF:** GIF và sticker nền trong suốt từ GIPHY, tải được MP4 để kéo thẳng vào CapCut, Premiere.
- **Nhạc nền:** nhạc tự soạn bằng Web Audio, tải ra WAV.
- **Đã lưu:** sound và GIF đã thả tim, cùng mp3 tự thêm từ máy (lưu trong trình duyệt).

Mỗi sound có trang riêng (`#/s/<id>`) với nút tải mp3, chia sẻ, và sound liên quan.

## Key GIPHY và Freesound

Hai mục GIF và Hiệu ứng cần key (miễn phí):

- GIPHY: https://developers.giphy.com → Create an App → API.
- Freesound: https://freesound.org/apiv2/apply

Có ba cách dùng, chọn một:

1. **Mỗi người tự dán:** bấm biểu tượng bánh răng trên trang, dán key. Key chỉ lưu trong trình duyệt đó.
2. **Key chung trong `config.js`:** điền key vào `config.js`. Ai mở mã nguồn trang cũng thấy key, chỉ nên dùng key miễn phí.
3. **Cloudflare Worker (khuyên dùng khi chia sẻ công khai):** dựng `worker/worker.js` theo hướng dẫn trong file, rồi điền link worker vào ô `proxy`. Key nằm trên máy chủ, và nút tải mp3 MyInstants tải thẳng được.

Không bao giờ commit key thật vào repo nếu không muốn người khác dùng.

## Dữ liệu

- `data/myinstants.json`: danh sách sound MyInstants (tên, file mp3, màu nút). Tạo bằng `python3 scripts/crawl_myinstants.py`; GitHub Action `crawl-myinstants.yml` tự chạy mỗi tuần. File mp3 vẫn nằm trên MyInstants.
- `sounds/`: một số mp3 lưu sẵn trong repo (tải nhanh, tải về được ngay). Thêm sound: bỏ mp3 vào `sounds/` và thêm một dòng vào `sounds/index.json`.

## Chạy thử trên máy

```
python3 -m http.server 8000
```

rồi mở http://localhost:8000. Mở file `index.html` trực tiếp sẽ không tải được danh sách sound.

Sound meme thuộc về người đăng gốc trên MyInstants; hiệu ứng thuộc tác giả trên Freesound theo giấy phép ghi kèm; GIF thuộc GIPHY.
