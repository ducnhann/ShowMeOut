# Target · Batch A · P0-01 · 2026-12-13

**Đã duyệt kiến trúc. Review độc lập PASS.** Base `a33d1f0416a5132278d7ebffd9a4fd054c3582a7` trên `master`. Theo [PLAN 2.3](../../../PLAN.md) và [Target batches](../CATALOG_HANDOFF.md). Ngày 2026-12-13, nhan duyệt ADR 0011 khi giao Batch B bằng tin nhắn “tốt, tiếp tục batch B”.

Batch A chỉ thêm [ADR 0011](../../adr/0011-catalog-source-registry.md) và checkpoint này. Không sửa code, migration hay tài liệu đã có. Chưa commit. Review trên cùng checkout, gồm cả hai file mới.

## Bằng chứng

- `git rev-parse HEAD` và `git status --short` trước và sau cho cùng HEAD. Ban đầu có ba file untracked là `PLAN.md`, `docs/jarvis/CATALOG_HANDOFF.md` và `docs/SHOPIFY_AGENTIC_CATALOG_RESEARCH.md`. Không có thay đổi chồng lấn.
- Dùng `Get-Content` và `rg -n` đối chiếu [ADR 0006](../../adr/0006-catalog-authority.md), [worker](../../../apps/worker/jobs.ts), [activate](../../../apps/api/catalog.ts), API, migration 001/013/015/016 và các test Phase 0. ADR dòng 15–44 ghi ranh giới quyền và nâng cấp, 45–74 ghi chuyển nguồn và rollback, 75–88 ghi TTL, 90–102 là các ca cần kiểm chứng.
- PowerShell `Test-Path` kiểm tra liên kết tương đối. Kiểm tra bảng Markdown và khoảng trắng trên cả hai file, `git diff --check HEAD` cho file tracked và `git diff --no-index --check` cho từng file mới. Không thấy lỗi. Đây là kiểm tra tài liệu. Chưa chạy `pnpm check`, `pnpm contracts:check`, `pnpm test` hay thử nghiệm với tài khoản thật.

## Quyết định đã duyệt

1. Lưu token catalog đã mã hóa, tạm dừng nguồn cũ tới khi xác minh được danh tính vì DB 016 không lưu origin. Nếu không xác minh được thì phải chuyển nguồn có đối chiếu đầy đủ.
2. Giữ lịch sử revision riêng theo nguồn và biến thể. Chốt snapshot đã duyệt, đổi quyền cùng giao dịch với activation, tăng phiên bản khi nguồn mất quyền hoặc tạm dừng. Quay về nguồn cũ cũng phải xác minh lại.
3. Tính TTL từ quan sát. File không rõ thời điểm không gia hạn giá hay tồn kho.

Reviewer đã đối chiếu ADR với plan, code, migration và kiểm tra 30 liên kết. Không có lỗi chặn B. Batch B (P0-02–05) cần kiểm tra chạy lại migration với dữ liệu cũ, khả năng ghi và đọc sự kiện nguồn trong `platform_events` và tính tương thích giữa chỉ mục job mới với `ON CONFLICT`.
