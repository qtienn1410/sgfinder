# SGFinder

Kho tài nguyên cho nhà sáng tạo nội dung, lấy cảm hứng từ MyInstants: **Sound Effects**, **GIFs** và **Nhạc nền (BGM)**.

Chỉ một file `index.html` (React + Tailwind + lucide-react qua CDN), mở bằng trình duyệt là chạy.

## Tính năng

- **Sound Effects:** 28 nút bấm tròn 3D, âm thanh tạo bằng Web Audio API (không phụ thuộc link mp3), bấm liên tục được, có nút **Stop All**.
- **Nhập mp3 từ máy:** kéo thả file hoặc chọn cả thư mục, sound được lưu trong trình duyệt (IndexedDB).
- **GIFs:** 13 ảnh động vẽ bằng SVG, tải về dạng `.svg` động.
- **Nhạc nền:** 8 bài tự soạn (Lo-fi, Gaming, Cinematic, Anime…), player ghim dưới đáy với tua, âm lượng, chuyển bài.
- **Đã lưu:** gom Sound/GIF/BGM đã thả tim (LocalStorage), có bộ lọc theo loại.
- **Đóng góp:** modal thêm tài nguyên mới vào danh sách.
- Tìm kiếm không dấu, lọc thể loại, Dark/Light mode, giao diện tối ưu cho điện thoại.

## Chạy thử

Mở `index.html` trực tiếp, hoặc bật **GitHub Pages** (Settings → Pages → Deploy from branch `main`) để có link `https://qtienn1410.github.io/sgfinder/`.
