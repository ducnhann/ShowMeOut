# Catalog I · P2-05, P2-06, P1-19, Demo v2 (phần tại máy) · PASS

Base `3b2cbf9`, nhánh `catalog-target`. Không push, không deploy, không gửi yêu cầu ra ngoài.

- P2-05 · `apps/api/shop-source.ts`, `apps/api/source-approval.ts`, `apps/api/platform-sources.ts`, `apps/retailer-portal/switch-view.ts`: shop tự chuẩn bị nguồn mới, so sánh theo đúng mã phân loại, đồng ý đúng số lượng bị gỡ rồi xác nhận. Nguồn đang dùng vẫn chạy cho tới lúc đó. Vai trò người xác nhận được ghi vào quyết định và worker kiểm tra lại khi kích hoạt. ADR 0011 đã cập nhật.
- P2-06 · `tests/source-migration.test.ts`: giá hết hạn và sản phẩm hết hạn không xuất hiện trong câu trả lời UCP và trong các hàm catalog mà MCP dùng. Chưa chạy qua chính các tool MCP. `SHOPPING_AGENT_RESPONSE_GUIDELINES.md` cấm nói giá cũ như giá hiện tại.
- P1-19 · `apps/retailer-portal/view.ts`: tài khoản chưa được duyệt chỉ thấy Portal access, và mọi trang khác chuyển về đó.
- Demo v2 · `scripts/demo-catalog.ts`, `deploy/Caddyfile`, `compose.demo.yaml`: feed JSON mẫu tại `/demo-feed.json`; kịch bản E và F trong `DEMO_SCRIPT.md`.

## Kiểm chứng và review

- `pnpm check`, `pnpm contracts:check` đạt. Toàn bộ test: **443/443** trong 349 giây (`.cache/catalog-I3.log`), sau mọi sửa đổi.
- Đã xem trang đổi nguồn và trang tài khoản chưa duyệt bằng Chrome, khổ 1280 px và khổ hẹp khoảng 500 px. Chưa xem ở 375 px. Ba thay đổi sau đó chưa xem trong trình duyệt: danh sách bị gỡ dài hơn 10 dòng được thu gọn, và câu chữ của các lỗi so sánh mới.
- Reviewer độc lập: vòng 1 FAIL P2-05 (nguồn rỗng có thể gỡ cả catalog; mã đã gỡ hoặc chuyển sang sản phẩm khác chỉ bị chặn ở worker; bản nháp của super admin hiện ra cho shop; ba lỗi nhỏ). Vòng 2 xác nhận cả sáu lỗi đã sửa, còn một test cũ phải đổi theo; test đó đã sửa sau vòng 2. P2-06, P1-19, phần Demo v2 tại máy và các sửa lỗi nhỏ của batch H đều PASS.

## Nêu rõ

- Đổi từ adapter hoặc feed sang CSV hay Push API vẫn cần ShowMeOut tạm dừng nguồn cũ trước, vì dữ liệu mới phải có thời điểm mới hơn lần đọc cuối.
- Khi shop đang có nguồn chạy, Portal chưa cho chủ shop duyệt cột của nguồn do super admin chuẩn bị. Shop tự đổi nguồn được. Cần thêm liên kết trong Portal nếu super admin muốn làm thay.
- Shop chưa tự đổi được token của adapter đang chạy.
- Chưa chạy: Docker, Caddy/HTTPS, feed thật qua HTTPS, kịch bản E và F trên máy chủ thật. Deploy Demo v2 vẫn là STOP.

Giữ mọi STOP. Tiếp theo M (P1-12).
