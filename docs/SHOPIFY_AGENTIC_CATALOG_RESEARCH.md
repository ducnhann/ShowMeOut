# Shopify Agentic plan và đồng bộ catalog bằng tệp

Ngày đối chiếu 13/12/2026. Phạm vi là lập kế hoạch cho ShowMeOut.

## Shopify hướng dẫn gì?

[Hướng dẫn thiết lập Agentic plan](https://help.shopify.com/en/manual/online-sales-channels/agentic-storefronts/agentic-plan-setup) phân biệt theo tốc độ thay đổi dữ liệu.

- Catalog nhỏ, ít thay đổi có thể nhập CSV định kỳ trong Shopify Admin. Mỗi lần nhập chỉ phản ánh dữ liệu đã xuất ra tệp.
- Catalog lớn, giá hoặc tồn kho đổi thường xuyên nên dùng GraphQL Admin API hoặc webhook. Hướng dẫn đề cập đến `productSet` và việc đồng bộ từ hệ thống quản lý thông tin sản phẩm (PIM) theo lịch hoặc theo yêu cầu.
- [Trang Agentic plan](https://www.shopify.com/agentic-plan) mô tả việc phân phối dữ liệu sản phẩm theo thời gian thực đến kênh AI. Tài liệu trên chưa xác nhận Shopify tự theo dõi tệp Excel trên máy retailer hay cam kết độ trễ từ lúc sửa tệp đến lúc AI hiển thị.

Hai thực hành có thể học từ các tài liệu Shopify liên quan, ngoài hướng dẫn riêng của Agentic plan.

- [CSV tồn kho](https://help.shopify.com/en/manual/products/inventory/getting-started-with-inventory/inventory-csv) cho phép kiểm tra lượng tồn khi xuất tệp bằng `On hand (current)` trước khi áp dụng `On hand (new)`. Nếu số hiện tại đã thay đổi, Shopify bỏ qua dòng xung đột. Đây là cách ngăn ghi đè bằng bản cũ.
- [Thực hành webhook](https://shopify.dev/docs/apps/build/webhooks/best-practices) khuyến nghị đối soát định kỳ để phát hiện sự kiện bị bỏ sót.

## Đề xuất cho ShowMeOut

1. Cho retailer chọn nhập một lần hoặc kết nối nguồn tự cập nhật. Với CSV/XLSX tải lên thủ công, hiển thị thời điểm xuất, lần nhập thành công và người chịu trách nhiệm cập nhật. Mặc định chỉ cập nhật các dòng có trong tệp. Chỉ cho phép thay toàn bộ sau khi xác nhận phạm vi và xem trước danh sách sản phẩm sẽ bị gỡ.
2. Dùng mã biến thể ổn định trong từng shop và phiên bản nguồn để phát hiện xung đột. Nếu nguồn là tệp do POS tự xuất, yêu cầu phiên bản và thời điểm xuất đáng tin cậy. Tải lại cùng tệp cũ không gia hạn giá và tồn kho. Một lần xuất mới có thể xác nhận số liệu chưa thay đổi.
3. [Catalog hiện tại](../apps/api/catalog.ts#L111) tính hạn thương mại 15 phút và hạn mô tả 24 giờ từ lúc kích hoạt. Với tệp cần tính độ mới từ thời điểm quan sát tại nguồn. Khi dữ liệu thương mại hết hạn hoặc không xác minh được, chỉ giới thiệu sản phẩm còn hạn mô tả và dẫn về trang retailer. Không khẳng định giá, còn hàng hay cho đặt hàng dựa trên tệp cũ.
4. Với shop thay đổi liên tục, ưu tiên API hoặc adapter. Nếu nhận webhook, bổ sung lịch đối soát. Trước khi chốt đơn, yêu cầu hệ thống bán hàng xác nhận lại giá và khả năng đáp ứng số lượng.

Các đề xuất trên chưa được triển khai. Không suy ra chính sách hết hạn của Shopify từ các mốc thời gian của ShowMeOut.
