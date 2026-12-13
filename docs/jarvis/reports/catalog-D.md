# Catalog D · P0-10–13 · PASS

Base `a33d1f0416a5132278d7ebffd9a4fd054c3582a7` trên master, diff cộng dồn và file mới cùng checkout, không commit. [C](catalog-C.md) đã qua review. Theo yêu cầu nhan, tự gọi reviewer chỉ đọc và tiếp tục sau PASS.

- P0-10 · `apps/api/{catalog-sources,shops,retailer-admin,admin-gate,server}.ts` trả health theo shop, phân quyền và truy vấn gộp cho danh sách. `apps/retailer-portal/{imports-view,platform-view,server,view}.ts` hiển thị đồng bộ và hạn offer. Đã xem Chrome local với dữ liệu mẫu, ảnh ở `output/playwright/catalog-D/{imports,platform}.png`.
- P0-11 · `scripts/{live-local,local-postgres,shop-databases}.ts`, registry, `platform-sources.ts`, `apps/worker/jobs.ts` gắn nguồn demo khi duyệt và restart, giữ mapping, khóa dev riêng khi thiếu cấu hình. Kiểm tra persistence, reset và restart bằng PostgreSQL tạm.
- P0-12 · `apps/api/{production-gate,main}.ts`, `apps/worker/main.ts`, `.env.example` và `tests/server.test.ts` chặn cả hai tiến trình production và báo đủ điều kiện thiếu.
- P0-13 · `tests/catalog-source-registry.test.ts`, `tests/fixtures/catalog-source.ts` dùng adapter giả lập với PostgreSQL thật, đăng ký → mapping → verify → import → duyệt → search → refresh và kiểm tra health. Cập nhật `CONTRIBUTING.md` và `docs/PORTAL_GUIDE.md`.

## Kiểm chứng và review

- `pnpm exec tsx --test` theo nhóm registry / shop-isolation / retailer-imports 8/8, registry / shop-live-database / live-persistence / shop-registry 7/7, server 4/4. `pnpm test` lần đầu 373/374 do Windows EBUSY khi dọn DB guest-shopping. Thêm retry có giới hạn cho đúng lệnh dọn, giữ mọi assertion.
- Reviewer độc lập lần 1 FAIL. Sửa bootstrap chỉ claim job shared đã enqueue, job shop cũ kết thúc riêng. Khôi phục quyền đọc shared loopback cho worker standalone qua opt-in. **File .env cũ chạy worker standalone với 127.0.0.1 cần ALLOW_LOCAL_SOURCES=true**. Không cấp ngoại lệ cho nguồn nhập ở Portal. `pnpm dev:live` vẫn tự quản lý nguồn demo.
- Sau sửa, nhóm shop-live-database / guest-shopping / server / worker-scheduler đạt 21/21. Thêm test chạy worker thật bật và tắt loopback, shop-live-database đạt 3/3. `pnpm check`, `pnpm contracts:check`, `git diff --check HEAD` đạt. `pnpm test` **375/375** trong 144,86 giây, log local `.cache/catalog-D-retry.log`. Reviewer độc lập lần 2 PASS, kiểm tra lại 7/7 gồm hai hồi quy và scheduler 20 shop.

Không đăng nhập Auth0 thật hay chạy tunnel, không gửi dữ liệu ra ngoài. Giữ mọi STOP, production khóa. Tiếp theo E, P1-01–05.
