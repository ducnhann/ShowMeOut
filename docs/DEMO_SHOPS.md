# Shop riêng cho từng retailer (demo)

ShowMeOut có một super admin quản lý chung. Mỗi retailer tự đăng ký ("Become a seller"), có workspace riêng, và giữ sản phẩm trong database riêng của mình. Giỏ hàng, checkout và đơn hàng vẫn chạy trên engine chung, nhưng được tách theo shop (phương án A).

## Khi chạy `pnpm dev:live`

Stack tự dựng 3 database shop trong cùng Postgres local, mỗi database có dữ liệu riêng:

| Mã shop | Tên | Database | Sản phẩm |
|---|---|---|---|
| `saigon-street` | Saigon Street Style | `showmeout_shop_saigon_street` | áo thun oversize, quần cargo, mũ bucket |
| `hanoi-denim` | Hanoi Denim Co. | `showmeout_shop_hanoi_denim` | quần jeans, áo khoác denim, chân váy denim |
| `dalat-knit` | Da Lat Knitwear | `showmeout_shop_dalat_knit` | cardigan len, mũ len, khăn |

- Mỗi shop có một feed server riêng chạy trên `127.0.0.1`. Token của feed chỉ tồn tại trong lần chạy đó, không lưu vào database của ShowMeOut.
- Database được lưu cùng `.cache/live` và còn lại sau khi khởi động lại. Dữ liệu mẫu đổi thì được ghi thành revision mới.
- Muốn tắt các shop này thì đặt `LIVE_SHOPS=0`.
- Dữ liệu mẫu nằm ở `packages/contracts/demo-shops.ts`.

## Luồng demo

1. **Đăng ký:** mở portal, bấm **Become a seller** ở trang đăng xuất và đăng nhập Auth0 bằng một tài khoản mới. Điền form với **mã shop đúng một trong 3 mã ở trên** (đừng để trống ô này), website, ngành hàng, rồi đồng ý điều khoản.
2. **Duyệt shop:** đăng nhập super admin, vào **Retailers > New shops**. Bấm Approve, hoặc Reject kèm lý do để shop sửa và gửi lại.
3. **Workspace riêng:** tài khoản shop thấy "SHOP ADMIN · mã shop" và chỉ có Overview, Catalog connection, Orders, Store policies, Staff. Kênh AI, checkout policy và feed chung đều bị chặn.
4. **Nối catalog:** ở Catalog connection, shop thấy nguồn của chính mình. Bấm Preview, Approve, Import, và vài giây sau import chạy xong.
5. **Duyệt sản phẩm:** sản phẩm mới của shop ở trạng thái **Waiting for review** và chưa hiện cho người mua. Super admin vào **Catalog moderation**, lọc "Waiting for review", rồi Approve (hoặc Reject).
6. **Chính sách và bật hiển thị:** shop điền Giao hàng và Đổi trả ở **Store policies**, rồi vào **Kiểm tra & xem thử**, xác nhận số sản phẩm và bấm **Hiển thị shop với AI**. Chưa làm bước này thì người mua chưa tìm thấy sản phẩm của shop. Shop đã chạy từ trước khi cập nhật vẫn hiển thị, không cần bấm.
7. **Mua:** tìm sản phẩm trên web agent hoặc Claude. Giá và tồn kho khi thêm vào giỏ và checkout được đọc từ database của đúng shop đó. Đơn hàng mang mã shop nên hiện ở Orders của shop đó, không hiện ở shop khác.
8. **Nhân viên:** người khác đăng nhập và mở mục "Xin tham gia bằng mã shop". Chủ shop duyệt họ ở tab **Staff**.

## Giới hạn hiện tại

- Mỗi shop chỉ giữ sản phẩm trong database riêng. Giỏ hàng, checkout và đơn hàng vẫn ở engine chung, tách theo shop.
- Nguồn catalog của shop được khai báo khi khởi động stack, chưa nhập được từ portal.
- Công tắc từng kênh AI và checkout policy vẫn là cài đặt chung của retailer. Mỗi shop chỉ tự bật hoặc tạm dừng việc hiển thị của mình.
