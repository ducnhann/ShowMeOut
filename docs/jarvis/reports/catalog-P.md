# Catalog P · P1-17

Nhánh `catalog-target`, nền `79d84f5`, commit `500f055`.

| Điều kiện | Kết quả kiểm tra |
| --- | --- |
| Shop đang chạy tiếp tục hiển thị, shop mới mặc định ẩn | Migration 022 và bài kiểm tra chạy lại migration trong `tests/shop-visibility.test.ts` |
| Shop chỉ được bật khi đủ điều kiện và đúng số sản phẩm vừa xác nhận | API kiểm tra lại trong khóa của shop. Test từ chối khi còn thiếu dữ liệu, chưa đọc được chính sách hoặc đã đổi số sản phẩm |
| Tạm dừng chỉ ảnh hưởng shop thao tác | Test tìm kiếm, truy vấn sản phẩm, quyền thao tác và CSRF. Quyền mở kênh chung vẫn thuộc quản trị viên hệ thống |

Log có sẵn `.cache/catalog-P2.log` ghi 459/459 đạt. Khi tiếp quản đã chạy lại `pnpm exec tsx --test tests/shop-visibility.test.ts tests/shop-onboarding.test.ts`, đạt 9/9, cùng `pnpm check` và `pnpm contracts:check`.

Đo riêng hàm `assess` sau một lượt làm nóng với 10.000 phân loại hợp lệ, mỗi phân loại thuộc một sản phẩm riêng. Trong 20 lần chạy cục bộ, trung vị 146 ms và p95 180 ms. Chưa tính PostgreSQL, dịch vụ chính sách và mạng. Chưa đo thời gian thực tế của người dùng mới hay chạy migration trên bản triển khai công khai.
