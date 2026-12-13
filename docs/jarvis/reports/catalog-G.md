# Catalog G · P1-08–11 · PASS

Cùng base và nhánh với [E](catalog-E.md).

- P1-08 · `apps/api/shop-source.ts`, `connectAdapter` trong `apps/api/catalog-sources.ts`, `apps/retailer-portal/connect-view.ts`: shop tự nối adapter đầu tiên, mỗi lỗi kết nối có một câu giải thích. Thay nguồn đang dùng vẫn cần super admin.
- P1-09 · `apps/retailer-adapter/sql/catalog-view.example.sql`, `compose.example.yaml`, [ADAPTER_SETUP.md](../../ADAPTER_SETUP.md).
- P1-10 · `apps/api/{mcp-app,mcp-app-view}.ts`: giá hết hạn không xuất hiện trong câu trả lời MCP, thay bằng "Xem giá tại cửa hàng" có link.
- P1-11 · `tests/catalog-paths.test.ts`: 500 dòng qua adapter, Push và CSV cho cùng catalog và cùng danh sách dòng lỗi, qua hai lượt.

## Kiểm chứng và review

- `pnpm check`, `pnpm contracts:check` đạt. Toàn bộ test **417/417** trong 282 giây (`.cache/catalog-G4.log`), trước sửa nhỏ cuối. Sau đó chạy lại `adapter-connection` 5/5.
- Chạy P1-09 từ đầu trên PostgreSQL 17 nhúng với bảng tự tạo, file SQL mẫu và `main.ts` thật: không token trả 401; có token trả 200, 250 dòng, mỗi trang 100. **Docker, Caddy và HTTPS thật chưa chạy** vì Docker đang tắt.
- Đã xem MCP card, danh sách shop, chi tiết và form adapter trong trình duyệt, ảnh ở `output/playwright/catalog-G/`. `g-mcp.png` chụp trước khi bỏ làm mờ dòng shop có giá hết hạn.
- Reviewer độc lập: vòng 3 FAIL 3 lỗi (adapter hết lượt đọc, một dòng lỗi chặn cả lần nhập đầu, tranh chấp khi lưu lúc nguồn vừa được kích hoạt). Vòng 4 FAIL 1 lỗi (shop cũ có nguồn nháp trống không nối được). Vòng 5 **PASS**. Lỗi nhỏ cuối của vòng 5 (hai nháp cùng địa chỉ) đã sửa kèm test sau review, chưa được review lại.

Nêu rõ: khi cả lần nhập đầu bị từ chối, Portal nói lý do nhưng chưa chỉ ra dòng nào. Adapter 10.000 dòng cần 100 lượt đọc nối tiếp, qua mạng chậm có thể quá 10 giây chờ của Portal. Mapping v2 có thêm bốn trường tùy chọn. Giữ mọi STOP. Tiếp theo Demo v1.
