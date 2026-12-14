# Nối catalog bằng đường dẫn file tự cập nhật

Dùng cách này khi phần mềm của bạn tự xuất sản phẩm ra một đường dẫn HTTPS cố định. ShowMeOut đọc đường dẫn đó theo lịch, mặc định mỗi giờ.

## Nối lần đầu

1. Vào **Catalog connection → Đường dẫn file tự cập nhật**, nhập đường dẫn, cách áp dụng và lịch đọc.
2. Bấm **Lưu và đọc thử**. Chọn cột nếu file không dùng tên cột của file mẫu.
3. Xem trước rồi bấm **Xác nhận nhập**. Từ đó ShowMeOut tự đọc theo lịch.

Sau khi feed chạy, bạn chỉ đổi được lịch đọc và header `Authorization`. Đổi cách đọc file cần ShowMeOut hỗ trợ. Đổi sang đường dẫn khác là [đổi nguồn](PORTAL_GUIDE.md#đổi-nguồn-sản-phẩm): chỉ feed JSON có `total` và chứa toàn bộ catalog mới thay được nguồn đang dùng.

## Yêu cầu với đường dẫn

- HTTPS, truy cập được từ Internet, trả thẳng file với mã 200. Trang đăng nhập, trang xem trước và chuyển hướng bị từ chối.
- Không nén, tối đa 10 MB và 10.000 dòng, UTF-8.
- Không đặt khóa trong đường dẫn. Nếu cần xác thực, nhập giá trị header `Authorization`. Giá trị này được mã hóa và không hiện lại.
- Nếu máy chủ hỗ trợ `ETag` hoặc `Last-Modified`, ShowMeOut chỉ tải lại khi file đổi.

## Định dạng

**CSV**: giống [file mẫu](templates/catalog-template.csv). Tên cột khác được chọn một lần trong Portal.

**JSON**: một mảng sản phẩm, hoặc một object như dưới đây. Tên trường theo [RETAILER_CONTRACT.md](RETAILER_CONTRACT.md), `gia_ban` là chuỗi số đồng nguyên. `revision` trong từng dòng không được dùng.

```json
{
  "observed_at": "2026-12-14T08:30:00+07:00",
  "total": 1,
  "items": [
    {"ma_san_pham": "AO-01", "ma_bien_the": "AO-01-M", "ten": "Áo thun trắng, size M", "gia_ban": "150000", "tien_te": "VND",
     "ton_kho": "con_hang", "url": "https://shop.example/ao-01", "anh": "https://shop.example/ao-01.jpg",
     "thuoc_tinh": {"kich_co": "M", "mau": "Trắng"}}
  ]
}
```

## Thời điểm xuất file và giá

Giá và tồn kho chỉ hiện trong 15 phút kể từ thời điểm xuất file. Feed đọc mỗi giờ vì vậy ẩn giá ít nhất 45 phút trong mỗi giờ, và người mua thấy "Xem giá tại cửa hàng". Muốn giá hiện liên tục, tổng thời gian từ lúc xuất, đọc đến lúc nhập xong phải dưới 15 phút.

- CSV: thêm một cột ghi thời điểm xuất, cùng một giá trị ở mọi dòng, dạng `2026-12-14T08:30:00+07:00`, rồi nhập tên cột đó trong Portal.
- JSON: dùng `observed_at`.
- Không có thời điểm: file vẫn cập nhật tên, ảnh và mô tả, nhưng không đổi giá và tồn kho đang có. Sản phẩm mới chưa hiện giá. `Last-Modified` không được coi là thời điểm xuất, trừ khi super admin đã kiểm tra phần mềm xuất file và bật `exporterSetsLastModified`.

| File đọc được | Kết quả |
| --- | --- |
| Máy chủ trả 304, hoặc cùng thời điểm và cùng nội dung | Nothing new. Giá không được gia hạn |
| Thời điểm mới hơn | Nhập |
| Cùng thời điểm, nội dung khác | Từ chối: `same_revision_conflict` |
| Thời điểm cũ hơn | Từ chối: `older_observation` |
| Không có thời điểm, nội dung đã từng nhập | Từ chối: `undated_replay` |

## Sản phẩm không còn bán

Mặc định, sản phẩm vắng mặt trong file được giữ nguyên, nên CSV không gỡ được sản phẩm. Hãy ghi `tam_het` cho sản phẩm ngừng bán.

Chế độ **Thay toàn bộ catalog** gỡ sản phẩm vắng mặt, và mã đã gỡ không dùng lại được. Chế độ này chỉ nhận JSON có `total` bằng đúng số dòng, và mọi dòng phải đọc được mã phân loại. Mỗi lần đọc đều kiểm tra lại. Lần thiếu bằng chứng bị từ chối và catalog giữ nguyên.

## Khi có lỗi

**Import history → Sync history** ghi mọi lần đọc trong 90 ngày, kèm file CSV các dòng lỗi. Sau ba lần lỗi liên tiếp, nguồn chuyển sang **Failing** và Portal hiện một thông báo.
