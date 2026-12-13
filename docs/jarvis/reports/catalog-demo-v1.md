# Demo v1 · D-01–05 · chuẩn bị tại máy PASS · deploy BLOCKED (STOP)

Trên nhánh cục bộ `catalog-target`, sau [G](catalog-G.md). Chưa deploy, chưa push, không dùng credential thật.

- D-01 · `allowsLoopback` trong `apps/api/retailer.ts`, dùng ở worker, API và `retailer-admin.ts`. `TRUSTED_SOURCE_HOSTS` chỉ nhận `127.0.0.1:port` chính xác và chỉ áp dụng cho feed và retailer của người triển khai. `.env.example` đổi `ALLOW_LOCAL_SOURCES=false`. **File `.env` cũ chạy `pnpm dev:api` hoặc `dev:worker` cần thêm `TRUSTED_SOURCE_HOSTS=127.0.0.1:3101`.** `pnpm dev:live` không đổi.
- D-02 · `scripts/init-demo-env.sh` sinh bí mật, quyền 600, không in giá trị. `scripts/migrate.ts` nhận mật khẩu role riêng.
- D-03 · `compose.demo.yaml`, `deploy/Caddyfile`, `scripts/{deploy,backup,restore}-demo.sh`, [DEPLOY_DEMO.md](../../DEPLOY_DEMO.md).
- D-04 · `scripts/demo-{catalog,shop,push}.ts`, phần Demo v1 trong [DEMO_SCRIPT.md](../../DEMO_SCRIPT.md).
- D-05 · `scripts/verify-restore.ts`, kiểm tra bằng bản sao lạnh của database. **Chỉ đạt một phần: chưa chạy `pg_dump` và `pg_restore` thật.**
- Kèm theo: lần Push đầu không có dòng hợp lệ nào bị từ chối `no_valid_rows`, như CSV và adapter.

## Kiểm chứng và review

- `pnpm exec tsx --test tests/*.test.ts` **420/420** trong 271 giây (`.cache/catalog-V1.log`), trước các sửa theo review. Sau đó chạy lại `ingest`, `demo`, `catalog` 17/17 và `pnpm check`.
- `tests/demo.test.ts`: ba shop mẫu nối qua adapter, CSV, Push với PostgreSQL thật, cập nhật giá, duyệt, tìm ra cả ba, giá hết hạn bị ẩn, rồi khôi phục và kiểm tra.
- Chạy thật tại máy sáu tiến trình với biến môi trường lấy từ `docker compose config`: feed chung nhập 705 phân loại qua địa chỉ được phép, `/health` 200, host lạ 403, adapter và feed không token 401. UCP tắt trong lần chạy này vì cần tên miền công khai.
- Reviewer độc lập chỉ đọc: vòng 1 FAIL D-03 và D-05 (lệnh khôi phục, thiếu file CSV mẫu trong image). Vòng 2 **PASS** cả năm. Bảy góp ý nhỏ của vòng 2 đã sửa, chưa review lại.

## Chưa chạy

Docker (build image, arm64, Caddy, chứng chỉ, khởi động lại, rollback), `pg_dump`/`pg_restore`, Auth0, DNS, và việc máy chủ tự gọi tên miền của chính nó. Danh sách kiểm tra cho lần chạy thật đầu tiên ở mục 5 của DEPLOY_DEMO.

**STOP:** nhan quyết định máy chủ, tên miền hoặc tunnel, Auth0 và lệnh deploy. Việc tại máy không phụ thuộc deploy tiếp tục với H, P2-01–04.
