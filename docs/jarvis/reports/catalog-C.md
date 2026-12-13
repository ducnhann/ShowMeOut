# Batch C · P0-06–09 · 2026-12-13

Base `a33d1f0416a5132278d7ebffd9a4fd054c3582a7` trên `master`. [A](catalog-A.md) đã duyệt ADR 0011, [B](catalog-B.md) đã qua review. Khi nối lại phiên, checkout có code và test C dở dang, chưa có checkpoint C. Chưa commit. Review cả file mới và diff cộng dồn A–C trên cùng checkout theo [handoff](../CATALOG_HANDOFF.md) và [PLAN 2.3](../../../PLAN.md).

## Phạm vi và bằng chứng

- **P0-06** · `apps/api/{retailer-admin,server,catalog-sources,catalog}.ts`, `apps/worker/jobs.ts`, `scripts/{live-local,shop-databases}.ts`. Preview theo ID và phiên bản nguồn, mapping gắn shop và nguồn. Sau khi đổi token, preview và lần import mới dùng bản mới. Job cũ dừng với `source_superseded`, kể cả khi nguồn bị tạm dừng trong lúc đọc.
- **P0-07** · `apps/worker/{main,scheduler,jobs}.ts`, `tests/worker-scheduler.test.ts`. Hai tick cạnh tranh chỉ tạo 20 job cho 20 shop có mapping. Một nguồn lỗi chờ thử lại, 19 shop còn lại giữ 38 biến thể còn hạn qua ba chu kỳ. Kiểm tra bỏ qua nguồn tạm dừng, nguồn không có lịch và báo thiếu mapping. Worker mất lease không được đổi kết quả hay trạng thái nguồn.
- **P0-08** · `apps/api/{source-approval,platform-sources,admin-gate,server,catalog}.ts`, `tests/{catalog-source-switch.test,fixtures/catalog-source}.ts`. Xác nhận gắn với snapshot, mapping, phiên bản hai nguồn, generation, người duyệt và danh sách xóa. Hai lần kích hoạt đầu chỉ một lần thành công. Kiểm tra thu hồi quyền, đổi nội dung sau duyệt, đổi cha, giữ moderation, revision riêng khi quay lại, từ chối khôi phục ID đã xóa. Ép lỗi ghi audit sau đổi quyền trong PostgreSQL tạm, đối chiếu rollback và refresh lại nguồn cũ. Giả lập mất phản hồi sau COMMIT, chỉ có một import.
- **P0-09** · `apps/api/{catalog,retailer}.ts`, `apps/retailer-adapter/catalog.ts`, `packages/contracts/catalog.ts`, `docs/RETAILER_CONTRACT.md`, `scripts/migrate.ts` và migration **017b, 017c**. Giữ mốc quan sát qua chuyển nguồn. File không rõ giờ giữ giá và hạn cũ của hàng đã biết, hàng mới ẩn giá. Đổi revision hoặc đảo dòng không gia hạn mô tả. Test `catalog` và `retailer-adapter` kiểm tra thời gian giữa các trang, lệch đồng hồ, dữ liệu cũ 20 phút, quarantine, thiếu giờ push và TTL 7 ngày. Các fixture gọi thẳng `activate` trong integration, retailer, shopping-actions và web-agent-split-checkout đã khai báo thời điểm đọc.

## Kiểm thử local

- `pnpm exec tsx --test tests/catalog-source-switch.test.ts tests/worker-scheduler.test.ts tests/catalog.test.ts` đạt 13/13 sau khi bổ sung các ca trên.
- `pnpm exec tsx --test tests/catalog.test.ts tests/retailer-adapter.test.ts tests/integration.test.ts tests/catalog-sources-db.test.ts` đạt 28/28. Nhóm `tests/catalog*.test.ts tests/worker-scheduler.test.ts tests/shop-*.test.ts tests/platform-admin.test.ts` đạt 23/23 ở lần kiểm tra trước khi mở rộng test. Các nhóm có test trùng nhau.
- `pnpm check` đạt sau khi sửa kiểu union cho fixture full/delta. `pnpm contracts:check` đạt. `pnpm test` đạt **366/366**, không lỗi, không bỏ qua, 136,24 giây. Log local ở `.cache/catalog-C-resume.log`.
- `git diff --check HEAD` và kiểm tra khoảng trắng trên file mới bằng `git diff --no-index --check` không phát hiện lỗi. Bốn liên kết tương đối trong checkpoint đều tồn tại.

## Sửa sau review độc lập lần 1 · FAIL

Reviewer tái hiện hai lỗi trên PostgreSQL tạm. Trước khi sửa, `pnpm exec tsx --test --test-name-pattern "switching CSV sources|a failed fetch" tests/catalog.test.ts tests/worker-scheduler.test.ts` thất bại cả 3 ca mới.

- **P0-09 · High** · `apps/api/catalog.ts` tra hash nội dung không rõ thời điểm theo shop trong tenant và môi trường hiện tại. Bỏ điều kiện cùng nguồn. `tests/catalog.test.ts` dùng hai nguồn CSV và hai mapping khác nhau. Nhập lại cùng nội dung với revision mới sau tám ngày bị từ chối bằng `undated_replay`. Hai biến thể vẫn hết hạn, nguồn cũ giữ quyền và không có import thứ hai.
- **P0-06 · Medium** · `apps/worker/jobs.ts` kiểm tra lại phiên bản và quyền nguồn trong giao dịch ghi lỗi, khóa nguồn trước job và giữ điều kiện lease. `tests/worker-scheduler.test.ts` kiểm tra tạm dừng và đổi cấu hình trong lúc fetch thất bại. Cả hai job kết thúc `dead/source_superseded` sau một lần thử, không ghi đè trạng thái nguồn và không chạy lại khi đã đến hạn.
- Sau sửa, `pnpm exec tsx --test tests/catalog-source-switch.test.ts tests/worker-scheduler.test.ts tests/catalog.test.ts tests/retailer-adapter.test.ts` đạt **19/19**. `pnpm check` và `pnpm contracts:check` đạt. Không đổi migration hay dependency.
- `pnpm test` lần đầu đạt 368/369. Windows báo `EBUSY` khi dọn thư mục PostgreSQL tạm của marketplace. Chạy riêng `pnpm exec tsx --test tests/marketplace.test.ts` đạt 3/3. Chạy lại `pnpm test` đạt **369/369**, không bỏ qua, 130,63 giây. Log local ở `.cache/catalog-C-review1.log` và `.cache/catalog-C-review1-retry.log`.

## Review 2–4 · PASS sau sửa

- Review 2 xác nhận hai lỗi cũ đã hết, phát hiện CSV khác nguồn cùng giờ ghi đè giá. Test mới trong `catalog-source-switch.test.ts` tái hiện trước sửa. `catalog.ts` yêu cầu CSV tiến qua cả mốc shop và nguồn. Cùng giờ giữ giá 150.000, quyền và generation cũ. Muộn hơn 1 ms cho phép chuyển. Full 370/370.
- Review 3 chạy lại 20/20, tái hiện replay live khi đồng hồ nguồn nhanh 90 giây làm tăng TTL. Thêm migration 017d và runner. `retailer.ts`, `source-approval.ts` và `catalog.ts` lưu giờ báo và giờ đã giới hạn khi nhận. Dữ liệu trước 017d chỉ còn giờ đã lưu. Test mới trong `catalog.test.ts` thất bại trước sửa, đạt sau sửa cho cả shop và shared feed.
- Reviewer độc lập lần 4 PASS hành vi, 8/8 và thử riêng replay trước và sau khi đồng hồ bắt kịp. Full `pnpm test` 371/371 (`.cache/catalog-C-review3.log`). Sau khi sửa kiểu nullable TS18047, chạy lại hai test hồi quy 2/2, `pnpm check` và `pnpm contracts:check` đạt.

**C đã qua review. Tiếp tục D theo yêu cầu tự động của nhan.** File và push dùng fixture tại activation. API Push và xác nhận CSV qua Portal thuộc E/F. Không dùng credential thật, không deploy, không push. Production vẫn khóa. Giữ toàn bộ STOP trong PLAN.
