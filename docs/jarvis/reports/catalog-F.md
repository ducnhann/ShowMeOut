# Catalog F · P1-06–07 · PASS

Cùng base và nhánh với [E](catalog-E.md).

- P1-06 · `packages/contracts/catalog-file.ts` (đọc CSV), `apps/api/catalog-file.ts`, `migrations/018b-file-uploads.sql`, `apps/retailer-portal/file-view.ts`: tải lên, chọn cột, xem trước, xác nhận đúng danh sách bị gỡ, file không rõ thời điểm xuất không được khẳng định giá.
- P1-07 · `apps/retailer-portal/connect-view.ts`, `apps/api/onboarding.ts`, `migrations/019-onboarding-requests.sql`: hai câu hỏi chọn cách kết nối và yêu cầu hỗ trợ.

## Kiểm chứng và review

- `tests/{catalog-file-format,catalog-file,retailer-file-portal}.test.ts`. Kết quả chung: xem [G](catalog-G.md).
- Đo qua API với dữ liệu mẫu: 5.000 dòng tải lên 197 ms, xem trước 301 ms, xác nhận 394 ms, nhập 14,0 giây, 5.000 sản phẩm chờ duyệt. Cập nhật 50 dòng mất 182 ms và đổi đúng 50 trên 5.000. **Đây là gọi API, không phải một người mới tự làm trong Portal**, nên tiêu chí "dưới 15 phút, không cần giúp" chưa có bằng chứng người dùng.
- Reviewer độc lập vòng 3, 4 và 5 **PASS**. Các lỗi nhỏ đã sửa: ký tự không lưu được, tranh chấp khi mở lại yêu cầu hỗ trợ, lời báo sai cho file UTF-16.
- Ảnh Portal: `output/playwright/catalog-F/`.

Nêu rõ: cùng một file gửi lại ở chế độ khác không cần xác nhận "lần xuất mới", đúng theo chữ của PLAN (nội dung cộng chế độ). Giữ mọi STOP. Tiếp theo [G](catalog-G.md).
