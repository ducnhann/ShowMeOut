# Retailer demo mới (tenant thứ hai)

Một retailer hoàn toàn mới để demo từ đầu: TENANT_ID riêng, database riêng, catalog trống, kênh AI tắt. Retailer nguồn (mock retailer) vẫn có sẵn sản phẩm để operator kết nối và import.

## Cách hoạt động

- `pnpm dev:live:demo-tenant` nạp `.env` rồi `.env.demo-tenant`. File sau ghi đè file trước, nên chỉ đổi `TENANT_ID`, thư mục dữ liệu và chế độ catalog trống. Auth0, tunnel ngrok và Gemini giữ nguyên như trong `.env`.
- Dữ liệu nằm ở `.cache/live-demo-tenant`, tách khỏi stack chính ở `.cache/live`. Lệnh `--reset` chỉ xoá thư mục của tenant demo. Script không cho `LIVE_DATA_DIR` nằm ngoài `.cache` hoặc trùng `.cache/live`.
- `LIVE_EMPTY_CATALOG=1`: khi khởi động không tự duyệt mapping và không tự import. Khi operator bấm Import trong portal, job được chạy trong vòng vài giây.
- Một API process chỉ chạy một tenant, và các cổng 3100/3101/3201 là cố định. Vì vậy tenant demo **chạy thay** stack chính chứ không chạy song song: dừng stack chính trước, giữ nguyên các tunnel.

## Chuẩn bị (một lần)

1. Copy `.env.demo-tenant.example` thành `.env.demo-tenant` (file này bị git bỏ qua) và điền một UUID mới vào `TENANT_ID`. Trên máy Nhím, file này đã được tạo sẵn với một UUID mới.
2. Đăng nhập operator: đặt `AUTH_SUPER_ADMIN_SUBJECTS` trong `.env` (hoặc `.env.demo-tenant`) là tài khoản Auth0 của bạn. Tài khoản đó được tạo sẵn ở trạng thái đã duyệt và có quyền duyệt người khác.
3. Thêm người dùng mới mà không cần vào Auth0 Dashboard: họ đăng nhập portal bằng tài khoản Auth0 của họ, portal đưa tới trang **Portal access** để gửi yêu cầu, super admin mở trang đó bấm Approve. Thu hồi bằng Revoke, có hiệu lực ngay ở request kế tiếp. Lưu ý: tài khoản Auth0 mới chỉ tự đăng ký được nếu connection trong Auth0 đang bật Sign up; nếu tắt, phải tạo user trong Auth0 Dashboard trước (chỉ bước tạo tài khoản, còn quyền thì duyệt trong portal).

## Khởi động

1. Dừng stack chính (`pnpm dev:live`) và web agent nếu đang chạy (Ctrl+C).
2. Bật các tunnel ngrok như thường lệ (API 3100, retailer 3101, portal 3201, web agent 3200).
3. Chạy stack của tenant demo:

```bash
pnpm dev:live:demo-tenant
```

   Dòng đầu tiên in ra `Retailer tenant <uuid> ... catalog starts empty`, dùng để kiểm tra đang chạy đúng tenant.
4. Web agent (cửa sổ khác), dùng journal riêng nên không lẫn hội thoại cũ:

```bash
pnpm dev:ucp-client:demo-tenant
```

Muốn làm lại demo từ đầu (xoá toàn bộ dữ liệu của tenant demo, không đụng tới stack chính):

```bash
pnpm dev:live:demo-tenant:reset
```

## Luồng demo

1. Mở `PORTAL_ORIGIN` và đăng nhập bằng tài khoản Auth0 operator. Trang Overview có mục **Getting started** liệt kê đủ 5 bước dưới đây và đánh dấu bước đang tới.
2. Trang Catalog: xem nguồn catalog đã kết nối và bấm Preview để xem dữ liệu nguồn.
3. Chỉnh mapping, Preview lại, bấm Approve.
4. Bấm Import. Vài giây sau, trang Catalog hiện số sản phẩm đã nhận và số bị quarantine.
5. Trang Channels: bật `web_agent` và/hoặc `claude`. Lúc đầu cả hai đều tắt, nên web agent chưa bán được gì cho tới bước này.
6. Mở web agent, tìm sản phẩm, thêm vào giỏ, checkout trên trang của retailer.
7. Quay lại portal và xem đơn hàng ở trang Orders và Sales.

Sau khi demo xong, dừng stack demo và chạy lại `pnpm dev:live` để quay về retailer chính. Dữ liệu của cả hai được giữ riêng.
