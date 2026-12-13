# Bàn giao catalog Target cho Astra 6.3

[PLAN.md](../../PLAN.md) là nguồn yêu cầu và tiêu chí nghiệm thu. Đây là đề xuất riêng cho Target. Chỉ dùng khi nhan chọn bằng prompt dưới đây. Các dự án khác giữ [workflow Jarvis](WORKFLOW.md).

## Prompt khởi động

```text
Tôi chọn Target batches cho riêng PLAN.md revision 2.3. Dùng docs/jarvis/CATALOG_HANDOFF.md thay quy trình phân công, advisor, báo cáo và tần suất test ở mục 0 khoản 1–5 của plan, CLAUDE.md và Jarvis cho công việc này. Giữ các STOP và kiểm tra độc lập. Bạn là agent triển khai chính. Tôi sẽ mở phiên review độc lập khi cần.

Làm batch A. Đọc mục 0, 1, 2 và Phase 0 trong PLAN.md, đối chiếu code thật. Kiểm tra git status, HEAD và hai tài liệu trước khi sửa. Nếu thiếu tài liệu hoặc gặp thay đổi chồng lấn, báo cụ thể. Viết ADR 0011 với ví dụ lỗi và tiêu chí kiểm chứng. Chỉ sửa tài liệu ở batch A. Dừng để tôi duyệt ADR. Khi kết thúc, trả diff tóm tắt, điều còn chưa chắc, bằng chứng và batch tiếp theo. Không push, deploy, dùng credential thật, tạo lịch chạy hay tự gọi thêm agent.
```

## Cách chạy

- Dùng một checkout sạch đã có bản plan và handoff đúng phiên bản. Nếu hai file còn untracked, mở chat ngay trong checkout chứa chúng hoặc commit riêng đúng hai file trước khi tách worktree. Xác minh bằng `git status --short` và `git rev-parse HEAD`. Không dùng SHA cũ trong bảng Jarvis làm mốc hiện tại.
- Một người sửa code tại một thời điểm. Một batch là đơn vị bàn giao. Các ID trong batch là checklist kỹ thuật. Agent tiếp tục qua các ID đã được giao khi test đạt, dừng tại STOP, phụ thuộc bên ngoài hoặc hết batch. Mỗi batch bắt đầu từ mốc đã nghiệm thu. Tạo commit cục bộ chỉ khi đã được cho phép. Nếu chưa commit, review trên cùng checkout khi agent chính đã dừng, gồm cả file mới.
- Sau mỗi thay đổi hành vi, chạy test tập trung theo PLAN. Khi kết thúc batch code chạy riêng `pnpm check`, `pnpm contracts:check` và `pnpm test`. Kiểm tra UI thật nếu có thay đổi Portal. Với tài liệu, kiểm tra tính nhất quán với code, liên kết và ví dụ lỗi. Các tiêu chí riêng trong từng task vẫn áp dụng. Ghi rõ lỗi sẵn có, test chưa chạy và test cần tài khoản thật.
- Một checkpoint ngắn ở cuối batch hoặc khi bị chặn. Ghi vào `docs/jarvis/reports/catalog-<batch>.md` khi được giao batch, gồm base SHA, ID đã làm, file thay đổi, lệnh và kết quả, AC còn thiếu, STOP, việc tiếp theo. Thông báo SHA cuối nếu có commit. Không sao chép toàn bộ plan. Giữ bản ghi khi đổi chat.
- Mở review độc lập cho A, B, C, D, E, mỗi bản demo và thay đổi liên quan quyền, migration, xóa hoặc dữ liệu ngoài. Có thể gộp review phần giao diện và tài liệu vào review bản demo kế tiếp. Reviewer đọc diff và chạy lại bằng chứng quan trọng. Trả lỗi về agent chính. Chỉ nghiệm thu sau khi sửa và kiểm tra lại. Không dùng kết quả tự đánh giá của agent chính thay review độc lập.

## Các batch theo thứ tự

| Batch | Phạm vi | Bằng chứng chính |
| --- | --- | --- |
| A | P0-01 | ADR 0011 mô tả lần kết nối đầu, chuyển nguồn và rollback. STOP để nhan duyệt. |
| B | P0-02–05 | Super admin tạo nguồn nháp, xác minh, cách ly tenant, không lộ secret. |
| C | P0-06–09 | Worker chạy theo nguồn, chuyển nguồn an toàn, chống job cũ và kiểm tra TTL. |
| D | P0-10–13 | Shop mới từ đăng ký đến tìm kiếm, refresh và health. Production vẫn khóa. |
| E | P1-01–05 | Push API xử lý đúng thứ tự, phục hồi sau lỗi, kiểm tra quyền và replay. |
| F | P1-06–07 | CSV cập nhật một phần, preview cũ bị từ chối, wizard và yêu cầu hỗ trợ. |
| G | P1-08–11 | Adapter tự kết nối, ba đường import tương đương, ẩn giá hết hạn. |
| Demo v1 | D-01–05 | Kiểm tra outbound, secret, backup/restore, ba phương thức. STOP trước deploy. |
| H | P2-01–04 | Feed có và không có timestamp, 304, cảnh báo và lịch sử. |
| I + Demo v2 | P2-05–06, D-04 | Chuyển nguồn từ Portal, kiểm tra lại bốn phương thức. |
| J | P3-00 | Checklist và bằng chứng thật đã che thông tin nhạy cảm. STOP để nhan thao tác. |
| K | P3-01–05 | KiotViet đồng bộ định kỳ, phân trang, quota, tạm ngừng và mở lại. |
| L + Demo v3 | P3-06–08, D-04 | Một shop KiotViet test thật, polling dự phòng, đủ năm phương thức. |

Khi dịch vụ ngoài bị chặn, ghi BLOCKED cho phần đó. Có thể tiếp tục việc local độc lập đã được giao. Không đánh dấu demo công khai đạt bằng fixture. Không tự mở Phase 4, Phase 5 hay S.

## Prompt review độc lập

```text
Review batch <ID> theo PLAN.md 2.3 và docs/jarvis/CATALOG_HANDOFF.md. Chỉ đọc, không sửa. Kiểm tra base, diff và file mới, đối chiếu tiêu chí từng ID, chạy lại test trọng yếu nếu an toàn. Tập trung vào lỗi làm sai dữ liệu, quyền, concurrency và rollback. Nêu file/dòng, cách tái hiện và test còn thiếu. Trả PASS, FAIL hoặc BLOCKED kèm phạm vi thực sự đã kiểm tra. Không tự triển khai batch kế tiếp.
```

## Prompt tiếp tục

```text
Tiếp tục Target batches theo docs/jarvis/CATALOG_HANDOFF.md. Batch <ID> đã được nghiệm thu. Đọc checkpoint gần nhất, kiểm tra HEAD và thay đổi local. Thực hiện batch <ID kế tiếp> trong PLAN.md, tự chạy các kiểm tra và ghi checkpoint. Giữ nguyên mọi STOP. Nếu có chênh lệch ảnh hưởng đến phạm vi, báo trước khi sửa.
```

Sau batch A, ghi rõ quyết định duyệt ADR 0011 khi giao B. Với batch rủi ro cao, tăng mức suy luận nếu công cụ hỗ trợ. Đánh giá hiệu quả qua số lỗi review, thời gian chờ và số lần cần can thiệp sau hai batch đầu.
