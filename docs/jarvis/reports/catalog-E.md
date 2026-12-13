# Catalog E · P1-01–05 · PASS

Base `a33d1f0416a5132278d7ebffd9a4fd054c3582a7`. Mã của A đến G nằm trên nhánh cục bộ `catalog-target` theo yêu cầu nhan, không push. [D](catalog-D.md) đã PASS.

- P1-01 · [ADR 0012](../../adr/0012-staged-ingestion.md) cho luồng nhập theo giai đoạn của CSV và Push API.
- P1-02 · `migrations/018-ingestion.sql` thêm khóa Push, snapshot và từng phần, có RLS bắt buộc và không có quyền DELETE.
- P1-03 · `apps/worker/staged.ts`, `apps/worker/jobs.ts` xử lý revision theo thứ tự, chặn, thử lại, bỏ qua và yêu cầu bản đầy đủ mới.
- P1-04 · `apps/api/ingest.ts`, [INGESTION_API.md](../../INGESTION_API.md).
- P1-05 · `apps/api/ingest-admin.ts`, `apps/retailer-portal/push-view.ts`. Khóa hiện đúng một lần, database chỉ giữ hash.

## Kiểm chứng và review

- `tests/{ingest,ingest-ordering,ingest-recovery,retailer-push-portal}.test.ts` chạy với PostgreSQL thật. Toàn bộ test, `pnpm check` và `pnpm contracts:check`: xem [G](catalog-G.md).
- Reviewer độc lập chỉ đọc. Vòng 3 FAIL vì thu hồi quyền nhân viên phải chờ hết lượt nhập của shop và giữ kết nối database. Đã sửa bằng giới hạn chờ khóa 2 giây, trả `503 shop_busy`. Vòng 4 và 5 **PASS**. Trong lúc kích hoạt 10.000 dòng (22,5 giây), sáu quyết định về nhân viên trả 503 sau 2,0 đến 4,1 giây và `/ready` vẫn trả 200.
- Ảnh Portal: `output/playwright/catalog-E/`.

Nêu rõ: chưa thử surrogate lẻ trên các route ghi của `/ucp`. Gửi phần tải lên rất chậm vẫn giữ kết nối HTTP tới khi hết hạn. Giữ mọi STOP. Tiếp theo [F](catalog-F.md).
