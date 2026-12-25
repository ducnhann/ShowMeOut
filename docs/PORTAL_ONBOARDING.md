# Onboarding shop mới: đặc tả

> Bản nháp 1, 2026-12-14 (P1-12). nhan đã duyệt hướng đi và yêu cầu làm tiếp không chờ review. Câu chữ và điều khoản dưới đây nhan có thể đổi bất kỳ lúc nào.

Một shop mới đi qua bảy bước theo đúng thứ tự, bằng tiếng Việt:

`1 Tài khoản › 2 Thông tin shop › 3 Chờ duyệt › 4 Kết nối sản phẩm › 5 Chính sách › 6 Kiểm tra & xem thử › 7 Bật kênh AI`

Nguyên tắc:

- Trạng thái mỗi bước tính từ dữ liệu thật ở mỗi lần mở trang. Không lưu cờ "đã xong bước".
- Portal không chạy script. Gợi ý, kiểm tra trùng và cảnh báo hiện sau khi bấm gửi. Dữ liệu đã nhập được giữ lại.
- Khi một dữ liệu không đọc được, bước đó ghi "Chưa kiểm tra được", không ghi là xong.

## Trạng thái bước

| Trạng thái | Ký hiệu | Ý nghĩa |
| --- | --- | --- |
| Xong | ✓ | Điều kiện của bước đã đạt |
| Cần làm | ● | Bước đầu tiên chưa đạt |
| Cần sửa | ! | Bước đã từng làm nhưng hiện không đạt, ví dụ bị từ chối |
| Chưa tới | ○ | Phải xong bước trước |
| Chưa kiểm tra được | ? | Không đọc được dữ liệu |

| Bước | Xong khi |
| --- | --- |
| 1 Tài khoản | Đã đăng nhập |
| 2 Thông tin shop | Đã gửi đăng ký và không bị từ chối |
| 3 Chờ duyệt | Super admin đã duyệt shop (B1) |
| 4 Kết nối sản phẩm | Có nguồn đang dùng và ít nhất một lần nhập thành công (B2) |
| 5 Chính sách | Đã điền Giao hàng và Đổi trả (B4) |
| 6 Kiểm tra & xem thử | Không còn mục chặn nào |
| 7 Bật kênh AI | Shop đang hiển thị với AI |

Trước khi được duyệt, thanh bên trái chỉ có **Portal access** (P1-19).

## Bước 1 và 2: Đăng ký

```
┌ 1 Tài khoản ✓ › 2 Thông tin shop ● › 3 Chờ duyệt ○ › … ┐
│ Đăng ký shop trên ShowMeOut                             │
│ Đăng nhập bằng  Lan Nguyễn · lan@…    [Đăng xuất]        │
│ Tên shop *            Mã shop                           │
│ Khách đặt hàng ở đâu *  [chọn ▾]   Website của shop     │
│ Ngành hàng chính *  [chọn ▾]                            │
│ Số sản phẩm ước tính  Mã số thuế                        │
│ Người liên hệ *       Email *             Điện thoại *  │
│ ☐ Tôi đồng ý Điều khoản ShowMeOut cho kênh AI (bản …)   │
│ [Gửi đăng ký]                                           │
│ Là nhân viên của một shop đã có? Xin tham gia bằng mã   │
└─────────────────────────────────────────────────────────┘
```

| Trường | Quy tắc | Trợ giúp |
| --- | --- | --- |
| Tên shop * | 2–120 ký tự | |
| Mã shop | 3–40 ký tự `a-z 0-9 -`. Để trống thì tạo từ tên: bỏ dấu, chữ thường, nối bằng dấu gạch | "Mã này đại diện cho shop trong tìm kiếm, đơn hàng và chính sách. Để trống để ShowMeOut tạo từ tên shop." |
| Khách đặt hàng ở đâu * | Qua ShowMeOut, hoặc trên web của shop | "Đổi được sau trong Portal." |
| Website | Địa chỉ HTTPS công khai. Chỉ lưu tên miền. Bắt buộc khi khách mua trên web của shop | "Bắt buộc nếu khách mua trên web của shop…" |
| Ngành hàng chính * | Một mục trong danh sách | |
| Số sản phẩm ước tính | Dưới 1.000 · 1.000–10.000 · Trên 10.000 | |
| Mã số thuế | 10 số, hoặc 10 số và 3 số chi nhánh. Không bắt buộc, không xác minh | |
| Người liên hệ *, Email *, Điện thoại * | Như hiện có. Email điền sẵn từ tài khoản khi có | |
| Đồng ý điều khoản * | Lưu số phiên bản và thời điểm | Có link mở điều khoản |

Danh sách ngành hàng: Thời trang, Giày dép, Túi và phụ kiện, Mỹ phẩm, Thể thao, Đồ gia dụng, Điện tử, Mẹ và bé, Sách và văn phòng phẩm, Thực phẩm, Khác, và nhóm hạn chế: Rượu bia, Thuốc lá, Thuốc và thực phẩm chức năng, Vũ khí, Nội dung người lớn.

Thông báo:

- Mã trùng: "Mã shop này đã có người dùng. Thử: `{mã}-2`."
- Ngành hạn chế: "Sản phẩm thuộc nhóm này có thể không được hiển thị với AI. ShowMeOut xem xét từng trường hợp." Không chặn đăng ký.
- Trên 10.000 sản phẩm: "Bản demo nhận tối đa 10.000 phân loại cho mỗi shop."
- Không hiện mã đăng nhập dạng `google-oauth2|…`. Không có tên và email thì ghi "Tài khoản của bạn".

## Bước 3: Chờ duyệt

- Tiêu đề: "Đang chờ ShowMeOut duyệt". Nội dung: "Đã gửi lúc {giờ}. Trang này hiện kết quả khi có quyết định." Kèm nội dung đã gửi.
- Bị từ chối: "Đăng ký bị từ chối", lý do, và form điền sẵn với nút "Sửa và gửi lại".
- "Chuẩn bị trong lúc chờ": tải file CSV mẫu, và ba lưu ý: ảnh và đường dẫn phải là HTTPS; giá là số nguyên VND; mỗi phân loại có một mã không đổi.
- Không nhập sản phẩm trước khi được duyệt.

## Bước 4 và 5

- Bước 4 mở trang Catalog connection hiện có (P1-07). Sau lần nhập đầu hiện: "{n} phân loại đã nhận · {m} dòng lỗi".
- Bước 5 mở trang Store policies. Giao hàng và Đổi trả là bắt buộc để lên kênh AI. Giải thích đúng với hệ thống hiện tại: khách đọc nội dung này trên trang thanh toán của shop; trong khung chat, AI trả lời theo điều khoản chung của ShowMeOut. (Câu cũ ghi AI dùng nội dung này để trả lời khách là sai, đã bỏ ở batch O.)

## Bước 6: Kiểm tra và xem thử

Quy tắc nằm ở `packages/contracts/readiness.ts`. Phân loại **hợp lệ** khi có tên, ảnh HTTPS và giá lớn hơn 0. Đường dẫn được để trống, nếu có thì phải là HTTPS. Shop bán trên web riêng cần đường dẫn thuộc website đã khai ([ADR 0013](adr/0013-where-a-buyer-finishes-an-order.md)), đổi ở mục **Khách đặt hàng ở đâu** của trang này.

| Mã | Câu hiện cho shop | Nút "Sửa" |
| --- | --- | --- |
| B1 | Shop chưa được ShowMeOut duyệt | Portal access |
| B2 | Chưa có nguồn sản phẩm đang chạy với một lần nhập thành công | Catalog connection |
| B3 | Chưa có sản phẩm hợp lệ nào được duyệt | Import history, hoặc "Chờ ShowMeOut duyệt" |
| B4 | Chưa điền chính sách Giao hàng hoặc Đổi trả | Store policies |
| B5 | Chưa đồng ý bản điều khoản hiện tại | Ô đồng ý ngay tại trang |
| W1 | {n} phân loại đang ẩn giá vì dữ liệu cũ | Catalog connection |
| W2 | {n} đường dẫn sản phẩm không thuộc website đã khai | danh sách CSV |
| W3 | {n} phân loại thiếu danh mục, kích cỡ hoặc màu | danh sách CSV |
| W4 | {n} phân loại có từ thuộc nhóm hạn chế | danh sách CSV |
| W5 | {n} sản phẩm đang chờ ShowMeOut duyệt | không có |

Không đọc được chính sách thì trang ghi "Chưa kiểm tra được", không ghi là thiếu, và shop chưa được coi là sẵn sàng. B1–B5 chặn. W1–W5 chỉ là cảnh báo. Khi shop chưa khai website, W2 ghi "Chưa khai website nên chưa đối chiếu được đường dẫn".

Điểm chất lượng (0–100) là trung bình điểm các phân loại, **chỉ để tham khảo, không chặn**:

| Tiêu chí | Điểm |
| --- | --- |
| Ảnh HTTPS | 20 |
| Giá lớn hơn 0 và còn hiệu lực | 20 |
| Tên rõ: từ 10 ký tự, không viết hoa toàn bộ, không chỉ là mã | 15 |
| Đường dẫn HTTPS thuộc website của shop | 15 |
| Biết còn hàng hay hết hàng, và dữ liệu còn hiệu lực | 10 |
| Có danh mục | 10 |
| Có kích cỡ hoặc màu khi sản phẩm có nhiều phân loại | 10 |

Từ 80: "Tốt". 50–79: "Cần cải thiện". Dưới 50: "Yếu". Chưa khai website thì tiêu chí đường dẫn chỉ xét HTTPS.

**Nhóm hạn chế (W4).** So khớp nguyên từ, không phân biệt hoa thường, trên tên phân loại, tên chung của sản phẩm, danh mục, chất liệu, dáng và mô tả. Danh sách chỉ gợi ý; super admin quyết định. Nhóm: rượu bia, thuốc lá và thuốc lá điện tử, thuốc kê đơn, vũ khí, nội dung người lớn, cờ bạc. Cụm nhiều tiếng cũng được so khi viết không dấu ("thuoc la"). Từ ngắn dễ nhầm không được dùng riêng (ví dụ "bia" trong "bìa", "thuốc" trong "thuốc nhuộm").

**Xem thử như AI.** Ô câu hỏi, ví dụ lấy từ danh mục của shop. Dùng đúng hàm tìm kiếm của kênh AI, chỉ trên sản phẩm của shop, không gọi mô hình AI nào. Trang ghi rõ: "Đây là dữ liệu AI nhận được, không phải câu trả lời của AI."

- Phần 1, thẻ sản phẩm: ảnh, tên, giá hoặc "Xem giá tại cửa hàng", tình trạng, link.
- Phần 2, dữ liệu AI nhận: JSON.
- Sản phẩm chưa duyệt có nhãn "Chưa hiển thị với AI — chờ duyệt". Sản phẩm bị ẩn hoặc gỡ không xuất hiện.
- Không có kết quả: "Không tìm thấy sản phẩm phù hợp. Thử từ khác, hoặc kiểm tra tên và danh mục."

## Bước 7: Bật kênh AI

| Trạng thái shop | Khi nào | Nút |
| --- | --- | --- |
| Chưa sẵn sàng | Còn mục chặn | Khóa, kèm danh sách lý do |
| Sẵn sàng | Không còn mục chặn, chưa bật | "Hiển thị shop với AI" |
| Đang hiển thị với AI | Đã bật | "Tạm dừng" |
| Tạm dừng | Shop tự tắt | "Hiển thị lại" |

- Xác nhận trước khi bật: "{n} sản phẩm sẽ được AI tìm thấy." API tự kiểm tra lại mục chặn, không chỉ giao diện.
- Tạm dừng có tác dụng ngay với tìm kiếm và sản phẩm. Mỗi lần đổi đều được ghi lại.
- Công tắc kênh chung (Claude, web agent) vẫn do super admin giữ. Kênh chung đang tắt thì trang ghi: "ShowMeOut đang tắt kênh này cho mọi shop."
- Shop đã có trước khi có cổng này giữ nguyên trạng thái đang hiển thị. Mục chặn mới phát sinh không tự tắt shop đang hiển thị, chỉ hiện cảnh báo.
- Sau khi bật, trang chủ là Tổng quan.

## Super admin

- Danh sách shop thêm: bước hiện tại, điểm, số mục chặn, trạng thái hiển thị.
- **Duyệt tất cả sản phẩm đạt chuẩn**: chọn một shop, xem danh sách và số lượng chính xác, rồi xác nhận. Đạt chuẩn là đang chờ duyệt, mọi phân loại hợp lệ như B3 và không dính W4. Chỉ đúng danh sách đã xem được duyệt; danh sách thay đổi thì phải xem lại. Sản phẩm đã ẩn hoặc gỡ không bị động tới. Duyệt tay từng sản phẩm vẫn giữ.

## Điều khoản ShowMeOut cho kênh AI (bản nháp 2026-12-14)

Khác với điều khoản dành cho người mua (`platform-policy.ts`). Văn bản trong code là bản gốc; đổi nội dung thì tăng số phiên bản và shop phải đồng ý lại trước lần bật kênh tiếp theo.

1. **Dự án trình diễn.** ShowMeOut là đồ án đại học. Không có thanh toán thật và không giao hàng thật.
2. **Dữ liệu sản phẩm.** Shop cho phép ShowMeOut lưu và hiển thị tên, ảnh, giá, tình trạng và đường dẫn sản phẩm cho trợ lý AI và người mua qua các kênh đã bật.
3. **Tính chính xác.** Shop chịu trách nhiệm về nội dung, giá, tình trạng hàng và quyền dùng hình ảnh. Giá quá cũ sẽ bị ẩn.
4. **Sản phẩm bị hạn chế.** Shop không đăng hàng bị pháp luật cấm. ShowMeOut có thể từ chối, ẩn hoặc gỡ sản phẩm và nêu lý do.
5. **Giới hạn của AI.** Trợ lý AI có thể diễn đạt sai. Trang của shop là nguồn cuối cùng về giá và điều kiện bán.
6. **Dừng bất kỳ lúc nào.** Shop có thể tạm dừng hiển thị. Nội dung trợ lý đã trả lời trước đó không thu hồi được.
7. **Thông tin liên hệ.** Tên, email và số điện thoại chỉ dùng để xét duyệt và liên hệ về shop.
