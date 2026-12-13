# Catalog H · P2-01–04 · PASS

Base `02b576d`, nhánh `catalog-target`. Không push, không deploy, không gửi yêu cầu ra ngoài.

- P2-01 · `apps/worker/connectors/file-feed.ts`, `readFeed` trong `apps/api/retailer.ts`, `apps/api/catalog-feed.ts`, [FEED_SETUP.md](../../FEED_SETUP.md): feed CSV hoặc JSON qua HTTPS. Lần đầu dùng chung bước xem trước và xác nhận với file CSV. 304 hoặc cùng thời điểm, cùng nội dung ghi `not_modified` và không gia hạn giá. `Last-Modified` chỉ được tin khi super admin bật cờ cho nguồn còn nháp.
- P2-02 · `migrations/020-sync-runs.sql`, `apps/api/sync-runs.ts`: mỗi lần đọc kết thúc và mỗi file bị từ chối có một dòng, kèm dòng lỗi tải về được.
- P2-03 · `healthRows` trong `apps/api/catalog-sources.ts`, trang Import history và Retailers.
- P2-04 · `watchHealth` trong `apps/worker/scheduler.ts`: mỗi lần chuyển sang `failing`, `expired`, `stale` ghi một dòng log và hiện một thông báo. Không có email.

## Kiểm chứng và review

- `pnpm check`, `pnpm contracts:check` đạt. Toàn bộ test: **431/431** trong 275 giây (`.cache/catalog-H3.log`), sau mọi sửa đổi.
- Đã xem form feed, bản xem trước, lịch sử và trang super admin trong trình duyệt, khổ máy tính và 375 px.
- Reviewer độc lập: vòng 1 FAIL P2-01 và P2-02 (đổi mapping của feed đang chạy có thể gỡ cả catalog; sửa lịch làm quên trạng thái file; token lặp lại dưới dạng escape lọt qua; số dòng lỗi báo thiếu; đổi lịch tắt nguồn nháp của super admin). Vòng 2 **PASS** cả bốn, còn 5 lỗi nhỏ. Bốn lỗi đã sửa sau vòng 2, chưa được review lại.

## Nêu rõ

- `sync_runs` là bảng đầu tiên cho ứng dụng quyền DELETE, khác quy ước REVOKE DELETE của ADR 0011. Policy chỉ cho xóa dòng cũ hơn 90 ngày, và ứng dụng không sửa được dòng nào.
- CSV không bao giờ gỡ sản phẩm vắng mặt. Chỉ JSON có `total` khớp mới thay toàn bộ catalog.
- Feed mặc định mỗi giờ nên giá ẩn ít nhất 45 phút trong mỗi giờ. Feed không có thời điểm xuất sẽ luôn ở trạng thái "Prices out of date".
- Shop dùng CSV, Push hoặc feed mỗi giờ sẽ chuyển sang "Prices out of date" 15 phút sau mỗi lần nhập, nên thông báo và log cảnh báo lặp lại theo từng chu kỳ. Đúng chữ của P2-04. Có nên bớt cảnh báo này cho nguồn không tự cập nhật liên tục là quyết định của nhan.
- Job làm worker chết nhiều lần vẫn được nhận lại không giới hạn, nay hiện thành `worker_lost` và tính vào `failing`.
- Chưa chạy với máy chủ feed thật qua HTTPS và DNS thật.

Giữ mọi STOP. Tiếp theo I (P2-05–06) và phần chuẩn bị tại máy của Demo v2.
