# Kịch bản demo ShowMeOut

Hướng dẫn chạy demo từ đầu tới cuối, dùng **hai retailer**: một retailer đã hoạt động sẵn và một retailer mới tinh để diễn lại toàn bộ hành trình onboarding. Mỗi bước ghi rõ bấm gì, màn hình hiện gì và nói gì.

Hai retailer **không chạy cùng lúc** (dùng chung cổng 3100/3101/3201 và chung tunnel), nên kịch bản đi theo thứ tự: retailer mới trước, retailer sẵn có sau.

---

## 0. Chuẩn bị trước buổi demo

**Bốn tunnel ngrok** phải bật trước, trỏ đúng cổng (tên miền lấy từ `.env`):

| Biến trong `.env` | Trỏ tới | Là gì |
| --- | --- | --- |
| `PUBLIC_ORIGIN` | 127.0.0.1:3100 | API / middleware (MCP + UCP) |
| `PORTAL_ORIGIN` | 127.0.0.1:3201 | Portal của retailer |
| `CLIENT_ORIGIN` | 127.0.0.1:3200 | Web agent (trang mua sắm) |
| `RETAILER_HOSTED_ORIGIN` | 127.0.0.1:3101 | Trang checkout của retailer |

Kiểm tra nhanh trước khi bắt đầu:

```bash
curl -s https://slicing-curry-viewpoint.ngrok-free.dev/health
```

Phải ra `{"status":"ok",...}`. Nếu lỗi, stack chưa chạy hoặc tunnel chưa bật.

**Tài khoản**: tài khoản Auth0 của bạn đã là **super admin** (biến `AUTH_SUPER_ADMIN_SUBJECTS` trong `.env`). Nếu muốn diễn cảnh duyệt người mới, chuẩn bị thêm một tài khoản Auth0 thứ hai (email khác) trước buổi demo.

**Mở sẵn các tab**: portal, web agent, và một cửa sổ terminal.

---

## Phần 1 — Retailer mới: từ zero tới đơn hàng đầu tiên (8-10 phút)

Đây là phần chính, cho thấy một cửa hàng mới gia nhập hệ thống.

### 1.1 Khởi động stack của retailer mới

```bash
pnpm dev:live:demo-tenant
```

Dòng đầu tiên in ra tenant id và `catalog starts empty`. Cửa sổ thứ hai:

```bash
pnpm dev:ucp-client:demo-tenant
```

> **Nói gì**: "Đây là một retailer hoàn toàn mới: mã tenant riêng, database riêng, catalog trống, chưa bật kênh AI nào."

### 1.2 Đăng nhập và duyệt quyền (phần OAuth)

1. Mở `PORTAL_ORIGIN`, đăng nhập bằng Auth0.
2. Nếu dùng tài khoản thứ hai: portal tự đưa tới trang **Portal access**, hiện "Register your shop". Điền tên shop, người liên hệ, email, số điện thoại → **Send registration** → trạng thái "Waiting for approval", không vào được gì khác.
3. Đăng nhập bằng tài khoản super admin ở cửa sổ ẩn danh, vào **Portal access**: thấy hồ sơ shop. Có thể bấm **Reject** kèm lý do (shop thấy lý do, sửa và **Send again**), rồi bấm **Approve**.
4. Quay lại tài khoản kia, refresh: trang hiện "Your shop is approved" và nút **Connect your catalog** dẫn vào Catalog connection.

> **Nói gì**: "Auth0 chỉ trả lời *người này là ai*. Còn *được làm gì* do hệ thống của mình quyết định, lưu trong bảng `operators`. Nhờ vậy thêm retailer mới không cần vào Auth0 Dashboard, và thu hồi quyền có hiệu lực ngay ở request kế tiếp."

### 1.3 Getting started

Trang Overview có mục **Getting started** với 5 bước, bước đang tới được tô đậm. Chỉ vào đó làm dàn ý cho phần còn lại.

### 1.4 Kết nối nguồn catalog

Trang **Catalog connection**: trạng thái `connected`, hiện số dòng dữ liệu nguồn và revision.

> **Nói gì**: "Retailer không đưa database cho mình. Họ dựng một nguồn đọc-chỉ, mình chỉ thấy tên cột và dữ liệu đã kiểm tra."

### 1.5 Map trường dữ liệu và Preview

1. Chọn cột nguồn cho từng trường (mặc định đã điền sẵn: `ma_san_pham`, `ten`, `gia_ban`...).
2. Bấm **Preview mapping** → bảng mẫu hiện sản phẩm đã kiểm tra, kèm số dòng hỏng.

> **Nói gì**: "Mapping là bản ghi bất biến. Preview chỉ là mẫu; khi import, worker kiểm tra từng dòng, dòng sai bị cách ly chứ không làm hỏng catalog."

### 1.6 Approve và Import

1. **Approve mapping** → hiện mã mapping.
2. **Start import** → vài giây sau trang Catalog hiện số sản phẩm đã nhận và số bị cách ly.

### 1.7 Bật kênh AI

Trang **AI channels**: ban đầu cả hai kênh đều **Off**. Bật `Web agent / UCP` (và `Claude / MCP` nếu muốn demo Claude), bấm Save.

> **Nói gì**: "Trước khi bật, sản phẩm không hiện ra ở bất kỳ kênh AI nào. Retailer tự quyết định bán ở đâu."

### 1.8 Mua sắm trên web agent

Mở `CLIENT_ORIGIN`:

1. Gõ **"đồ đi biển"** → agent suy ra tính chất (nhẹ, mau khô, che nắng) rồi tìm nhiều loại cùng lúc; gửi xong thấy ngay tin của mình kèm chỉ báo đang trả lời.
2. Bấm nút **Category**, chọn *Shoes*, **Apply** → chỉ còn giày, và bộ lọc giữ nguyên cho câu hỏi tiếp theo.
3. Mở một card sản phẩm → danh sách shop bán món đó → chọn shop → chọn màu, size → **Add to cart**.
4. Trong giỏ bấm **ShowMeOut terms** → mở điều khoản của nền tảng: ShowMeOut chịu trách nhiệm gì, shop chịu trách nhiệm gì, giá và tồn kho, dữ liệu, khiếu nại. Nói rõ: điều khoản riêng của **từng shop** không nằm ở đây mà nằm ở trang thanh toán của chính shop đó.
5. **Create checkout** → mở trang retailer ở tab mới. Ngay trên nút Confirm có khối **"&lt;tên shop&gt;'s terms"**: giao hàng, đổi trả, liên hệ và hỏi đáp **của riêng shop đó**. Giỏ nhiều shop thì mỗi trang xác nhận hiện điều khoản khác nhau — mở hai trang cạnh nhau để cho thấy. Xác nhận đơn → quay lại, giỏ tự cập nhật thành "Order placed".

> **Nói gì**: "Không có thanh toán thật. AI không bao giờ tự bấm mua: mọi thay đổi đều do người dùng bấm nút, và đơn cuối cùng được xác nhận trên trang của chính cửa hàng."

### 1.9 Quay lại portal xem kết quả

Trang **Orders** và mục Sales trên Overview: đơn vừa tạo, kèm kênh (`web_agent`) và shop. Getting started lúc này đủ 5 dấu tích.

---

## Phần 2 — Retailer đang hoạt động (3-4 phút)

Dừng stack demo (Ctrl+C cả hai cửa sổ), rồi:

```bash
pnpm dev:live
```

```bash
pnpm dev:ucp-client
```

Retailer này đã có catalog đầy đủ, kênh đã bật, có lịch sử đơn hàng.

Dùng phần này để cho thấy:

- **Trang Operations**: tình trạng vận hành, các yêu cầu không chắc kết quả.
- **Trang Orders**: lọc theo kênh, theo shop, theo trạng thái.
- **Claude / MCP** (nếu đã bật kênh Claude): mở Claude, dùng connector đã cấu hình, hỏi mua hàng và cho thấy thẻ sản phẩm hiện ngay trong khung chat.

---

## Phần 3 — Những câu hỏi thầy hay hỏi

**"Dữ liệu sản phẩm lấy ở đâu?"** Từ nguồn đọc-chỉ của retailer, qua một adapter HTTP. Middleware không giữ credential database của họ.

**"Giá có chính xác không?"** Giá và tồn kho là ảnh chụp có hạn (15 phút). Hết hạn thì ẩn giá đi chứ không đoán, và retailer luôn kiểm lại giá khi thêm vào giỏ.

**"AI có tự mua không?"** Không. Agent chỉ đọc catalog và hướng dẫn; mọi thao tác thay đổi đều do người dùng bấm, đơn hàng xác nhận trên trang retailer.

**"Đăng nhập dùng gì?"** OAuth2 + OIDC qua Auth0 cho operator (Authorization Code + PKCE). Hệ thống không lưu mật khẩu. Người mua sắm không cần tài khoản.

**"Nhiều cửa hàng trong một giỏ thì sao?"** Giỏ tách theo từng shop, mỗi shop một trang xác nhận riêng; một shop lỗi không chặn các shop còn lại.

**"Ảnh sản phẩm?"** Ảnh thật dùng giấy phép CC0 (ghi nguồn trong `assets/products/SOURCES.md`); sản phẩm chưa có ảnh dùng hình minh hoạ sinh tự động, không lấy ảnh có bản quyền.

---

## Phần 4 — Sự cố thường gặp

| Hiện tượng | Nguyên nhân | Xử lý |
| --- | --- | --- |
| Stack dừng ngay, lỗi `UcpProfileError` | Tunnel ngrok chưa bật | Bật đủ 4 tunnel rồi chạy lại |
| `already running on port 3100` | Stack kia còn chạy | Ctrl+C cửa sổ cũ, đợi vài giây |
| Portal báo "Waiting for approval" | Tài khoản chưa được duyệt | Super admin vào Portal access bấm Approve |
| Web agent báo "Chat is unavailable" | Thiếu `GEMINI_API_KEY`/`GEMINI_MODEL` | Kiểm tra `.env`; vẫn duyệt sản phẩm và mua được bằng nút |
| Tìm kiếm không ra gì | Kênh `web_agent` đang tắt | Trang AI channels bật lên |
| Muốn diễn lại từ đầu | Dữ liệu demo cũ còn đó | `pnpm dev:live:demo-tenant:reset` (chỉ xoá dữ liệu retailer demo) |

---

## Phần 5 — Danh sách kiểm tra trước khi bắt đầu

- [ ] 4 tunnel ngrok đang chạy, `/health` trả `ok`
- [ ] `pnpm dev:live:demo-tenant:reset` đã chạy nếu muốn catalog trống
- [ ] Đăng nhập thử portal một lần
- [ ] Tài khoản Auth0 thứ hai sẵn sàng (nếu diễn cảnh duyệt quyền)
- [ ] Mở sẵn tab portal + web agent, và một cửa sổ ẩn danh
