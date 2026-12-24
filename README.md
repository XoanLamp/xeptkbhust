<div align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="./icons/icon-dark.svg">
    <img alt="TKB HUST Logo" src="./icons/icon.svg" width="96" height="96">
  </picture>

  <h1>TKB HUST — Xếp Thời Khóa Biểu Thông Minh</h1>

  <p>
    Ứng dụng xếp thời khóa biểu chuẩn dữ liệu thực tế <strong>Đại học Bách khoa Hà Nội</strong> chạy 100% trên trình duyệt — tự động tách chuẩn <code>LT → BT</code>, ghép tự do <code>TN</code>, kéo thả đổi lớp trực tiếp và hỗ trợ tối ưu lịch trong <strong>Giờ G đăng ký SIS</strong>.
  </p>

  <p>
    <a href="https://github.com/XoanLamp/xeptkbhust/stargazers"><img src="https://img.shields.io/github/stars/XoanLamp/xeptkbhust?style=flat-square&logo=github&color=007AFF" alt="GitHub Stars"></a>
    <a href="./LICENSE"><img src="https://img.shields.io/badge/License-MIT-28a745?style=flat-square" alt="License MIT"></a>
    <img src="https://img.shields.io/badge/PWA-Ready-5A0FC8?style=flat-square&logo=pwa&logoColor=white" alt="PWA Ready">
    <img src="https://img.shields.io/badge/Zero--Backend-100%25%20Client--Side-0EA5E9?style=flat-square" alt="100% Client-Side">
    <img src="https://img.shields.io/badge/Engine-Web%20Workers%20%2B%20BigInt-F59E0B?style=flat-square" alt="Web Workers + BigInt">
  </p>

  <p>
    <a href="https://xeptkbhust.vercel.app"><img src="https://img.shields.io/badge/Mở_Web_Xếp_TKB-007AFF?style=for-the-badge&logo=vercel&logoColor=white" alt="Mở Web Xếp TKB"></a>
    &nbsp;
    <a href="https://github.com/XoanLamp/xeptkbhust/issues"><img src="https://img.shields.io/badge/Báo_Lỗi_%2F_Góp_Ý-1F2937?style=for-the-badge&logo=github&logoColor=white" alt="Báo lỗi / Góp ý"></a>
    &nbsp;
    <a href="#hướng-dẫn-sử-dụng"><img src="https://img.shields.io/badge/Hướng_Dẫn_Nhanh-6366F1?style=for-the-badge&logo=readthedocs&logoColor=white" alt="Hướng dẫn nhanh"></a>
  </p>

  <br>

  <img src="./assets/hero.png" alt="TKB HUST — Giao diện xếp thời khóa biểu Liquid Glass Light & Dark Mode" width="100%">
</div>

<br>

## Demo thực tế

<div align="center">
  <img src="./assets/demo.gif" alt="Demo tương tác TKB HUST: duyệt phương án, sắp xếp Liquid Glass, kéo thả đổi lớp và chuyển Dark/Light Mode" width="100%">
  <p><sub><em>Duyệt hàng trăm triệu phương án tức thì · Chuyển tiêu chí sắp xếp qua menu Liquid Glass · Kéo thả đổi lớp trực tiếp trên lưới (có Hoàn tác) · Chuyển đổi mượt Dark / Light Mode.</em></sub></p>
</div>

---

## Tính năng nổi bật

<table>
  <tr>
    <td width="50%" valign="top">
      <h3>Lõi xếp lịch chuẩn dữ liệu HUST</h3>
      <ul>
        <li>Tách chuẩn quan hệ lớp <code>LT → BT</code> &amp; <code>TH → LT</code>, ghép tự do các kíp thí nghiệm <code>TN</code>.</li>
        <li>Nhận diện chính xác chế độ <strong>Bảo lưu TN</strong>, bảo toàn lớp mẹ <code>LT</code> đang ở trạng thái <em>Đang xếp TKB</em>.</li>
        <li>Lọc lớp dành riêng cho sinh viên năm nhất (<code>K71</code>), bỏ lớp đã hủy, hỗ trợ học xen kẽ tuần chẵn/lẻ.</li>
        <li><strong>Nhóm tự chọn K/N (OR Groups)</strong> cho phép chọn 1, 2 hoặc nhiều môn trong cùng tổ hợp thay thế.</li>
        <li><strong>Đếm chuẩn tổng phương án bằng BigInt</strong> trong Web Worker không giới hạn, tách biệt với tập duyệt nhanh.</li>
      </ul>
    </td>
    <td width="50%" valign="top">
      <h3>Liquid Glass 3.1 &amp; Kéo thả đổi lớp</h3>
      <ul>
        <li>Giao diện cảm hứng Apple Liquid Glass 3.1 với hiệu ứng thấu kính SVG khúc xạ và chuyển cảnh lò xo mượt mà.</li>
        <li>Hỗ trợ đầy đủ <strong>Light Mode / Dark Mode</strong> cùng bộ biểu tượng thích ứng theo giao diện hệ thống.</li>
        <li><strong>Kéo thả đổi lớp trực tiếp trên lưới lịch</strong> (hiển thị mọi khung giờ thay thế hợp lệ và hỗ trợ <em>Hoàn tác</em> tức thì).</li>
        <li>Tối ưu chuyên sâu cho điện thoại với 3 chế độ xem lịch linh hoạt: <strong>Ngày / 3 ngày / Tuần</strong>.</li>
      </ul>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <h3>Bộ công cụ chiến đấu Giờ G</h3>
      <ul>
        <li><strong>Smart Paste SIS</strong>: dán nguyên bảng từ <code>ctt-sis.hust.edu.vn</code> để khóa nhanh các lớp đã đăng ký thành công.</li>
        <li>Đánh dấu nhanh lớp <strong>cháy slot (hết chỗ)</strong> để loại khỏi tập tìm kiếm và tự xếp lại ngay lập tức.</li>
        <li><strong>Tối ưu lịch đã ĐK</strong>: tìm phương án đẹp hơn chỉ bằng cách đổi 1–2 lớp trên SIS mà vẫn giữ cứng các môn mong muốn.</li>
        <li><strong>Chẩn đoán &amp; Gỡ xung đột thông minh</strong>: tự tìm nguyên nhân trùng lịch và gợi ý nút sửa 1 chạm.</li>
        <li><strong>Checklist săn slot SIS</strong>: tự xếp ưu tiên các lớp dễ đầy (<code>TN</code>, Triết/LLCT, Thể chất) và nhắc thứ tự nhập mã <code>TN</code> trước <code>LT+BT</code>.</li>
      </ul>
    </td>
    <td width="50%" valign="top">
      <h3>Xếp hạng đa tiêu chí &amp; Khoảng cách tòa nhà</h3>
      <ul>
        <li><strong>13 kiểu sắp xếp</strong> tức thì: Đề xuất tối ưu, Ít ngày lên trường, Ngủ nướng, Về sớm, Nghỉ sáng/chiều, Ít chạy tòa…</li>
        <li><strong>6 thanh trượt trọng số</strong> tùy biến: Ít ngày, Tránh Tiết 1, Tránh muộn, Ít giờ trống, <strong>Ít chạy tòa HUST</strong>, Dễ đăng ký.</li>
        <li>Cảnh báo quãng đi bộ giữa các khu/tòa HUST (D, C, B, Tạ Quang Bửu, Thể thao) và tùy chọn nghỉ tối thiểu <strong>15–30 phút</strong> khi chuyển tòa.</li>
      </ul>
    </td>
  </tr>
</table>

> **So sánh, Thống kê & Xuất đa định dạng:** Lưu nhiều phương án dự phòng để đối chiếu qua **bảng chỉ số & 2 lưới lịch mini**; phân tích lớp mở theo CTĐT (`Chuẩn / ELITECH / KSCSDT / SIE`) ở tab **Thống kê lớp mở**; xuất ảnh **PNG 2x Retina**, file **`.ics` đúng từng tuần học** (Apple/Google Calendar), sao lưu cấu hình **JSON**, tự động lưu file Excel trong **IndexedDB** và cài đặt chạy offline như **PWA**.

---

## Giao diện chi tiết

| Checklist săn slot SIS & Thứ tự nhập mã | So sánh phương án & 2 lưới lịch mini |
| :---: | :---: |
| <img src="./assets/feature-1.png" alt="Checklist săn slot SIS ưu tiên TN và Triết học" width="100%"> | <img src="./assets/feature-2.png" alt="So sánh 2 phương án bằng bảng chỉ số và 2 lưới lịch mini" width="100%"> |
| <sub>Tự động gom nhóm lớp dễ hết chỗ lên đầu, đánh dấu thứ tự nhập <code>TN</code> trước <code>LT+BT</code> và theo dõi tiến độ tích đã đăng ký trên SIS.</sub> | <sub>Đối chiếu trực tiếp điểm phù hợp, giờ trống, số buổi Tiết 1 và tô viền xanh các lớp khác biệt trên 2 lưới lịch mini song song.</sub> |

---

## Hướng dẫn sử dụng

1. **Nạp dữ liệu TKB HUST** — Tải file Excel TKB mới nhất từ cổng Đào tạo HUST (ví dụ `TKB20262-FULL.xlsx`) rồi kéo thả trực tiếp vào giao diện web (hoặc bấm **Thử dữ liệu mẫu HUST**). File được phân tích trong Web Worker và tự lưu vào **IndexedDB** để lần sau mở lại không cần nạp lại.
2. **Chọn học phần & Thiết lập ràng buộc** — Chọn hệ đào tạo (`Chuẩn / ELITECH / KSCSDT / SIE`), tìm mã học phần hoặc tạo **Nhóm tự chọn (K/N)**, bật/tắt kèm `TN` hoặc **Bảo lưu TN**, sau đó chạm chọn buổi muốn nghỉ, lịch bận cá nhân và các quy tắc HUST ở tab **Bộ lọc**.
3. **Xếp lịch, Tinh chỉnh & Xuất Giờ G** — Bấm **Xếp thời khóa biểu**, lật nhanh phương án hoặc kéo thả đổi lớp trực tiếp trên lưới. Khi vào Giờ G, mở **Checklist Thông tin lớp** để chép nhanh nhóm mã cần săn trước, khóa các lớp đã ĐK thành công, dùng **Tối ưu** nếu cần đổi 1–2 lớp, rồi xuất **PNG 2x** hoặc **`.ics`** đưa vào lịch cá nhân.

---

## Kiến trúc kỹ thuật

Dự án xây dựng bằng **Vanilla HTML / CSS / JavaScript thuần**, không cần build step, không backend — toàn bộ dữ liệu Excel và lịch học của sinh viên được xử lý hoàn toàn cục bộ trên trình duyệt:

```text
xep-tkb-hust-web/
├── index.html                  # Giao diện chính, sheets & cấu trúc semantic
├── manifest.webmanifest        # Cấu hình cài đặt PWA
├── sw.js                       # Service Worker cache offline
├── vercel.json                 # Cấu hình header & deploy tĩnh trên Vercel
├── icons/                      # Bộ icon thích ứng Light / Dark / Maskable SVG
├── css/                        # Tokens, layout, calendar, responsive & Liquid Glass 3.1
├── js/
│   ├── solver-core.js          # Lõi tách lớp LT/BT/TN, bitmask O(1), đánh giá & BigInt
│   ├── worker-bridge.js        # Cầu nối bất đồng bộ tới Web Workers + fallback
│   ├── calendar.js             # Render lưới lịch desktop & 3 chế độ di động
│   ├── drag-swap.js            # Cơ chế kéo thả đổi lớp trực tiếp trên lịch
│   ├── optimize.js             # Bộ tối ưu lịch đã khóa (đổi 1–2 lớp trên SIS)
│   ├── liquid-ui.js            # Thấu kính SVG Liquid Glass, dropdown & controls
│   ├── modals.js               # Checklist SIS, Inspector, cấu hình lớp đa tầng, OR K/N
│   ├── views.js                # Tab Đã lưu / So sánh lịch mini & Thống kê lớp mở
│   ├── export.js               # Xuất PNG 2x Retina, .ics theo tuần học & sao lưu JSON
│   ├── storage.js              # Lưu trữ tự động IndexedDB & LocalStorage
│   ├── state.js / utils.js / motion.js / demo-data.js / app.js
└── workers/
    ├── excel.worker.js         # Giải mã & chuẩn hóa file Excel TKB HUST off-main-thread
    └── solver.worker.js        # Tìm kiếm phương án & đếm chuẩn tổng BigInt song song
```

### Chạy cục bộ (Local Development)

Vì ứng dụng sử dụng **Web Workers** và **Service Worker**, hãy phục vụ thư mục qua HTTP server cục bộ (không mở trực tiếp qua `file://`):

```bash
# Cách 1: Dùng npx serve (khuyến nghị)
npx serve .

# Cách 2: Dùng Python có sẵn
python -m http.server 8080
```

Hoặc mở bằng tiện ích **Live Server** trong VS Code.

---

## Giấy phép

Phát hành theo giấy phép **MIT License** — xem chi tiết tại file [LICENSE](./LICENSE).
