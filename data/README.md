# Thư mục dữ liệu TKB mặc định (Tùy chọn)

Nếu bạn muốn web trên Vercel tự động nạp sẵn file TKB kỳ mới nhất cho mọi sinh viên ghé thăm:
1. Đặt file Excel (VD: `TKB20262-FULL.xlsx`) vào thư mục `data/` này.
2. Tạo file `data/default.json` với nội dung:
   ```json
   { "file": "./data/TKB20262-FULL.xlsx", "label": "TKB Kỳ 2026.2 (Chính thức)" }
   ```
3. Push lên GitHub / Vercel — ứng dụng sẽ tự nhận và hiển thị nút nạp nhanh 1 chạm (hoặc tự động nạp nếu máy chưa có cache).
