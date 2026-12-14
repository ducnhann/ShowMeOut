# Catalog Q · P2-07, P2-08, P2-09

Nhánh `catalog-target`, nền `500f055`. Phạm vi là giao diện Retailer Portal. Không thay đổi dữ liệu của shop, hợp đồng UCP hoặc cấu hình triển khai.

| Điều kiện | Bằng chứng |
| --- | --- |
| Mặc định tiếng Việt, chọn được tiếng Anh | `i18n/vi.ts`, `i18n/en.ts`, kiểm tra đệ quy tên khóa, độ dài danh sách và tham số thay thế trong `tests/portal-sign-in-return.test.ts`. Tên sản phẩm, nội dung shop nhập và mã kỹ thuật giữ nguyên |
| Tùy chọn theo trình duyệt | Hai biểu mẫu POST trong một ô VI / EN cạnh logo. Chỉ nhận giá trị và đường dẫn đã cho phép. Kiểm tra Origin, CSRF khi đăng nhập, cookie Secure, HttpOnly và SameSite=Lax. Kiểm thử hai yêu cầu khác ngôn ngữ và đường dẫn trở về sau đăng nhập |
| Theo thiết bị, sáng, tối | CSS `color-scheme` và `light-dark()`. Các cặp màu chữ và nền đã đo có độ tương phản thấp nhất 5,08:1 ở chế độ sáng, 6,77:1 ở chế độ tối và 6,58:1 ở thanh bên |
| Hoạt động không cần JavaScript | Chrome headless trên HTML mẫu cục bộ, 1280 × 820 ở Tổng quan tiếng Việt và 375 × 812 ở đăng ký tiếng Anh. Đã mở menu ở cả hai kích thước và đóng bằng Escape trên mobile. Hành vi lưu và đổi tùy chọn được kiểm thử qua Fastify |

Ảnh kiểm tra trong `.cache/portal-q-review/`. Trình duyệt cần hỗ trợ Popover API và CSS `light-dark()`. Đổi tùy chọn tải lại trang và không giữ dữ liệu biểu mẫu chưa gửi. Chưa kiểm tra trên thiết bị vật lý hoặc demo công khai.

`pnpm check`, `pnpm contracts:check` đạt. Nhóm kiểm tra giao diện và đăng nhập sau khi thu gọn menu đạt 14/14.
Toàn bộ 461/461 test đạt với `node --import tsx --test --test-concurrency=6 --test-timeout=240000 tests/*.test.ts` trong 517 giây. Log cục bộ ở `.cache/q-final.log`. Chưa có lượt review độc lập mới khi tiếp quản P và Q.
