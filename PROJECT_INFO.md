# ShowMeOut — Thông tin dự án

> Tài liệu tổng hợp để người mới (hoặc chính nhóm sau này) nắm nhanh dự án. Cập nhật: 2026-10-15.
> Nguồn chi tiết và cập nhật nhất vẫn là `HANDOFF.md` và thư mục `docs/`; file này chỉ là bản tóm lược.

## 1. Dự án là gì

**ShowMeOut** là đồ án 2: một hệ thống giúp người dùng đi xuyên suốt hành trình mua sắm với trợ lý AI, từ tìm sản phẩm, chọn size/màu/nhà bán, bỏ vào giỏ, áp mã giảm giá, cho tới chuyển sang trang thanh toán của retailer và xem trạng thái đơn.

Ý tưởng cốt lõi: **một retailer độc lập** (ở đây là cửa hàng giả lập) được nối vào các AI shopping platform thông qua hai giao thức, dùng chung một lõi thương mại:

| Giao thức | Dùng cho | Ghi chú |
|---|---|---|
| **MCP** (Model Context Protocol) | Claude (web/desktop) | Có thêm **MCP Apps view**: giao diện thẻ sản phẩm / giỏ hàng hiện ngay trong khung chat |
| **UCP** (Universal Commerce Protocol, bản ghim 2026-08-25) | Nền tảng mua sắm AI khác | REST, đàm phán phiên bản; adapter tách riêng với MCP |

Hai adapter **không phụ thuộc nhau**; cả hai gọi chung lõi: catalog, phiên khách (guest), giỏ hàng, thao tác có idempotency, và adapter HTTP tới retailer.

**Phạm vi an toàn:** đây là demo tổng hợp. Hoàn tất thanh toán nghĩa là *đã đặt một đơn giả lập, không thu tiền*. Không có ô nhập số thẻ, không bắt chước Shop Pay hay thương hiệu thật. Chưa tuyên bố sẵn sàng production.

## 2. Kiến trúc

```
Claude / nền tảng UCP
   │  MCP (/mcp)            │  UCP (/ucp/*)
   ▼                        ▼
 apps/api  ── lõi thương mại dùng chung (catalog, phiên khách, thao tác, quyền sở hữu)
   │                                   │
   │ PostgreSQL (catalog, journal)     │ HTTP có xác thực
   ▼                                   ▼
 apps/worker (nhập catalog)       apps/mock-retailer (giá, tồn kho, giỏ, checkout, đơn)
```

Nguyên tắc xuyên suốt:
- **Retailer là nguồn sự thật** về giá, tồn kho, tổng tiền, khuyến mãi và đơn hàng. Catalog chỉ là bản chụp (snapshot), được retailer kiểm lại khi thao tác.
- **Khách vãng lai (guest)** mua qua `shoppingSession`: một mã bí mật do client giữ. Mỗi phiên có đúng **một giỏ**.
- Thao tác thay đổi giỏ đi qua `prepare_mutation` → `execute_mutation` với idempotency bền vững; kết quả không rõ được **khôi phục bằng tra cứu** (`recover_mutation`), không gửi lại.
- Bảo mật nhiều lớp: RLS bắt buộc trong DB, chống CSRF, hạn mức yêu cầu, công tắc tắt khẩn cấp cho operator. Auth0 chỉ bảo vệ khu vực operator (`/admin`), người mua không cần tài khoản.

## 3. Công nghệ

TypeScript · Node 22.14–24 · pnpm 11.19.0 · Fastify 5 · PostgreSQL (embedded-postgres cho local/test) · `@modelcontextprotocol/sdk` 1.31.0 · zod 4 · ajv · jose · tsx · TypeScript 7.

## 4. Cấu trúc thư mục

| Đường dẫn | Nội dung |
|---|---|
| `apps/api` | API chính: MCP server, UCP routes, admin, `mcp-app-view.ts` (giao diện MCP Apps), `mcp-app.ts` (schema/builder cho view) |
| `apps/mock-retailer` | Retailer giả lập: đơn hàng, khuyến mãi, trang checkout do retailer lưu trữ |
| `apps/worker` | Job nhập catalog từ retailer theo mapping đã duyệt |
| `apps/demo-client` | Client demo UCP, agent, journal phía client |
| `packages/contracts` | Hợp đồng dùng chung: catalog, search, product-art, fixture retailer, lỗi, bản ghim UCP |
| `migrations` | SQL cho catalog, retailer, khách, khuyến mãi, kiểm soát thương mại |
| `scripts` | `live-claude.ts`, `live-local.ts`, `view-playground.ts`, migrate, bootstrap, demo, kiểm tra hợp đồng |
| `tests` | Bộ test (catalog, marketplace, guest-shopping, mcp-app-view, mcp-single-cart, search-match, retailer, ucp-*, release...) |
| `docs` | Kế hoạch, ADR (9 quyết định), runbook, hướng dẫn nghiệm thu Claude, ghi chú UI |

## 5. Tính năng đã có

**Catalog và tìm kiếm**
- Nhập catalog từ retailer qua mapping đã duyệt, lưu PostgreSQL.
- Tìm theo **đầu từ** (word-start): "áo" chỉ ra sản phẩm áo, không còn ra mọi hàng của "Tiệm Áo Phố" nữa. Quy tắc nằm ở `packages/contracts/search.ts`, dùng chung cho MCP và UCP. Tên nhà bán không phải chữ để tìm.
- `search_products` nhận tối đa 5 câu tìm trong một lần (kết quả gom nhóm).

**Dữ liệu chợ giả lập**
- 2–3 nhà bán cho mỗi sản phẩm (ShowMeOut Official, Tiệm Áo Phố, Kho Thời Trang 24h), size/màu rõ ràng, ước tính giao hàng, ảnh minh họa SVG do retailer phát công khai.
- Khuyến mãi tự động phía retailer: combo áo + quần giảm 50.000 ₫/bộ, mua từ 2 đôi vớ giảm 10% tiền vớ; mã `SAVE10` chạy sau combo; `SALE10` bị từ chối. Phí giao chưa nằm trong tổng.

**Mua sắm cho khách**
- Giỏ riêng tư theo phiên, mã giảm giá, checkout do retailer lưu trữ (form khách hoặc tài khoản retailer), bước xác nhận rõ ràng, một đơn giả lập, kiểm tra trạng thái bằng polling có xác thực.
- Một phiên chỉ một giỏ: tạo giỏ thứ hai bị từ chối bằng `active_cart_exists`.

## 6. Giao diện MCP Apps (view trong khung chat)

Một file HTML tự chứa, đăng ký ở `ui://showmeout/shop.html` (`text/html;profile=mcp-app`), theo MCP Apps 2026-01-26. CSP: `connectDomains` rỗng, `resourceDomains` chỉ gồm origin ảnh https lấy từ catalog.

**Các màn:** trang Cửa hàng (ô tìm kiếm + lối tắt Áo/Quần/Váy/Vớ/Mũ/Túi), danh sách thẻ sản phẩm có viền (vuốt ngang), chi tiết sản phẩm, giỏ hàng gom theo nhà bán, thanh toán, "Đặt đơn thành công", lỗi và trạng thái trống. **Mọi màn đều có nút "Quay lại cửa hàng".**

**Màn chi tiết:** ảnh sản phẩm hiện trọn (vuông, canh giữa, tối đa 340 px); bấm vào ảnh mở **cửa sổ xem ảnh lớn** ngay trong khung (đóng bằng *Đóng*, Esc hoặc bấm nền tối); chọn màu bằng ảnh nhỏ, chọn size bằng nút chữ, chọn nhà bán theo từng dòng, bộ đếm số lượng, **Thêm vào giỏ** và **Mua ngay**.

**Ba loại sự kiện** (tất cả trao đổi với host đi qua lớp `events`):
| Loại | Tác dụng |
|---|---|
| `notification` | Chỉ đổi trạng thái cục bộ (chọn size, nhà bán, số lượng, mở/đóng ảnh lớn); không gửi gì ra ngoài |
| `tool_call` | Nhờ host chạy một tool MCP (`tools/call`) |
| `prompt` | Nhờ host gửi một tin nhắn thay người mua (`ui/message`) |

**Một khung duy nhất:** mỗi lần Claude gọi tool sẽ tạo thêm một thẻ mới trong chat (không tránh được), nên view tự tìm trong khung bằng `tool_call`; nếu tìm không ra gì thì dừng, và server dặn model không tìm lại (`notice` nằm trong `structuredContent` vì đó là phần model thật sự nhận được).

**View không bao giờ giữ `shoppingSession` hay gọi mạng trực tiếp**; mọi thứ ra ngoài iframe đều qua host.

## 7. Cách chạy

```powershell
pnpm install --frozen-lockfile
pnpm check            # kiểm tra kiểu
pnpm contracts:check  # kiểm tra hợp đồng/bản ghim UCP
pnpm test             # bộ test (cần PostgreSQL nhúng)
pnpm demo             # demo không cần Docker/Auth0/khoá model
```

| Lệnh | Việc làm |
|---|---|
| `pnpm dev:claude` | Dựng stack và tunnel tạm để thử với **Claude web thật** (xem `docs/CLAUDE_APPS_ACCEPTANCE.md`) |
| `pnpm dev:view` | Host cục bộ có sandbox + nhật ký sự kiện để thử giao diện view (`127.0.0.1:4179`) |
| `pnpm dev:live` | Stack cục bộ dùng một lần (DB bị thay mới) |
| `pnpm dev:api` / `dev:retailer` / `dev:worker` | Chạy từng dịch vụ |
| `pnpm dev:ucp-client` / `demo:agent` | Client và agent demo UCP |
| `pnpm db:up` / `db:migrate` / `db:bootstrap` | Docker Postgres, migration, khởi tạo |

Cổng mặc định: API 3100, retailer 3101, trình duyệt UCP 3200, PostgreSQL cục bộ 55432.

## 8. Trạng thái kiểm chứng (trung thực)

- Claude web thật đã chạy qua một lần ngày 2026-10-12 (catalog, giỏ, voucher, checkout, trạng thái, hiển thị Apps) qua tunnel tạm.
- Từ đó giao diện đã được thiết kế lại nhiều lần (diện mạo mới, tìm trong khung, ảnh lớn...). Phần này **đã test bằng host giả và Chromium, chưa chạy lại trên Claude thật** ở mọi chi tiết; người dùng đã xác nhận bước P (không còn sản phẩm lạ) và R (tìm trong khung) là ổn, còn bước Q (Claude dừng khi tìm không ra) cần thử lại sau khi sửa.
- Các test có DB (`marketplace`, `mcp-single-cart`, `guest-shopping`) chưa chạy trong môi trường cloud; cần `pnpm check` và `pnpm test` trên máy Windows. Lần chạy gần nhất ghi nhận một lỗi ngẫu nhiên ở test flood (`404 !== 429`, giới hạn tính theo phút); test đã được sửa cho thử lại một lần, chưa chạy lại để xác nhận.
- Chưa xác minh: cài mới + CI Linux từ xa, hosting ổn định, cách ly hai khách trên Claude thật.

## 9. Còn lại / lộ trình

| Mốc | Nội dung | Trạng thái |
|---|---|---|
| M1 | Dọn lõi: tái dùng checkout đúng điều kiện, kiểm tra kết quả retailer, nhãn "không thu tiền" | Xong |
| M2 | Chat UCP tích hợp: sản phẩm, giỏ retailer, voucher, chuyển hosted | Dự kiến |
| M3 | MCP Apps view cho catalog/giỏ/chuyển checkout | Đã làm và đã qua một lần Claude thật; bản giao diện mới chưa thử lại |
| M4 | UCP checkout sandbox gốc (tổng tiền, xem lại, thanh toán sandbox xác định, đơn) | Dự kiến |
| M5 | Nghiệm thu trình duyệt/host thật, rồi các cổng phát hành thật | Dự kiến |

Khoảng trống đã biết: giá gốc/so sánh giá, đánh giá sản phẩm, thư viện nhiều ảnh, thanh toán riêng theo từng nhà bán, Chat App web nhận ảnh/URL, "Checkout qua Shopify" bằng URL điền sẵn, Agent Auto-Checkout, và chưa dùng gói `@modelcontextprotocol/ext-apps` (lý do ở `docs/MCP_APP_UI.md`). Trước khi mở công khai cần: hosting ổn định theo kế hoạch triển khai, giới hạn tunnel retailer chỉ còn các route checkout/đơn/chính sách, bảo vệ ở rìa (edge) và giám sát.

## 10. Git

- Nhánh `master`, 19 commit cục bộ, **chưa push** (commit mới nhất liên quan: `3a5b71a` — ảnh chi tiết hiện trọn và xem ảnh lớn).
- Danh tính commit: `tlnguyen13022005 <tlnguyen13022005@gmail.com>`; trên Windows dùng `git -c core.autocrlf=true`.
- Quy ước: không thêm dòng `Co-Authored-By` hay liên kết phiên Claude vào commit/PR; không force-push trừ khi được yêu cầu. Hai commit cũ `5377c14` và `030b90a` còn trailer trên origin (giữ nguyên).
- Giữ ngoài git: cấu hình thật, bí mật, token, dữ liệu người mua, DB cục bộ, bản sao lưu. Commit: mã nguồn, `.env.example`, lockfile, migration, hợp đồng đã ghim, bằng chứng đã làm sạch.

## 11. Tài liệu nên đọc tiếp

| Cần gì | Đọc |
|---|---|
| Trạng thái hiện tại, việc tiếp theo | `HANDOFF.md` |
| Cài đặt, môi trường, DB | `CONTRIBUTING.md` |
| Kế hoạch giao hàng và nghiệm thu | `SHOWMEOUT_PHASED_IMPLEMENTATION_PLAN.md` |
| Kiến trúc, ranh giới sản phẩm | `RETAIL_COMMERCE_MIDDLEWARE_PRODUCTION_PLAN.md` |
| Giao diện MCP Apps | `docs/MCP_APP_UI.md` |
| Thử trên Claude thật (các lượt 3–6, bước M–S) | `docs/CLAUDE_APPS_ACCEPTANCE.md` |
| Hợp đồng retailer | `docs/RETAILER_CONTRACT.md` |
| Triển khai Claude connector | `docs/CLAUDE_MCP_DEPLOYMENT_PLAN_2026-10-10.md` |
| Vận hành, khôi phục, tắt | `docs/RELEASE_RUNBOOK.md` |
| Thuật ngữ | `CONTEXT.md` |
| Quyết định kiến trúc | `docs/adr/0001` – `0009` |
