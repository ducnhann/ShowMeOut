# Catalog N · P1-15, P1-16, P1-18 · PASS

Base `956430e`, nhánh `catalog-target`. Không push, không deploy, không gửi yêu cầu ra ngoài. Không có migration mới.

- P1-15 · `packages/contracts/readiness.ts`, `apps/api/readiness.ts`, `apps/retailer-portal/readiness-view.ts`: trang "Kiểm tra & xem thử" cho shop (việc bắt buộc, việc nên xem lại, điểm chất lượng, CSV cần sửa) và bảng mức sẵn sàng cho super admin. Không đọc được chính sách thì ghi "Chưa kiểm tra được", không ghi là thiếu.
- P1-16 · "Xem thử như AI": dùng đúng hàm tìm kiếm của kênh AI, chỉ trên sản phẩm của shop, không gọi mô hình AI. Sản phẩm chờ duyệt có nhãn; giá hết hạn không hiện. Giới hạn 20 lần mỗi phút.
- P1-18 · "Duyệt tất cả sản phẩm đạt chuẩn": chọn shop, xem mọi phân loại trong danh sách, rồi duyệt đúng danh sách đó. Nội dung đổi sau khi xem thì phải xem lại. Mỗi lượt tối đa 200 sản phẩm và 1.000 phân loại. Sản phẩm hơn 100 phân loại duyệt tay. Mỗi quyết định có trong nhật ký.
- Tốc độ · `apps/api/platform-admin.ts`: điều kiện hiển thị sản phẩm (`VISIBLE_OFFER`) giữ nguyên nghĩa nhưng viết lại. Với 10.000 phân loại đang chờ duyệt, tìm kiếm của người mua từ 2,4 giây còn khoảng 10 ms, danh sách duyệt từ 6,2 giây còn 25 ms.
- `apps/retailer-portal/i18n/vi.ts`: nơi đặt câu chữ tiếng Việt, dùng tiếp cho P1-14 và P2-08.

## Kiểm chứng và review

- `pnpm check`, `pnpm contracts:check` đạt. Toàn bộ test: **449/449** (`.cache/catalog-N3.log`). Sau lần chạy đó chỉ đổi thời gian giữ kết quả của bảng mức sẵn sàng; đã chạy lại ba file test liên quan.
- Đã xem bốn trang bằng Chrome, khổ 1280 px, và trang của shop ở khổ khoảng 500 px. Chưa xem ở 375 px. Cột mã phân loại và mô tả trong danh sách duyệt được thêm sau đó, chưa xem trong trình duyệt.
- Reviewer độc lập: vòng 1 FAIL (từ hạn chế bỏ sót tên chung của sản phẩm, chỉ hiện phân loại đầu, bảng super admin quá chậm khi dịch vụ chính sách treo, năm lỗi nhỏ). Vòng 2 FAIL P1-18 (mô tả và chất liệu chưa hiện trong danh sách duyệt; ảnh có `HTTPS://` viết hoa không hiện link). Vòng 3 PASS cả ba.

## Nêu rõ

- Chuẩn duyệt hàng loạt chỉ là bộ lọc từ khóa và dữ liệu. Nó không nhìn vào ảnh. Người duyệt vẫn phải mở ảnh. Vài cách viết còn lọt, ví dụ "Thuốc- lá".
- Bảng duyệt tay cũ vẫn không hiện mô tả sản phẩm.
- Shop chưa khai được website (chờ P1-13), nên chưa đối chiếu được link sản phẩm. Khi bản điều khoản đổi, shop chưa có chỗ đồng ý lại cho tới P1-13.
- Ảnh trong "Xem thử" là link, vì Portal không tải ảnh từ bên ngoài.
- Bảng mức sẵn sàng của super admin có thể chậm hơn thực tế tối đa 60 giây.

Giữ mọi STOP. Tiếp theo O (P1-13, P1-14).
