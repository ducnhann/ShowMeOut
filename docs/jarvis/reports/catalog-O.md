# Catalog O · P1-13, P1-14 · PASS

Base `5c3422d`, nhánh `catalog-target`. Không push, không deploy, không gửi yêu cầu ra ngoài. Migration mới: `021-shop-profile.sql` (chỉ thêm cột, chạy lại được).

- P1-13 · Form đăng ký shop bằng tiếng Việt: website, ngành hàng, số sản phẩm, mã số thuế. Để trống mã shop thì hệ thống tạo từ tên. Form lỗi hiện lại ngay, giữ nguyên những gì đã gõ, lỗi nằm cạnh từng ô. Trang chờ duyệt hiện thông tin đã gửi và file CSV mẫu. Điều khoản cho shop ở `/terms`, có số phiên bản; chủ shop đồng ý lại khi có bản mới. Super admin thấy hồ sơ shop trong New shops.
- P1-14 · Thanh 7 bước, tính từ tình trạng thật ở mỗi lần mở trang. Không đọc được thì ghi "?", không ghi là xong. Trang Tổng quan và Chính sách viết bằng tiếng Việt.
- Câu trong đặc tả "AI dùng nội dung này để trả lời khách về giao hàng và đổi trả" là sai với hệ thống: trong khung chat, AI trả lời theo điều khoản chung của ShowMeOut; chính sách của shop hiện ở trang thanh toán. Đã viết lại câu này trên trang và trong đặc tả.

## Kiểm chứng và review

- `pnpm check`, `pnpm contracts:check` đạt. Toàn bộ test: **455/455** (`.cache/catalog-O2.log`). Sau lần đó có sửa nhỏ ở đăng ký và trang nhân viên; đã chạy lại 38 test liên quan, đạt, chưa chạy lại toàn bộ.
- Đã xem bằng Chrome ở 1280 px: form có lỗi, chờ duyệt, Retailers, Tổng quan, Chính sách (khi chưa thiết lập); form đăng ký ở 500 px. Chưa xem trang dành cho nhân viên và form Chính sách có nội dung.
- Reviewer độc lập: vòng 1 P1-13 PASS, P1-14 FAIL (một test còn chờ câu tiếng Anh) cùng các lỗi nhỏ: hai người đăng ký cùng tên một lúc có thể gặp lỗi 500, trang lẫn thông tin khi người bị từ chối xin vào shop khác, trang phải chờ 5 giây khi dịch vụ chính sách treo. Vòng 2 PASS cả hai. Các lỗi nhỏ của vòng 2 đã sửa, trừ một: chưa có test cho giới hạn chờ 1,5 giây của thanh bước.

## Nêu rõ

- Điều khoản có bản mới nên mọi shop đang có phải đồng ý lại ở trang Kiểm tra & xem thử. Hiện chưa chặn gì; từ P1-17 chỉ shop đăng ký mới mới bị chặn khi bật kênh.
- Shop đăng ký trước đây chưa bổ sung được website. Trang chỉ hiện cảnh báo.
- Điều khoản có câu shop tạm dừng hiển thị được; nút này có ở P1-17.
- Thanh bên, Catalog connection và các trang còn lại vẫn là tiếng Anh cho tới P2-07.

Giữ mọi STOP. Tiếp theo P (P1-17).
