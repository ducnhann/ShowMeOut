# Shop riêng cho từng retailer (demo)

## Demo bốn phương thức kết nối

| Mục tiêu | Lệnh |
|---|---|
| Đăng ký cả bốn shop trong một buổi | `pnpm demo:shops:onboard -- all` |
| Diễn riêng CSV | `pnpm demo:shops:onboard -- saigon-street` |
| Diễn riêng Push API | `pnpm demo:shops:onboard -- techzone` |
| Diễn riêng PostgreSQL | `pnpm demo:shops:onboard -- dailymart` |
| Diễn riêng feed JSON | `pnpm demo:shops:onboard -- beauty-house` |
| Mua ngay với 120 sản phẩm nhập sẵn | `pnpm demo:shops` |
| Làm lại phiên đăng ký bốn shop | Dừng bằng Ctrl+C, chạy `pnpm demo:shops:reset -- all`, nhập `all` để xác nhận, rồi chạy lại lệnh onboarding |

Trong chế độ riêng, ba shop khác đã có sẵn. Các shop tạo sẵn dùng chủ shop mô phỏng nội bộ. Để xem đơn qua bốn tài khoản chủ shop thật, dùng chế độ `all`. Mỗi chế độ có dữ liệu độc lập và giữ tiến độ khi dừng. Reset chọn vùng dữ liệu mới, giữ bản cũ trên đĩa, kể cả tệp khóa. Thay `all` trong lệnh reset bằng mã shop hoặc `ready` cho đúng phiên. Không chạy reset của dev:live.

### Trước khi diễn

- Dùng cấu hình .env của dev:full với APP_ENVIRONMENT=demo, UCP_COMMERCE_DEMO=enabled, Web Agent, Portal, Auth0 và superadmin. Các cổng local cần trống gồm 3100, 3101, 3200, 3201 và 3104 (hộp thư thử, không dùng khi đã cài SMTP). Chỉ chạy một stack tại một thời điểm.
- Với `MCP_COMMERCE_DEMO=enabled`, `pnpm demo:shops` tự bật kênh Claude mỗi lần khởi động phiên có sẵn dữ liệu. Phiên `demo:shops:onboard` giữ nguyên thiết lập Claude. Trong Claude, thêm URL `<PUBLIC_ORIGIN>/mcp` vào Settings → Connectors một lần và bật connector trong cuộc trò chuyện.
- Lệnh mặc định khởi động local, không tự công khai dịch vụ. Để thao tác từ trình duyệt, cần các tên miền HTTPS trong .env trỏ đúng bốn cổng. Nếu chưa có tunnel và muốn mở ngrok, thêm `--tunnels` như `pnpm demo:shops:onboard -- all --tunnels` hoặc `pnpm demo:shops -- --tunnels`. Dùng cấu hình ngrok của dev:full. Tham số này mở dịch vụ ra Internet trong lúc chạy.
- Chuẩn bị bốn tài khoản Auth0 chủ shop khác nhau, một superadmin và phiên khách. Dùng sáu hồ sơ trình duyệt độc lập. Mở PORTAL_ORIGIN cho các tài khoản quản trị và CLIENT_ORIGIN cho khách.
- Terminal in thư mục phiên `.cache/demo-shops/<chế độ>/<UUID>`, địa chỉ adapter và feed. Token adapter nằm trong `adapter-token.txt`. Tạo `push-key.txt` trong cùng thư mục, chỉ chứa khóa do TechZone cấp. Không đưa các tệp này lên slide hay Git. Thu hồi khóa Push trong Portal sau buổi diễn.
- Gõ các từ lệnh `csv`, `csv-price`, `push`, `push-price`, `stock`, `feed` trực tiếp vào terminal đang chạy. Chúng thay đổi dữ liệu ở shop. Nếu Push lỗi sau khi đổi giá, gõ `push` để gửi lại toàn bộ, không tăng giá lần nữa.
- Mỗi shop có 30 sản phẩm với hình minh họa SVG và giá VND. Điểm đánh giá mô phỏng từ các cột `rating`, `review_count`, `rating_updated_at` (ISO 8601) bị ẩn khi thiếu, sai, ở tương lai hoặc quá 30 ngày. Cột CSV dùng đúng ba tên này. Adapter cho chọn ba cột ở bước mapping.
- Mỗi voucher giảm 10% trên phần còn lại sau khuyến mãi tự động, yêu cầu tạm tính shop từ 100.000đ, hạn 30 ngày từ khi tạo dữ liệu. SAVE10 có ưu tiên nếu nhập cùng lúc, nên bỏ mã đó trước khi thử mã shop. Sau 30 ngày, reset phiên demo để tạo bộ dữ liệu mới.

Mở [kịch bản trình diễn](DEMO_SCRIPT.md) để thực hiện lần lượt cả bốn lượt. Các URL sản phẩm .example là dữ liệu mô phỏng. Trang xác nhận đơn dùng retailer mẫu.

## Stack dev:live cũ

ShowMeOut có một super admin quản lý chung. Mỗi retailer tự đăng ký ("Become a seller"), có workspace riêng, và giữ sản phẩm trong database riêng của mình. Giỏ hàng, checkout và đơn hàng vẫn chạy trên engine chung, nhưng được tách theo shop (phương án A).

## Ba cửa hàng có tài khoản riêng

`pnpm dev`, `dev:full` và `dev:live` tự dựng Mây Studio (`may-studio`), Street Style Shop (`street-style`) và Saigon Basics (`saigon-basics`). Mỗi cửa hàng có database và tài khoản riêng, tự nhập hàng và hiển thị sẵn. Super admin không thấy đơn của cửa hàng nào, chỉ duyệt shop, sản phẩm và khiếu nại.

1. Trong `.env`, đặt `DEMO_STORE_EMAILS=may-studio=...,street-style=...,saigon-basics=...` với ba email khác nhau và khác email super admin, rồi khởi động lại stack.
2. Mở Portal bằng hồ sơ trình duyệt riêng, đăng ký hoặc đăng nhập Auth0 bằng email đó. Nếu tạo bằng mật khẩu, bấm link xác thực trong thư của Auth0 trước.
3. Portal mở thẳng cửa hàng. Đơn mới được gửi về email đó khi đã cài SMTP.

## Khi chạy `pnpm dev:live`

Stack tự dựng 3 database shop trong cùng Postgres local, mỗi database có dữ liệu riêng:

| Mã shop | Tên | Database | Sản phẩm |
|---|---|---|---|
| `saigon-street` | Saigon Street Style | `showmeout_shop_saigon_street` | áo thun oversize, quần cargo, mũ bucket |
| `hanoi-denim` | Hanoi Denim Co. | `showmeout_shop_hanoi_denim` | quần jeans, áo khoác denim, chân váy denim |
| `heycupie` | HeyCupie | `showmeout_shop_heycupie` | cardigan len, áo len, mũ len, khăn |

- Mỗi shop có một feed server riêng chạy trên `127.0.0.1`. Token của feed chỉ tồn tại trong lần chạy đó, không lưu vào database của ShowMeOut.
- Database được lưu cùng `.cache/live` và còn lại sau khi khởi động lại. Dữ liệu mẫu đổi thì được ghi thành revision mới.
- `heycupie` là Da Lat Knitwear đổi tên. Shop này có web riêng ở cổng 3103, được đăng ký và bật sẵn, và khách mua trên web đó. Xem [HEYCUPIE.md](HEYCUPIE.md).
- Muốn tắt các shop này thì đặt `LIVE_SHOPS=0`. Web HeyCupie cũng tắt theo.
- Dữ liệu mẫu nằm ở `packages/contracts/demo-shops.ts`.

## Luồng demo

1. **Đăng ký:** mở portal, bấm **Become a seller** ở trang đăng xuất và đăng nhập Auth0 bằng một tài khoản mới. Điền form với **mã shop `saigon-street` hoặc `hanoi-denim`** (đừng để trống ô này), chọn nơi khách đặt hàng là ShowMeOut, chọn ngành hàng, rồi đồng ý điều khoản.
2. **Duyệt shop:** đăng nhập super admin, vào **Retailers > New shops**. Bấm Approve, hoặc Reject kèm lý do để shop sửa và gửi lại.
3. **Workspace riêng:** tài khoản shop thấy "SHOP ADMIN · mã shop" và chỉ có Overview, Catalog connection, Orders, Store policies, Staff. Kênh AI, checkout policy và feed chung đều bị chặn.
4. **Nối catalog:** ở Catalog connection, shop thấy nguồn của chính mình. Bấm Preview, Approve, Import, và vài giây sau import chạy xong.
5. **Duyệt sản phẩm:** sản phẩm mới của shop ở trạng thái **Waiting for review** và chưa hiện cho người mua. Super admin vào **Catalog moderation**, lọc "Waiting for review", rồi Approve (hoặc Reject).
6. **Chính sách và bật hiển thị:** shop điền Giao hàng và Đổi trả ở **Store policies**, rồi vào **Kiểm tra & xem thử**, xác nhận số sản phẩm và bấm **Hiển thị shop với AI**. Chưa làm bước này thì người mua chưa tìm thấy sản phẩm của shop. Shop đã chạy từ trước khi cập nhật vẫn hiển thị, không cần bấm.
7. **Mua:** tìm sản phẩm trên web agent hoặc Claude. Giá và tồn kho khi thêm vào giỏ và checkout được đọc từ database của đúng shop đó. Đơn hàng mang mã shop nên hiện ở Orders của shop đó, không hiện ở shop khác. Với HeyCupie, sản phẩm không vào giỏ: khách bấm **Chuyển sang trang cửa hàng** và mua tiếp ở đúng trang sản phẩm đó.
8. **Xử lý đơn:** khách nhập thông tin, nhập mã gửi qua email rồi gửi yêu cầu. Shop mở **Orders**, mục **Đơn cần xử lý**, nhập phí giao và nhận đơn. Khách mở link trong email để đồng ý giá cuối, shop báo đã gửi, khách bấm **Đã nhận hàng**. Khi chưa cài SMTP, đọc mọi email ở hộp thư thử `http://127.0.0.1:3104`. Chi tiết: [ADR 0014](adr/0014-pay-on-delivery-through-an-order-link.md).
9. **Nhân viên:** người khác đăng nhập và mở mục "Xin tham gia bằng mã shop". Chủ shop duyệt họ ở tab **Staff**.

## Giới hạn hiện tại

- Mỗi shop chỉ giữ sản phẩm trong database riêng. Giỏ hàng, checkout và đơn hàng vẫn ở engine chung, tách theo shop.
- Shop chỉ nhập file được tính giá theo lần nhập gần nhất, không có khuyến mãi mẫu.
- Đơn COD không trừ tồn kho. Shop kiểm tra hàng rồi mới nhận đơn, hoặc từ chối kèm lý do.
- Nguồn catalog của shop được khai báo khi khởi động stack, chưa nhập được từ portal.
- Công tắc từng kênh AI và checkout policy vẫn là cài đặt chung của retailer. Mỗi shop chỉ tự bật hoặc tạm dừng việc hiển thị của mình.
