# Tám hạng mục: đã làm gì và làm như thế nào

Giải thích từng hạng mục trong danh sách công việc ngày 15/11/2026: yêu cầu là gì, đã làm gì, sửa file nào, và cách kiểm chứng. Dùng được để viết báo cáo hoặc trả lời khi bảo vệ.

Thứ tự dưới đây là thứ tự đã thực hiện: gỡ bỏ trước, tính năng nhìn thấy được tiếp theo, hạ tầng phân quyền cuối cùng.

---

## 1. Bỏ billing

**Yêu cầu**: "bỏ billing".

**Đã làm**: gỡ toàn bộ phần tính tiền demo (gói cước Free/Starter/Pro, đếm lượt dùng, hoá đơn, trang Billing, biến `BILLING_ENFORCE`). 93 chỗ tham chiếu trong 12 file.

**Cách làm**:
- Xoá `apps/api/billing.ts`, `packages/contracts/billing.ts`, `apps/retailer-portal/billing-view.ts`, `tests/billing.test.ts`.
- Gỡ bộ đếm lượt dùng khỏi `apps/api/server.ts` (hook `onResponse` và chốt chặn `quota_exceeded`).
- Thêm migration `011-drop-billing.sql` xoá 3 bảng `usage_counters`, `plan_changes`, `invoices`. **Không sửa migration cũ** vì database đang chạy đã apply rồi — nguyên tắc: migration chỉ thêm, không sửa quá khứ.

**Kiểm chứng**: `grep -ri billing apps packages tests scripts` không còn kết quả; portal không còn trang Billing.

---

## 2. System prompt hướng dẫn agent suy luận

**Yêu cầu**: "đồ mặc hè → kiểu thoáng mát, vải mát → t shirt chẳng hạn, demo thêm các case đồ hè, đồ đông, đồ đi biển, đồ đi tiệc".

**Vấn đề**: catalog chỉ có từ khoá cụ thể ("tee", "hoodie"). Khách nói "đồ đi biển" thì tìm từ đó ra 0 kết quả.

**Đã làm**: thêm mục **Occasion reasoning** vào system prompt (`apps/demo-client/shopping-prompt.ts`), dạy agent đi ba bước: *hoàn cảnh → tính chất cần có → 2-4 loại sản phẩm cụ thể*, rồi gửi tất cả trong **một lần gọi** `search_catalog` (tool đã hỗ trợ batch 5 truy vấn).

Bảng ví dụ trong prompt: hè, đông, đi biển, đi tiệc, công sở, cuối tuần. Prompt ghi rõ đây là **ví dụ, không phải danh sách đóng** — agent suy luận tương tự cho hoàn cảnh khác.

**Hai ràng buộc quan trọng trong prompt**:
- Giữ nguyên điều kiện khách nêu (màu, giá, size) trong từng truy vấn.
- **Chỉ được mô tả thuộc tính catalog thật sự có**. Không bịa "vải cotton thoáng mát" nếu dữ liệu không nói vậy.

**Kiểm chứng**: `tests/shopping-agent.test.ts` kiểm cấu trúc prompt; demo bằng 4 câu hỏi thật.

---

## 3. Xem policy của retailer trong phần checkout

**Yêu cầu**: "thêm chỗ coi policy của retailer trong phần checkout".

**Tình trạng trước**: agent đọc được policy qua tool `get_store_policies`, nhưng giao diện không có chỗ nào hiện — khách phải hỏi agent mới biết.

**Đã làm**: nút mở hộp thoại ngay trên trang, không rời giỏ.

> **Cập nhật 16/11**: chia làm hai tầng rõ ràng. Agent (web + Claude) chỉ hiện **điều khoản của ShowMeOut** — văn bản tĩnh nằm trong `packages/contracts/platform-policy.ts`, tiêu đề in đậm, không gọi mạng nên không bao giờ lỗi. Còn **điều khoản riêng của từng shop** (giao hàng, đổi trả, liên hệ, hỏi đáp) nằm trong bảng `seller_store_policies`, mỗi shop một bộ khác nhau, và hiện ở **trang thanh toán của chính shop đó** — đúng chỗ người mua ra quyết định. Shop nào chưa viết gì thì lấy văn bản chung của sàn.

**Cách làm**:
- Web agent có route riêng `GET /store-policies` (`apps/demo-client/main.ts`): gọi retailer, validate bằng `StorePoliciesSchema`, cache 5 phút, trả 503 nếu không đọc được (và **không** cache cái lỗi đó).
- Hộp thoại dùng `<dialog>`, nội dung đổ vào bằng `textContent` — văn bản của retailer **không bao giờ** được chạy như HTML.
- Trạng thái lỗi nói thật: "shop chưa công bố chính sách, hoặc hiện không đọc được" chứ không im lặng.

**Kiểm chứng**: `tests/shopping-view.test.ts` (nút + hộp thoại + không có `innerHTML`), `tests/shopping-chat.test.ts` (cache, 503).

---

## 4. Nút Category

**Yêu cầu**: "thêm nút 'category' → popup list ra các loại mặt hàng → user chọn → apply".

**Đã làm ở cả hai phía**:

*Web agent*: nút **Category** cạnh ô chat → popup 6 loại (Tops, Bottoms, Dresses & skirts, Socks, Shoes, Accessories) → chọn nhiều cái → **Apply** hiện sản phẩm ngay. Bộ lọc **giữ nguyên** cho các câu chat sau cho tới khi bấm Clear.

*Claude / MCP*: hàng chip ngay dưới ô tìm kiếm trong thẻ sản phẩm, bấm một cái là lọc luôn, chip sáng lên cho biết đang bật.

**Cách làm**:
- `searchCatalog` (`apps/api/catalog.ts`) nhận thêm `categories`, lọc bằng SQL `lower(item->>'category')=ANY($5)`.
- UCP `search` nhận `filters.categories` đúng chuẩn schema `search_filters.json` (**UCP đã định nghĩa sẵn trường này**, mình chỉ hiện thực nó), và mỗi sản phẩm trả về kèm `categories` để client biết có những loại gì.
- MCP tool `search_products` nhận `categories`; **có thể gọi một mình, không cần từ khoá** — đó là cách "xem hết giày" hoạt động.
- Danh sách 6 loại nằm một chỗ duy nhất (`packages/contracts/product-art.ts`), có test bắt các nơi khác phải khớp.
- Agent cũng dùng được tham số này: khách nói "chỉ xem giày" là nó lọc, không cần bấm nút.

**Tiện thể sửa một lỗi có sẵn**: sản phẩm "One size" có URL chứa dấu cách (`?size=One size`) làm UCP trả lỗi 500 cho **mọi** phản hồi chứa vớ, túi, mũ, kính, đồng hồ, ví. Giờ URL được encode.

---

## 5. Bong bóng chat (chỉ báo đã nhận tin)

**Yêu cầu** (bạn làm rõ sau): "nó là cái ký hiệu thể hiện tin nhắn đã được nhận và agent đang phản hồi".

**Đã làm**: gửi tin xong là thấy ngay **tin của mình** trong khung chat, kèm **bong bóng ba chấm nhấp nháy** của trợ lý. Khi câu trả lời về, cả hai được thay bằng nội dung thật. Nếu request lỗi, bong bóng biến mất và **chữ vừa gõ được trả lại ô nhập** (không mất công gõ lại).

**Chi tiết dễ bị bỏ qua**:
- Chữ của người dùng được chèn bằng `textContent`, không phải HTML.
- Ba chấm có `aria-hidden`, bên cạnh là một câu cho trình đọc màn hình: "Your message was received. The assistant is replying."
- Hiệu ứng nhấp nháy tắt khi hệ điều hành bật "giảm chuyển động".
- Bên Claude: giao diện chat là của Claude nên mình không chạm vào được; thay vào đó **thẻ sản phẩm** trong khung chat hiện ba chấm tương tự khi đang tìm.

---

## 6. Ảnh thật thay ảnh mockup

**Yêu cầu**: "thay ảnh mockup database thành ảnh thực tế", dùng ảnh CC0.

**Đã làm**: hạ tầng đầy đủ + 3 ảnh đầu tiên.

**Cách làm**:
- Ảnh nằm trong `assets/products/<mã-sp>-<màu>.jpg`, danh sách khai trong `packages/contracts/product-photos.ts`, nguồn ghi trong `assets/products/SOURCES.md`. Có **test chống lệch**: thư mục, danh sách và file ghi nguồn phải khớp nhau tuyệt đối.
- Sản phẩm nào có ảnh thì feed trỏ `.jpg`, không có thì vẫn dùng hình vẽ sinh tự động → **không bao giờ gán nhầm ảnh cho sản phẩm khác**.
- Web agent phục vụ ảnh **từ chính origin của nó** (`/assets/photos/...`), nhờ vậy chính sách bảo mật `img-src 'self'` không phải nới lỏng.
- Chữ thay thế (alt) đổi theo: "Photograph of ..." hay "Synthetic illustration of ...".

**Vì sao chỉ 3/60**: kho ảnh CC0 cho quần áo rất mỏng. Tìm qua Openverse lọc đúng `license=cc0` thì phần lớn là ảnh có người, ảnh có logo thương hiệu, hoặc tranh vẽ — đều không dùng được cho một cửa hàng giả định. Thêm ảnh về sau chỉ mất 3 bước như mô tả ở trên.

---

## 7. Hai retailer

**Yêu cầu**: "2 retailer: 1 retailer đã đăng nhập sẵn, 1 new retailer demo đăng ký & kết nối connection".

**Khó khăn kiến trúc**: một tiến trình API phục vụ **một** tenant (`TENANT_ID` đọc lúc khởi động). Làm multi-tenant thật là một đồ án khác.

**Đã làm**: chạy **instance thứ hai** bằng file env chồng lên:
- `pnpm dev:live:demo-tenant` nạp `.env` rồi `.env.demo-tenant` (chỉ đổi `TENANT_ID`, thư mục dữ liệu, chế độ catalog trống).
- `LIVE_EMPTY_CATALOG=1`: khởi động **không** tự duyệt mapping, **không** tự import → operator phải tự làm từng bước trong portal, đúng tinh thần "demo từ đầu".
- Dữ liệu ở `.cache/live-demo-tenant`, tách hẳn retailer chính. `--reset` chỉ xoá đúng thư mục đó, và có chốt chặn không cho `LIVE_DATA_DIR` trỏ ra ngoài `.cache`.
- Thêm checklist **Getting started** 5 bước trên trang Overview để người xem demo thấy đang ở đâu trong hành trình.
- Hướng dẫn: `docs/DEMO_TENANT.md` và `docs/DEMO_SCRIPT.md`.

Hai retailer **không chạy cùng lúc** (chung cổng và chung tunnel) — đây là giới hạn đã biết, nêu thẳng trong tài liệu.

---

## 8. Quản lý quyền operator không cần vào Auth0

**Yêu cầu**: "tìm cách quản lý user auth0, config cho cấp quyền retailer mà không cần lên web auth0 — tuy nhiên vẫn cần phương pháp bảo mật... super admin duyệt, hiện tại đang hardcode trên env, có thể sẽ phải setup database quản lý".

**Đã làm đúng như vậy**: tách **xác thực** khỏi **phân quyền**.

- **Auth0 vẫn trả lời "người này là ai"** — kiểm chữ ký, issuer, audience, client, hạn dùng. Không bỏ bất kỳ kiểm tra nào.
- **"Được làm gì" chuyển vào database**: bảng `operators` (migration `012-operators.sql`) với `role` (`operator` / `super_admin`) và `state` (`pending` / `approved` / `revoked`), cộng bảng `operator_events` ghi mọi quyết định.

**Luồng**: người mới đăng nhập → portal đưa tới trang **Portal access** → gửi yêu cầu → super admin bấm Approve → vào được ngay.

**Các chốt bảo mật**:
- Mặc định **fail-closed**: không có dòng `approved` thì mọi route `/admin` đều 403.
- Người chưa duyệt chỉ dùng được đúng 2 route: xem trạng thái của mình và gửi yêu cầu. Gửi yêu cầu **không tự cấp gì cả**.
- **Không ai duyệt chính mình** (tránh tự thăng cấp, và buộc mọi thay đổi phải truy được về người khác).
- **Thu hồi có hiệu lực ngay request kế tiếp** — vì quyền được đọc lại mỗi request, cố tình không cache.
- Người quyết định lưu dưới dạng **băm SHA-256**, không lưu danh tính thô.
- Bảng có **row-level security** theo tenant như mọi bảng khác.
- `AUTH_OPERATOR_SUBJECTS` và `AUTH_SUPER_ADMIN_SUBJECTS` chỉ **gieo** dữ liệu lần đầu; sau đó portal quyết định. Super admin trong cấu hình luôn được nâng vai trò (nếu không, một deployment cũ sẽ không bao giờ có ai duyệt được ai).

**Một điểm phải sửa giữa chừng**: ban đầu route `/admin` vẫn đòi permission `catalog:read`/`catalog:write` của Auth0 RBAC. Tài khoản Auth0 mới **không có role nào**, nên dù được duyệt vẫn bị 403 — tính năng vô dụng. Đã đổi thành: `/admin` chỉ kiểm danh tính, còn quyền do bảng `operators` quyết; riêng token nào **được cấp scope hẹp** thì vẫn bị giữ trong phạm vi hẹp đó (token chỉ có `catalog:read` không ghi được).

**Giới hạn còn lại (ngoài tầm code)**: tài khoản Auth0 mới chỉ tự đăng ký được nếu connection bật **Sign up**. Nếu tắt, vẫn phải tạo tài khoản trong Auth0 Dashboard — nhưng **chỉ bước tạo tài khoản**, còn phân quyền đã nằm hoàn toàn trong portal.

---

## Ngoài 8 hạng mục

- **Portal full chiều ngang**: bỏ `max-width:1100px`, phần nội dung chiếm hết chỗ cạnh sidebar.
- **Nút gửi trong web agent**: mũi tên canh giữa bằng layout (`display:grid;place-items:center`) thay vì dựa vào baseline chữ.
- **Viền focus ô chat**: bỏ outline vuông bên trong khung bo tròn, thay bằng cả khung sáng lên.
- **Sửa 2 test hỏng sẵn**: một test dùng ngày cố định đã rơi ra ngoài cửa sổ 30 ngày; một test giả lập Auth0 trả scope theo kiểu không giống thật.

## Kiểm chứng tổng thể

```bash
pnpm check          # TypeScript
pnpm test:each      # 45 file test, chạy từng file một (Windows)
pnpm contracts:check # băm artifact UCP + fixture
```
