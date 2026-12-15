# Kế hoạch demo ShowMeOut với 4 retailer

Ngày 15/12/2026 · Đã triển khai local · Chờ tổng duyệt trên trình duyệt với Auth0 và HTTPS

[Chuẩn bị môi trường](DEMO_SHOPS.md) · [Kịch bản từng lượt](DEMO_SCRIPT.md) · [Kiểm thử tích hợp](../tests/shop-demo.test.ts)

Đã khởi động thử sáu chế độ local. Kiểm thử tích hợp dùng PostgreSQL, API và worker thật, danh tính mô phỏng và HTTP nội bộ. Đã kiểm tra tìm kiếm UCP, điểm đánh giá, giỏ, mã shop, tách đơn, xác nhận bốn đơn chưa thu tiền, đọc lại đơn theo tài khoản và làm mới giá hết hạn. Các ô trong ma trận cuối trang dành cho lượt trình diễn trực tiếp. Đã kiểm tra riêng giao diện thẻ sản phẩm ở 1280px và 375px, giỏ bốn shop ở 375px qua Playwright. Hai shop bán cùng sản phẩm hiện thành hai kết quả riêng.

## Mục tiêu nghiệm thu

Sau khi cấu hình máy và Auth0 một lần, người trình diễn đăng ký lần lượt cả bốn shop trong cùng một phiên, từ 0 đến 4 shop hiển thị, không reset giữa các lượt. Với mỗi nguồn, người mua phải tìm được sản phẩm vừa nhập, chọn đúng biến thể, thêm vào giỏ, áp mã và xác nhận đơn trên trang shop. Shop thấy đúng đơn trong Portal. Đơn mô phỏng chưa thu tiền.

## Nền tảng có sẵn và điểm cần kiểm chứng

- [Stack local](../scripts/live-local.ts) đã có PostgreSQL, Web Agent, Portal, worker và mock retailer. [Shop mẫu](../scripts/shop-databases.ts) hiện dùng nguồn riêng khai báo khi khởi động. Giữ nguyên chế độ cũ.
- [Kịch bản B–E](DEMO_SCRIPT.md) có bốn cách nhập. Tài liệu ghi nhận giới hạn mua hàng cho một số nguồn. [Mock checkout](../apps/mock-retailer/commerce.ts) tra biến thể theo mã shop đã đăng ký với hệ thống bán hàng mẫu. Kiểm chứng đường nối này trước khi làm dữ liệu lớn.
- Dùng lại [bộ tạo CSV/JSON](../scripts/demo-catalog.ts), [client Push](../scripts/demo-push.ts) và [adapter PostgreSQL](ADAPTER_SETUP.md). Dùng Docker Compose cho dịch vụ phụ trợ khi cần, giữ bộ khởi chạy local hiện có. Không cần thuê máy chủ.

## Bốn shop và thao tác trên sân khấu

| Shop và mã đề xuất | Nguồn | Sản phẩm để tìm | Thao tác chứng minh đồng bộ | Mã mẫu |
|---|---|---|---|---|
| Saigon Street Style · saigon-street | CSV | Áo thun oversize | Tải file lần hai, đổi giá size M | STREET10 |
| TechZone · techzone | Push API | Tai nghe Bluetooth | Gửi toàn bộ rồi đẩy thay đổi giá một mã | TECH10 |
| DailyMart · dailymart | PostgreSQL chỉ đọc qua adapter HTTPS | Bình giữ nhiệt | Đổi tồn kho ở DB shop rồi đồng bộ | DAILY10 |
| Beauty House · beauty-house | Feed JSON qua HTTPS | Kem chống nắng | Xuất bản phiên bản mới rồi chờ worker đọc | BEAUTY10 |

Mỗi shop có một bộ dữ liệu gốc phía retailer. Từ đó tạo đầu vào catalog và dữ liệu cho mock checkout. Không lấy giá trong chỉ mục tìm kiếm làm giá chốt đơn. Khi đổi giá hoặc tồn kho, phải thay đổi ở phía shop trước. Chuẩn bị cùng một mẫu bình giữ nhiệt tại DailyMart và Saigon Street Style để so sánh giá theo shop.

## Thứ tự triển khai

### 1. Chứng minh mua được từ cả bốn nguồn

- [x] Tạo vùng dữ liệu local riêng cho demo bốn shop. Dùng một sản phẩm mỗi shop, cố ý trùng mã biến thể ở hai shop để kiểm tra cách ly.
- [x] Đưa dữ liệu qua đúng bốn luồng import. Kiểm tra mã shop từ đăng ký, nguồn, kết quả tìm kiếm đến bước tra giá của mock checkout. Không tự gắn nguồn cũ cho shop mới.
- [x] Dùng lại cơ chế tra cứu theo shop hiện có. Nếu thiếu liên kết, bổ sung ở mock retailer. Các trường đánh giá và số tiền giảm theo mã là tùy chọn.
- [x] Chạy test cho từng nguồn từ import, duyệt, bật hiển thị đến xác nhận đơn. Kiểm tra giá, shop nhận đơn, trạng thái chưa thu tiền và quyền xem đơn. Đã thử SAVE10 ở vòng đầu và dùng mã riêng từng shop ở vòng cuối.

**Điều kiện qua bước** Cả 4/4 đơn đúng shop. Thiếu liên kết phải báo lỗi, không được chuyển sang retailer mặc định. Nếu chưa đạt, ghi rõ nguồn và bước lỗi trước khi mở rộng dữ liệu.

### 2. Onboarding cả bốn shop, diễn riêng từng shop và reset an toàn

Các lệnh đã có trong package.json. Thêm `--tunnels` khi cần khởi động cả ngrok.

| Lệnh | Trạng thái mong muốn |
|---|---|
| `pnpm demo:shops` | Bốn shop đã duyệt, có chính sách và sản phẩm tìm được. Chạy lại không tạo bản sao |
| `pnpm demo:shops:onboard -- all` | Kịch bản chính. Lần đầu có đủ bốn nguồn phía retailer, chưa có shop nào đăng ký trên ShowMeOut. Chạy một lần cho cả buổi |
| `pnpm demo:shops:onboard -- saigon-street` | Diễn riêng đăng ký và tải CSV, ba shop còn lại đã hiển thị |
| `pnpm demo:shops:onboard -- techzone` | Diễn riêng đăng ký và Push API, ba shop còn lại đã hiển thị |
| `pnpm demo:shops:onboard -- dailymart` | Diễn riêng đăng ký và nối PostgreSQL qua adapter, ba shop còn lại đã hiển thị |
| `pnpm demo:shops:onboard -- beauty-house` | Diễn riêng đăng ký và nối feed JSON, ba shop còn lại đã hiển thị |
| `pnpm demo:shops:reset -- all` | Sau khi xác nhận, chỉ đưa phiên onboarding `all` về 0 shop. Với buổi diễn riêng, thay `all` bằng mã shop tương ứng. Không xóa Auth0, .env hay dữ liệu dev:live |

Tham số chọn dữ liệu khởi đầu. Lệnh chuẩn bị hệ thống bán hàng mẫu, file và dịch vụ nguồn. Người diễn tự đăng ký shop, chọn cách kết nối trên Portal và thực hiện hai lần duyệt bằng tài khoản superadmin. Không tự tạo hồ sơ, duyệt, liên kết nguồn hay nhập sản phẩm cho shop đang diễn. Thiếu tham số hoặc nhập sai mã thì in hướng dẫn và giữ nguyên dữ liệu.

#### Chuẩn bị tài khoản

- Dùng 4 tài khoản Auth0 chủ shop riêng biệt và 1 superadmin. [Ràng buộc shops_owner](../migrations/015-shops.sql) giới hạn mỗi chủ sở hữu một shop trong cùng tenant và môi trường. Có thể đăng nhập Auth0 trước, dừng ở biểu mẫu đăng ký shop.
- Tạo hồ sơ trình duyệt riêng cho từng chủ shop, superadmin và người mua để tránh dùng chung cookie. Đặt tên hồ sơ theo mã shop. Nếu chỉ có một tài khoản retailer, có thể luyện từng phiên riêng, chưa đạt nghiệm thu phiên liên tục.
- Chuẩn bị phiếu thông tin từng shop gồm tên, website khớp link sản phẩm, ngành hàng, liên hệ, chính sách và mã shop dự kiến. Kiểm tra mã Portal sinh ra khớp mã mà mock checkout nhận diện trước khi gửi.

#### Quy trình lặp lại đầy đủ cho từng shop trong phiên all

1. **Retailer** mở Portal, đăng nhập, điền hồ sơ, đồng ý điều khoản và gửi đăng ký. Cho thấy trạng thái chờ duyệt và chưa thể kết nối catalog.
2. **Superadmin** mở danh sách shop mới, kiểm tra đúng hồ sơ và duyệt. Quay lại phiên chủ shop, mở Kết nối sản phẩm.
3. **Retailer** thực hiện một trong bốn thao tác dưới đây, kiểm tra các cột mã biến thể, giá, tồn kho và xác nhận nhập. Kiểm tra số dòng thành công và lỗi.
4. **Superadmin** kiểm tra sản phẩm mới chưa hiển thị, sau đó duyệt sản phẩm của đúng shop trong Catalog moderation.
5. **Retailer** hoàn tất chính sách giao hàng và đổi trả, kiểm tra điều kiện rồi bật hiển thị với AI.
6. **Người mua** tìm món đặc trưng, kiểm tra tên shop, thử cập nhật nguồn, xác nhận giá hoặc tồn mới rồi đặt một đơn mẫu. Chủ shop kiểm tra đơn trong Portal. Giữ nguyên dữ liệu và chuyển sang tài khoản tiếp theo.

| Lượt | Chuẩn bị phía retailer | Thao tác kết nối và cập nhật tại bước 3 và 6 | Số shop hiển thị sau lượt |
|---|---|---|---|
| 1 · Saigon Street Style | CSV đầy đủ và CSV một dòng đổi giá size M | Tải file, nhập thời điểm xuất, xem trước và nhập. Tải file thứ hai ở chế độ cập nhật một phần, kiểm tra size khác giữ nguyên | 1/4 |
| 2 · TechZone | Client Push cấu hình đúng địa chỉ demo | Tạo khóa trên Portal, chuyển kín vào DEMO_PUSH_KEY, gửi toàn bộ catalog, duyệt cột đang chờ. Đẩy riêng giá tai nghe và kiểm tra lần đồng bộ | 2/4 |
| 3 · DailyMart | PostgreSQL, view chỉ đọc, adapter HTTPS và token | Nhập URL và token adapter, kiểm tra kết nối và xem trước. Đổi tồn một biến thể ở DB shop, đồng bộ lại, chọn biến thể còn hàng để mua | 3/4 |
| 4 · Beauty House | URL HTTPS của feed JSON có thời điểm xuất, bản cập nhật và lịch đọc | Nhập URL, chọn chế độ thay toàn bộ, đặt lịch và đọc thử. Xuất bản file đầy đủ mới, kiểm tra lịch sử sau lần đọc tiếp theo | 4/4 |

Không chiếu khóa hoặc token. Khi chuyển shop, kiểm tra shop trước vẫn hiển thị và chủ shop mới không thấy đơn của shop trước. Kết thúc bằng giỏ nhiều shop trong chính phiên này.

- [x] Tách dữ liệu theo chế độ để chuyển cảnh không xóa phiên cũ. Phát hiện phiên onboarding đã dùng và hướng dẫn reset rõ ràng.
- [ ] Kiểm tra trước khi chạy gồm cấu hình Auth0, quyền superadmin, kết nối worker, HTTPS và khả năng tìm sản phẩm đặc trưng từng shop đang mở. Ở đầu phiên all, 0 shop và 0 sản phẩm là kết quả đúng. Không hạ kiểm tra an toàn URL để dùng feed local.
- [ ] Dừng và chạy lại all sau lượt 2 phải tiếp tục với hai shop đã mở và hai shop chưa đăng ký. In trạng thái từng shop để người diễn biết bước tiếp theo.

**Điều kiện qua bước** Khởi động lại giữ đơn, reset trả đúng trạng thái ban đầu, từ chối reset ngoài vùng demo. Diễn thử đăng ký lần lượt từng mã shop qua Portal.

### 3. Hoàn thiện dữ liệu và giao diện mua hàng

- [ ] Chuẩn bị 30–50 sản phẩm mỗi shop, có ảnh được phép dùng, giá VND, mô tả, mã ổn định, biến thể phù hợp, hàng còn và hết, chính sách riêng.
- [x] Kiểm tra cách ghép cùng sản phẩm từ hai shop. Nếu chưa ghép được, hiển thị hai lựa chọn có tên shop rõ ràng và ghi nhận giới hạn.
- [x] Thêm điểm trung bình, số lượt và thời điểm cập nhật dưới dạng tùy chọn cho cả bốn nguồn. Gắn nhãn dữ liệu mô phỏng, ghi nguồn theo shop và ẩn khi thiếu, sai hoặc quá hạn. Không làm hỏng import vì lỗi đánh giá.
- [ ] Kiểm tra tìm kiếm tiếng Việt, hình ảnh, giỏ hàng và trang xác nhận ở màn hình máy tính và điện thoại.

**Điều kiện qua bước** Tìm được bốn sản phẩm chủ lực. Có ví dụ cùng mặt hàng khác giá, sản phẩm không có đánh giá và sản phẩm hết hàng.

### 4. Voucher riêng và checkout nhiều shop

- [x] Cấu hình sẵn một mã giảm 10% mỗi shop. Kiểm tra phạm vi shop, đơn tối thiểu và hạn dùng tại mock retailer. Giữ SAVE10 cho kịch bản cũ, không cộng dồn ngoài quy tắc.
- [ ] Cho người mua chọn hoặc bỏ mã theo shop, xem số tiền giảm và lý do mã bị từ chối. Tính lại trên máy chủ khi đổi số lượng hoặc tách đơn.
- [ ] Xác nhận một shop giữ nguyên phần giỏ còn lại. Xác nhận tất cả tạo đơn riêng, thử lại không nhân đôi. Giá đổi hoặc hết hàng phải báo trước khi xác nhận.

**Điều kiện qua bước** Tổng tiền từng shop khớp giỏ, checkout và đơn. Mã shop A không giảm tiền shop B. Quản lý chiến dịch voucher trên Portal là phần mở rộng sau khi luồng mua ổn định.

### 5. Tổng duyệt và bàn giao

- [ ] Chạy kiểm thử tích hợp theo ma trận bên dưới, sau đó chạy `pnpm check`, `pnpm contracts:check` và `pnpm test`. Ghi riêng kết quả tự động và các bước đã thao tác thật trên trình duyệt.
- [x] Cập nhật [hướng dẫn shop](DEMO_SHOPS.md) và [kịch bản diễn](DEMO_SCRIPT.md) theo kết quả thực tế, kèm file CSV, lệnh Push, vị trí lấy thông tin kết nối, cách reset và xử lý khi nguồn chậm.
- [ ] Chạy trọn phiên all sau reset, kiểm tra cả bốn lệnh diễn riêng và bản có sẵn dữ liệu. Ghi thời gian, bằng chứng đã che thông tin nhạy cảm và các giới hạn còn lại.

| Kiểm tra bắt buộc cho từng shop | CSV | Push | Adapter | Feed |
|---|---|---|---|---|
| Đăng ký, chờ duyệt, superadmin duyệt shop | ☐ | ☐ | ☐ | ☐ |
| Kết nối, xem trước, import và kiểm duyệt sản phẩm | ☐ | ☐ | ☐ | ☐ |
| Chưa đủ điều kiện thì ẩn, bật hiển thị mới tìm được | ☐ | ☐ | ☐ | ☐ |
| Sửa dữ liệu tại nguồn, đồng bộ và kiểm tra giá hoặc tồn | ☐ | ☐ | ☐ | ☐ |
| Chọn biến thể, áp mã, xác nhận và xem đúng đơn | ☐ | ☐ | ☐ | ☐ |

## Kịch bản chính và bản rút gọn

**Bản đầy đủ** Chạy all một lần, làm đủ sáu bước cho cả bốn lượt trong bảng. Dự trù 30–45 phút cộng thời gian chờ đồng bộ. Kiểm tra thời hạn giá trước giỏ cuối buổi. Theo [kịch bản hiện có](DEMO_SCRIPT.md), giá CSV và Push có thể hết hạn sau 15 phút. Khi cần, xuất và gửi lại dữ liệu mới từ shop, không kéo dài hạn bằng dữ liệu cũ. Có thể tranh thủ thời gian chờ feed để làm bước này.

**Bản rút gọn 12 phút** Dùng khi chỉ muốn giới thiệu một cách kết nối. Bản này không thay thế nghiệm thu bốn lượt.

1. **2 phút** Người mua tìm sản phẩm, so sánh hai shop, thêm hàng từ hai shop vào giỏ.
2. **3 phút** Áp voucher, xác nhận một đơn, kiểm tra giỏ còn lại và đơn trên Portal.
3. **5 phút** Chuyển sang phiên onboarding đã chuẩn bị. Đăng ký TechZone, duyệt tài khoản, Push, duyệt sản phẩm và bật hiển thị.
4. **2 phút** Tìm tai nghe vừa nhập, đẩy giá mới, đồng bộ rồi kiểm tra số tiền khi đặt đơn. Chuẩn bị ba nguồn khác để đổi kịch bản theo đối tượng xem.

Thời lượng là mục tiêu để diễn tập. Nếu đồng bộ chậm, mở lịch sử import và dùng phiên có sẵn dữ liệu cho phần mua hàng, ghi nhận bước chưa hoàn tất.

Ngoài phạm vi lượt này gồm thanh toán thật, voucher do ShowMeOut tài trợ, đánh giá từ người mua thật, KiotViet và triển khai public.
