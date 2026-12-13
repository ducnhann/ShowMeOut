# Batch B · P0-02–05 · 2026-12-13

Base `a33d1f0416a5132278d7ebffd9a4fd054c3582a7`. [A](catalog-A.md) đã duyệt. Review B ban đầu FAIL, sau sửa **PASS**. Chưa commit.

- P0-02 thêm `source-secrets.ts` và test AES-GCM, AAD, đổi khóa, dữ liệu bị sửa.
- P0-03 thêm migration 017, cập nhật runner, `catalog.ts` và `jobs.ts` để giữ mapping và job cũ tương thích. PostgreSQL tạm kiểm tra nâng cấp 016, replay sau audit, RLS, cấm DELETE và hai kiểu chống trùng.
- P0-04–05 thêm `catalog-sources.ts`, `platform-sources.ts`, cập nhật admin-gate, server, main, retailer, platform-admin, nhãn audit Portal. API chỉ cho super admin tạo nháp và kiểm tra. PUT có sourceId sửa đúng nguồn. Không có ID thì tạo nháp riêng. Chưa kích hoạt nguồn.
- Reviewer phát hiện job NULL giả shared và draft cũ thiếu origin chặn shop. Đã sửa trigger và PUT, bổ sung test. Reviewer chạy lại 6/6. Playwright Chromium hiển thị “Catalog source” ở trang audit với dữ liệu mẫu.
- `pnpm exec tsx --test` theo nhóm source-secrets, catalog-sources-db, catalog-sources, shop-catalog, shop-live-database, platform-admin, shop-isolation đều qua. `pnpm check`, `pnpm contracts:check` đạt. `pnpm test` 359/359, sau sửa 358/359 do Windows EBUSY khi dọn thư mục test adapter. Chạy lại adapter 3/3 và toàn bộ 359/359. Không dùng tài khoản thật.
- Tiếp theo C, kiểm chứng luồng worker và chuyển nguồn. Chưa có bằng chứng demo công khai.
