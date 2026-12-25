# Việc còn lại

Gom từ các kế hoạch và bản audit cũ khi dọn tài liệu (25/12/2026). Bản đầy đủ nằm trong lịch sử Git.

## Đã xem code, vẫn còn

- Web agent chỉ hiện thẻ sản phẩm của lượt tìm mới nhất (`apps/demo-client/shopping-view.ts`).
- Giỏ đang sửa dở mà bấm Đặt hàng thì phải bấm lần thứ hai.
- Superadmin bấm Duyệt sản phẩm hoặc đổi trạng thái shop vẫn phải gõ lý do (`apps/retailer-portal/platform-view.ts`).
- Danh sách sản phẩm của superadmin chỉ hiện 200 dòng đầu, chưa phân trang.
- Bản xem trước khi ghép cột lấy 100 dòng, yêu cầu cũ là 20 (`apps/api/retailer-admin.ts`).
- Haravan và KiotViet chưa có connector. Kế hoạch cũ để Haravan làm thử trước (hoặc Shopify dev store), chỉ đọc catalog, cần người tạo tài khoản đối tác.

## Chưa kiểm lại

Mã trong ngoặc là mã của bản audit UX ngày 14/12/2026.

- Giữ vị trí cuộn và focus sau mỗi thao tác ở trang Kết nối; lỗi Overview `portal_request_failed` sau khi đăng nhập.
- Trang phụ thuộc API phụ bị lỗi thì cả trang thành trang lỗi (R2); trang lỗi chung giữ đúng menu và đường quay lại (S1).
- Chữ và trạng thái chờ ở Portal (R4, R13), hai thanh tiến độ (R6), thuật ngữ Push/adapter (R7), cảnh báo giá 15 phút ngay trên thẻ CSV (R8), khai giờ xuất file (R9), ví dụ cho cột ghép (R10), mã lỗi thô (R11, R12, S8).
- Đơn hàng thiếu chi tiết món và cột shop thừa (R14), trang Nhân viên hiện mã Auth0 (R17), điền sẵn form hỗ trợ (R19).
- Hộp việc chờ duyệt cho superadmin (S3, S6), xác nhận trước khi khóa shop (S4), tách tình trạng shop khỏi nguồn đơn (S7).
- Người mua: nhãn tình trạng hàng và độ mới của giá (B5), lỗi đọc giỏ và thao tác chưa rõ kết quả (B6, B7), lời nhắn ở trang sau khi đặt đơn (B8), gợi ý khi không tìm thấy (B10).

## Demo bốn shop: chưa nghiệm thu

- Kiểm tra trước khi chạy: Auth0, quyền superadmin, worker, HTTPS, tìm được sản phẩm đặc trưng của từng shop.
- Dừng giữa phiên `all` rồi chạy lại phải tiếp tục đúng.
- Mỗi shop 30–50 sản phẩm, có ảnh được phép dùng, hàng còn và hết.
- Kiểm tra tìm kiếm tiếng Việt, ảnh, giỏ và trang xác nhận trên máy tính và điện thoại.
- Voucher theo shop, tách đơn, thử lại không nhân đôi, giá đổi phải báo trước khi xác nhận.
- Chạy trọn phiên `all` và cả bốn lệnh diễn riêng, rồi ma trận CSV / Push / Adapter / Feed.

## Kiểm chứng bên ngoài

Auth0 thật và Claude thật, chạy Docker từ máy mới, hosting HTTPS ổn định, CI từ xa.
