# Kiểm tra dự án — 2026-10-10

What this repo does: ShowMeOut nhập catalog từ một retailer HTTP vào PostgreSQL và cung cấp catalog, giỏ hàng khách, voucher và checkout do retailer quản lý qua MCP/UCP. Checkout hiện tạo đơn giả lập, không thu tiền. Phạm vi đánh giá là demo cục bộ với một retailer; không coi đây là hệ thống đã sẵn sàng cho tải production.

Repository: `ShowMeOut/`, commit nền `6725b33`. Working tree sạch trước lần kiểm tra này. Runtime thực tế: Windows, Node 22.14.0, pnpm 11.19.0.

## Dependency và các kiểm tra đã chạy

Đối chiếu import trong 55 file TypeScript thuộc apps/packages/scripts/tests với manifest và module đã cài: không thấy import cục bộ bị thiếu, package chưa khai báo hoặc external import không resolve được. Toàn bộ 12 dependency trực tiếp có mặt và đúng phiên bản khai báo trước khi nâng SDK.

| Kiểm tra | Kết quả sau thay đổi |
|---|---|
| `pnpm install --frozen-lockfile` | Đạt; dependency và lockfile khớp nhau |
| `pnpm check` | Đạt |
| `pnpm contracts:check` | Đạt; hash UCP, fixture checkout và contract projections |
| `pnpm test` | 70 đạt; 0 lỗi, 0 bỏ qua |
| `pnpm demo` | Đạt; retailer HTTP → mapping đã duyệt → PostgreSQL → MCP client |
| `pnpm audit --prod --audit-level high` | Không có lỗ hổng đã biết được registry báo cáo |

Bộ test trước thay đổi cũng đạt 70/70. Các test dùng PostgreSQL thật và HTTP cục bộ, bao gồm ownership, idempotency, kết quả chưa rõ sau mất phản hồi, tenant isolation, checkout confirmation, quotas, shutdown và cold restore. Test/demo tự dừng dịch vụ của mình; database giả lập được giữ dưới `.cache/postgres` theo thiết kế.

## Must fix — đã xử lý

1. **MCP SDK cũ làm bước audit của CI thất bại** — [package.json](../package.json), [.github/workflows/check.yml](../.github/workflows/check.yml).

   **Chức năng:** SDK cung cấp MCP server/client cho API, demo và test.

   **Vấn đề:** SDK 1.30.0 có advisory mức high về OAuth client gửi credential tới authorization server do MCP server lựa chọn. Audit ban đầu trả exit code 1; workflow CI chạy chính lệnh này. Không thấy code dự án dùng SDK `authProvider` hay OAuth client trong nhánh bị ảnh hưởng, nên không kết luận có đường khai thác hiện tại. [Advisory chính thức](https://github.com/advisories/GHSA-6qxp-vccf-f47h).

   **Cách sửa đã áp dụng:** Nâng riêng `@modelcontextprotocol/sdk` lên bản vá tối thiểu, khóa chính xác `1.31.0`, cập nhật lockfile và cài lại. Không đổi major hoặc thêm package mới. Typecheck, contract, toàn bộ test, demo và audit sau nâng đều đạt.

   **Nếu bỏ qua:** CI vẫn thất bại ở bước audit; OAuth client bổ sung sau này có thể dùng phiên bản SDK có lỗi.

## Should fix — nội dung tài liệu

2. **Trạng thái commit trong tài liệu hiện hành đã cũ** — [README.md](../README.md:23), [HANDOFF.md](../HANDOFF.md:35), [CONTRIBUTING.md](../CONTRIBUTING.md:31).

   **Chức năng:** Các file này hướng dẫn onboarding và chỉ ra bước tiếp theo.

   **Vấn đề:** README còn mô tả cleanup là chưa commit và dùng kết quả 68 test. HANDOFF ghi các sửa deadlock/restore/journal chưa commit và yêu cầu commit byte-preservation fix, trong khi cleanup có ở `daf4819`, byte-preservation ở `ff20fdb`, các sửa CI tiếp theo ở `6725b33`. Working tree ban đầu sạch và lần chạy hiện tại đạt 70 test.

   **Cách sửa nhỏ nhất:** Cập nhật trạng thái hiện hành về `6725b33` và kết quả 70 test; giữ các kết quả cũ dưới nhãn lịch sử. Ghi bản nâng dependency của lần này là thay đổi local chưa commit. Chưa sửa các tài liệu gốc trong lượt kiểm tra này.

   **Nếu bỏ qua:** Người mới có thể tìm thay đổi chưa commit không tồn tại hoặc làm lại bước đã hoàn tất. Không ảnh hưởng trực tiếp runtime.

## Nội dung và cấu hình còn thiếu

- M2 chat/UI mua sắm tích hợp, M3 MCP Apps và M4 native sandbox checkout/payment vẫn là kế hoạch; README và HANDOFF đã ghi rõ. Đây là chức năng chưa triển khai, không phải dependency thiếu.
- Không có `.env`. Demo và test không cần file này; các lệnh `dev:*` cần giá trị thực cho tenant, Auth0, HTTPS origins và cấu hình retailer theo [CONTRIBUTING](../CONTRIBUTING.md). Không tạo credential hoặc thay thế placeholder bằng giá trị đoán.
- Đã kiểm tra đường dẫn Markdown trong 43 tài liệu: không thấy đường dẫn file hỏng trong tài liệu hiện hành. Có 86 lượt link cũ trong 13 file `docs/history`; [chính sách archive](history/README.md) giải thích rằng byte gốc được giữ và link sau di chuyển có thể cũ. Không coi đây là lỗi cần sửa.
- Không cần cài thêm TypeScript/PostgreSQL toàn cục cho demo. Docker CLI có trên máy nhưng lượt này không kiểm tra daemon hay chạy stack Docker.

Verdict: Dependency đầy đủ và demo cục bộ đạt các kiểm tra đã chạy; đã xử lý cảnh báo SDK. Nên cập nhật trạng thái tài liệu hiện hành trước lượt bàn giao tiếp theo.

Not checked: Không đọc từng dòng của mọi file; tập trung cấu hình, dependency/import, entry points, auth/session, catalog/import, shared operation core, journal và kết quả test. Chưa xác minh remote Linux CI, browser render thực tế, Claude/MCP Apps, Auth0/Gemini thật, HTTPS deployment, production load hoặc thanh toán thật. Không nâng các package khác, không sửa archive, không commit/push.
