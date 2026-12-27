# Kịch bản demo ShowMeOut

## Onboarding bốn retailer trong cùng một phiên

Dùng [hướng dẫn chuẩn bị bốn shop](DEMO_SHOPS.md) và chạy `pnpm demo:shops:onboard -- all`. Nếu cần mở bốn tên miền ngrok trong cùng terminal, dùng `pnpm demo:shops:onboard -- all --tunnels`. Chọn đúng mã trong bảng, kể cả khi Portal đề xuất mã khác. Giữ nguyên phiên từ đầu tới cuối.

| Lượt | Chủ shop | Thao tác trên Portal | Thử thay đổi ở terminal đang chạy | Người mua kiểm tra |
|---|---|---|---|---|
| 1 | Saigon Street Style · `saigon-street` | Gõ `csv`, tải saigon-street.csv và khai thời điểm xuất | Gõ `csv-price` rồi nhập saigon-price.csv ở chế độ cập nhật một phần | Áo thun oversize Coast size M tăng 10.000đ, size L giữ giá. STREET10 |
| 2 | TechZone · `techzone` | Tạo khóa Push API, lưu kín vào push-key.txt, gõ `push` rồi duyệt cột | Gõ `push-price` | Tai nghe Bluetooth Coast tăng 10.000đ. TECH10 |
| 3 | DailyMart · `dailymart` | Nhập địa chỉ Adapter và token, chọn cột revision, xác nhận nhãn con_hang và tam_het | Gõ `stock` rồi chờ đồng bộ. Gõ lại để mở bán | Bình giữ nhiệt Coast đổi trạng thái. Có thể mua mẫu Sky trong lúc chờ. DAILY10 |
| 4 | Beauty House · `beauty-house` | Nhập URL feed JSON, chọn thay toàn bộ, lịch ngắn nhất phù hợp, lưu và đọc thử | Gõ `feed` rồi kiểm tra lần đọc tiếp theo trong Lịch sử nhập | Kem chống nắng Coast tăng 10.000đ. BEAUTY10 |

Mỗi lượt đều đi qua các bước sau.

1. Chủ shop đăng nhập Auth0, chọn đăng ký shop, nhập tên và mã trong bảng, điền liên hệ, đồng ý điều khoản rồi gửi. Website mẫu là `https://<mã-shop>.example`.
2. Superadmin duyệt hồ sơ mới. Trở lại tài khoản chủ shop, chọn **Kết nối sản phẩm** và thao tác ở cột thứ ba. Xem trước dữ liệu và xác nhận nhập.
3. Superadmin duyệt sản phẩm của đúng shop. Chủ shop lưu chính sách giao hàng và đổi trả, kiểm tra điều kiện rồi bật hiển thị với AI.
4. Người mua tìm món đặc trưng. Thử cập nhật, chờ worker báo thành công và tìm lại trong lượt chat mới. Chọn đúng shop, thêm vào giỏ, bấm Đặt hàng trên ShowMeOut, điền thông tin nhận hàng, nhập mã trong email rồi gửi yêu cầu. Khi chưa cài SMTP, đọc email ở `http://127.0.0.1:3104`.
5. Mở Đơn hàng trên Portal của shop, nhập phí giao và nhận đơn. Khách mở link trong email để đồng ý giá cuối, rồi quay lại Web Agent xem trạng thái đổi theo. Shop báo đã gửi, khách bấm **Đã nhận hàng**. Chuyển hồ sơ trình duyệt sang chủ shop tiếp theo.

**Kết thúc** Tìm “Bình giữ nhiệt Coast” để so sánh hai kết quả riêng của Saigon Street Style và DailyMart. Chọn một món mỗi shop, áp bốn mã, checkout riêng một shop rồi thanh toán các shop còn lại. Khách trả tiền khi nhận hàng.

Nếu giá Push đã quá 15 phút, gõ `push` để gửi bản mới. Giá CSV giữ 7 ngày: gõ `csv` và nhập lại file khi muốn đổi giá. Chỉ xác nhận xuất lại khi đã thực sự tạo file mới. Feed và adapter có lịch riêng, có thể phải chờ thêm trước khi giá mới xuất hiện.

Các phần dưới đây mô tả stack cũ và các môi trường khác. Giới hạn checkout ở mục B–F của stack cũ không áp dụng cho bốn mã shop trên.

## Demo nhanh trong một phiên

1. Với cấu hình [demo local](../README.md#one-terminal-development), chạy `pnpm dev:full` một lần. Nếu bốn tunnel đã chạy riêng thì dùng `pnpm dev`. Giữ nguồn mẫu mặc định, `APP_ENVIRONMENT=demo` và `UCP_COMMERCE_DEMO=enabled`. Cấu hình `GEMINI_API_KEY` và `GEMINI_MODEL` cho chat.
2. Chờ dòng `[catalog] Web Agent search verified` và thông báo hệ thống sẵn sàng. Launcher tự bật Web Agent cho toàn tenant, đọc danh mục và tìm thử qua UCP. `/health` cho biết API đang chạy. `/ready` trả 200 sau khi kiểm tra thành công và còn sản phẩm mẫu hiển thị với dữ liệu còn hạn. Bước này không gọi Gemini.
3. Mở Web Agent và hỏi “Show me running shoes”. Thử thêm “Running shoes under 500k” để minh họa tìm theo giá. Với dữ liệu mẫu hiện tại, câu sau không có kết quả.
4. Giữ nguyên phiên. Dùng tài khoản shop mới đăng ký ở **Become a seller**, rồi dùng tài khoản super admin duyệt shop. Chọn mã shop riêng và giữ nguyên nguồn chung trong `.env`.
5. Trong **Connect products**, chọn kết nối database qua adapter. Dùng adapter HTTPS đã cấu hình quyền chỉ đọc trên các view PostgreSQL dành cho demo. Nhập URL và token của adapter, kiểm tra kết nối, xem trước dữ liệu, duyệt mapping rồi chạy import. Không công khai cổng PostgreSQL.
6. Super admin duyệt sản phẩm trong **Catalog moderation**. Shop hoàn tất các điều kiện trên màn hình kiểm tra và bật hiển thị. Quay lại Web Agent, tìm sản phẩm đặc trưng của shop, rồi tìm lại giày mẫu. Cả hai nguồn cùng hoạt động mà không cần khởi động lại.

## Tùy chọn demo tenant trống

Các phần 1 và 2 bên dưới dành cho trường hợp muốn chuyển giữa hai tenant độc lập dùng chung cổng. Chỉ kịch bản này mới cần dừng stack để chuyển tenant. `pnpm dev:tenant` giữ nguyên cấu hình kênh của tenant trống.

---

## 0. Chuẩn bị trước buổi demo

Dùng `pnpm dev:tenant --tunnels` để mở bốn tunnel ngrok và khởi động demo trong cùng terminal. Nếu tunnel đã chạy sẵn, dùng `pnpm dev:tenant`. Kiểm tra [cấu hình ngrok](../README.md#one-terminal-development) và các cổng sau.

| Biến trong `.env` | Trỏ tới | Là gì |
| --- | --- | --- |
| `PUBLIC_ORIGIN` | 127.0.0.1:3100 | API / middleware (MCP + UCP) |
| `PORTAL_ORIGIN` | 127.0.0.1:3201 | Portal của retailer |
| `CLIENT_ORIGIN` | 127.0.0.1:3200 | Web agent (trang mua sắm) |
| `RETAILER_HOSTED_ORIGIN` | 127.0.0.1:3101 | Trang checkout của retailer |

Sau khi khởi động ở bước 1.1, kiểm tra nhanh bằng trình duyệt hoặc curl.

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
pnpm dev:tenant --tunnels
```

Nếu có sẵn tunnel, bỏ `--tunnels`. Kiểm tra mã tenant và dòng `catalog starts empty` trước khi tiếp tục.

> **Nói gì**: "Đây là một retailer hoàn toàn mới: mã tenant riêng, database riêng, catalog trống, chưa bật kênh AI nào."

### 1.2 Đăng nhập và duyệt quyền (phần OAuth)

1. Mở `PORTAL_ORIGIN`, đăng nhập bằng Auth0.
2. Nếu dùng tài khoản thứ hai: portal tự đưa tới trang **Portal access**, hiện "Đăng ký shop trên ShowMeOut". Điền tên shop, website, ngành hàng, người liên hệ, email, điện thoại, đồng ý điều khoản → **Gửi đăng ký** → "Đang chờ ShowMeOut duyệt", không vào được gì khác.
3. Đăng nhập bằng tài khoản super admin ở cửa sổ ẩn danh, vào **Portal access**: thấy hồ sơ shop. Có thể bấm **Reject** kèm lý do (shop thấy lý do, sửa và **Gửi lại**), rồi bấm **Approve**.
4. Quay lại tài khoản kia, refresh: trang hiện "Shop đã được duyệt" và nút **Kết nối sản phẩm** dẫn vào Catalog connection.

> **Nói gì**: "Auth0 chỉ trả lời *người này là ai*. Còn *được làm gì* do hệ thống của mình quyết định, lưu trong bảng `operators`. Nhờ vậy thêm retailer mới không cần vào Auth0 Dashboard, và thu hồi quyền có hiệu lực ngay ở request kế tiếp."

### 1.3 Các bước bắt đầu

Trang Overview có mục **Bắt đầu** với 5 bước, bước đang tới được tô đậm. Chỉ vào đó làm dàn ý cho phần còn lại.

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

Với tenant trống, quản trị viên có quyền cần cấu hình `web_agent` qua API quản trị `/admin/channels` trước khi thử mua hàng. Portal super admin đã bỏ trang AI channels.

> **Nói gì**: "Trước khi bật, sản phẩm không hiện ra ở bất kỳ kênh AI nào. Retailer tự quyết định bán ở đâu."

### 1.8 Mua sắm trên web agent

Mở `CLIENT_ORIGIN`:

1. Gõ **"đồ đi biển"** → agent suy ra tính chất (nhẹ, mau khô, che nắng) rồi tìm nhiều loại cùng lúc; gửi xong thấy ngay tin của mình kèm chỉ báo đang trả lời.
2. Bấm nút **Category**, chọn *Shoes*, **Apply** → chỉ còn giày, và bộ lọc giữ nguyên cho câu hỏi tiếp theo.
3. Mở một card sản phẩm → danh sách shop bán món đó → chọn shop → chọn màu, size → **Add to cart**.
4. Trong giỏ bấm **ShowMeOut terms** → mở điều khoản của nền tảng: ShowMeOut chịu trách nhiệm gì, shop chịu trách nhiệm gì, giá và tồn kho, dữ liệu, khiếu nại. Nói rõ: điều khoản riêng của **từng shop** không nằm ở đây mà nằm ở trang thanh toán của chính shop đó.
5. **Create checkout** → mở trang retailer ở tab mới. Ngay trên nút Confirm có khối **"&lt;tên shop&gt;'s terms"**: giao hàng, đổi trả, liên hệ và hỏi đáp **của riêng shop đó**. Giỏ nhiều shop thì mỗi trang xác nhận hiện điều khoản khác nhau — mở hai trang cạnh nhau để cho thấy. Điền thông tin, nhập mã trong email (hộp thư thử ở `http://127.0.0.1:3104`) và gửi yêu cầu → quay lại, giỏ tự cập nhật thành "Waiting for the shop".

> **Nói gì**: "Không thu tiền online, khách trả khi nhận hàng. AI không bao giờ tự bấm mua: mọi thay đổi đều do người dùng bấm nút, và đơn cuối cùng được xác nhận trên trang của chính cửa hàng."

### 1.9 Quay lại portal xem kết quả

Trang **Orders**, mục **Đơn cần xử lý**: nhập phí giao và nhận đơn. Mở email của khách, bấm link, đồng ý giá cuối; Portal hiện nút báo đã gửi, giỏ trong chat đổi trạng thái theo. Mục Sales trên Overview tính đơn từ lúc khách đồng ý, kèm kênh (`web_agent`) và shop. Mục Bắt đầu lúc này đủ 5 dấu tích.

---

## Phần 2 — Retailer đang hoạt động (3-4 phút)

Nhấn Ctrl+C một lần và chờ stack demo dừng. Dùng `pnpm dev` nếu tunnel chạy riêng. Nếu cần mở cả tunnel, chạy

```bash
pnpm dev:full
```

Retailer này có catalog mẫu và Web Agent đã bật. Lịch sử đơn hàng phụ thuộc dữ liệu đã lưu.

Dùng phần này để cho thấy:

- **Trang Operations**: tình trạng vận hành, các yêu cầu không chắc kết quả.
- **Trang Orders**: lọc theo kênh, theo shop, theo trạng thái.
- **Claude / MCP** (nếu đã bật kênh Claude): mở Claude, dùng connector đã cấu hình, hỏi mua hàng và cho thấy thẻ sản phẩm hiện ngay trong khung chat.

---

## Demo v1 và v2 — Các cách kết nối catalog

Cần ba tài khoản Auth0 khác nhau cho ba shop, cộng tài khoản super admin. Trên máy chủ demo, dữ liệu mẫu của shop adapter được tạo khi deploy. Trong các lệnh dưới đây, `dc` là `docker compose --env-file .env.demo -f compose.demo.yaml`.

Mỗi shop đăng ký ở **Become a seller**, super admin duyệt, rồi shop nối nguồn ở **Catalog connection**. Ba shop bán cùng danh sách sản phẩm mẫu với mã riêng, nên một lần tìm "áo polo" sẽ ra cả ba.

### A. Adapter (shop có database riêng)

1. Ở **Kết nối database qua adapter**, nhập `ADAPTER_ORIGIN` và `CATALOG_ADAPTER_TOKEN`. Bấm **Lưu và kiểm tra kết nối**.
2. Các cột đã được chọn sẵn. **Preview mapping** → **Approve mapping** → **Start import**.
3. Super admin duyệt sản phẩm ở **Catalog moderation**.
4. Đổi giá trong database của shop. Trong khoảng 5 phút giá mới tự lên:

   ```
   $dc exec backup psql -h 127.0.0.1 -U postgres demo_shop -c "UPDATE prices SET price=199000 WHERE variant_id=1"
   ```

### B. File CSV (shop dùng bảng tính)

1. Tạo file mẫu: `node --import tsx scripts/demo-catalog.ts <RETAILER_HOSTED_ORIGIN> demo-shop.csv`
2. Ở Portal, trả lời hai câu hỏi, tải file lên và nhập thời điểm xuất. Xem trước, xác nhận, rồi super admin duyệt sản phẩm.
3. Sửa giá một dòng, xóa các dòng khác và tải lại ở chế độ cập nhật một phần. Chỉ dòng đó thay đổi.

### C. Push API (shop có phần mềm riêng)

1. Ở **Push API**, tạo khóa. Khóa chỉ hiện một lần. Đặt khóa vào biến môi trường `DEMO_PUSH_KEY` trong terminal, không dán vào slide.
2. Gửi toàn bộ catalog: `node --import tsx scripts/demo-push.ts full`. Kết quả là `staged`, `awaiting_mapping`.
3. Shop xác nhận cột ở Portal, super admin duyệt sản phẩm.
4. Đổi một giá: `node --import tsx scripts/demo-push.ts price push-ao-polo-M 199000`

Hai lệnh trên cần thêm `PUBLIC_ORIGIN` và `RETAILER_HOSTED_ORIGIN`. Chúng và lệnh tạo file CSV chạy trên máy của bạn, trong thư mục mã nguồn.

### D. Giá hết hạn

Giá và tồn kho chỉ hiện 15 phút sau lần shop xác nhận cuối. Shop adapter tự đọc lại nên luôn còn hạn. Shop Push không gửi lại thì sau 15 phút hiện **Xem giá tại cửa hàng** thay cho giá. Giá từ file CSV giữ 7 ngày.

### E. Feed theo lịch (Demo v2)

Cần thêm một tài khoản shop. File feed nằm ở `<RETAILER_HOSTED_ORIGIN>/demo-feed.json`, đóng vai file do phần mềm của shop xuất ra.

1. Tạo file trên máy chủ demo. Chạy lại lệnh này mỗi lần muốn có bản xuất mới:

   ```
   $dc exec -T worker node --import tsx scripts/demo-catalog.ts <RETAILER_HOSTED_ORIGIN> - json > demo-feed/demo-feed.json
   ```
2. Ở **Đường dẫn file tự cập nhật**, nhập địa chỉ trên, chọn **Thay toàn bộ catalog** và lịch 15 phút. Bấm **Lưu và đọc thử**, xem trước, xác nhận. Super admin duyệt sản phẩm.
3. Không tạo file mới và đợi lần đọc kế tiếp: **Import history → Sync history** ghi *Nothing new*, giá không được gia hạn.
4. Tạo file mới rồi đợi lần đọc sau: giá hiện lại.
5. Đổi tên file để feed lỗi: sau ba lần đọc, trạng thái thành *Failing* và Portal hiện một thông báo.

### F. Đổi nguồn sản phẩm (Demo v2)

Dùng shop CSV ở phần B. Nhập adapter ở **Đổi sang adapter khác**, duyệt cột, rồi **Compare with the current catalog**. Portal cho thấy số mã khớp, mã mới và danh sách mã bị gỡ. Trước khi bấm **Xác nhận đổi nguồn**, catalog cũ vẫn chạy. Hai shop mẫu dùng mã khác nhau, nên lần đổi này gỡ toàn bộ mã CSV. Hãy dùng một shop bỏ được sau buổi demo.

### Giới hạn cần nói rõ

- Link sản phẩm mẫu trỏ tới `shop.example`, không phải trang thật.
- Sản phẩm của ba shop này tìm và xem được. Giỏ hàng và checkout chỉ chạy với retailer mẫu, vì ShowMeOut không nối vào hệ thống bán hàng của shop.

### Ghi lại sau mỗi lần demo

Ngày, commit, và từng bước đã chạy thật: đăng ký, kết nối, cập nhật giá, duyệt, tìm trên Claude (MCP), tìm trên web agent (UCP), giá hết hạn. Bước nào bỏ qua thì ghi là bỏ qua.

---

## Phần 3 — Những câu hỏi thầy hay hỏi

**"Dữ liệu sản phẩm lấy ở đâu?"** Từ nguồn đọc-chỉ của retailer, qua một adapter HTTP. Middleware không giữ credential database của họ.

**"Giá có chính xác không?"** Giá và tồn kho là ảnh chụp có hạn (15 phút, riêng shop nhập file là 7 ngày). Hết hạn thì ẩn giá đi chứ không đoán, và retailer luôn kiểm lại giá khi thêm vào giỏ.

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
| Tìm kiếm không ra gì | Bộ lọc quá hẹp hoặc catalog chưa sẵn sàng | Kiểm tra `/ready` trên demo có dữ liệu mẫu, rồi thử tìm chỉ với tên sản phẩm |
| Muốn diễn lại từ đầu | Dữ liệu demo cũ còn đó | `pnpm dev:live:demo-tenant:reset` (chỉ xoá dữ liệu retailer demo) |

---

## Phần 5 — Danh sách kiểm tra trước khi bắt đầu

- [ ] 4 tunnel ngrok đang chạy, `/health` trả `ok`
- [ ] `pnpm dev:live:demo-tenant:reset` đã chạy nếu muốn catalog trống
- [ ] Đăng nhập thử portal một lần
- [ ] Tài khoản Auth0 thứ hai sẵn sàng (nếu diễn cảnh duyệt quyền)
- [ ] Mở sẵn tab portal + web agent, và một cửa sổ ẩn danh
