# SGFinder

**👉 Mở web: [qtienn1410.github.io/sgfinder](https://qtienn1410.github.io/sgfinder/)**

Bảng nút bấm sound meme, hiệu ứng dựng phim và GIF cho người làm video. Bố cục lấy cảm hứng từ MyInstants: bấm nút là nghe, bấm lần nữa là dừng.

Chỉ một file `index.html` (React + Tailwind qua CDN), chạy trên GitHub Pages, không cần build.

## Các mục

- **Việt Nam:** hơn 1.800 sound meme tiếng Việt từ MyInstants, xếp theo độ hot.
- **Thịnh hành:** khoảng 4.000 sound quốc tế, lọc theo Meme, Gaming, Anime, Hiệu ứng…
- **Hiệu ứng:** tìm SFX dựng phim trên Freesound (whoosh, pop, chuyển cảnh…), chỉ lấy loại CC0 hoặc CC BY nên dùng được cho video kiếm tiền. Loại CC BY có nút copy dòng ghi nguồn.
- **GIF:** hai nguồn tách riêng:
  - **Kho nhà làm:** GIF/clip lưu ngay trong repo (thư mục `gifs/`), không cần key. Có sẵn 3 GIF phông xanh: Đăng ký kênh, Bấm chuông, Còn tiếp.
  - **GIPHY:** GIF và sticker nền trong suốt, tải được MP4 để kéo thẳng vào CapCut, Premiere. GIPHY không cho tải về lưu lại trên repo, nên chỉ tìm và tải lẻ từng cái.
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
