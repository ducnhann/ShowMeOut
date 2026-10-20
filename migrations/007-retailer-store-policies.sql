BEGIN;
-- Retailer-owned plain-text store policies (shipping, returns, contact, FAQ) that shopping agents quote. Seeded once for the synthetic demo shop.
CREATE TABLE IF NOT EXISTS store_policies(singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton),revision bigint NOT NULL CHECK(revision>0),
  shipping text NOT NULL CHECK(char_length(shipping)<=2000),returns text NOT NULL CHECK(char_length(returns)<=2000),contact text NOT NULL CHECK(char_length(contact)<=500),
  faq jsonb NOT NULL CHECK(jsonb_typeof(faq)='array' AND jsonb_array_length(faq)<=10),updated_at timestamptz NOT NULL DEFAULT now());
INSERT INTO store_policies(singleton,revision,shipping,returns,contact,faq) VALUES(true,1,
  $$Giao hàng toàn quốc. Phí giao hàng và thời gian dự kiến của từng người bán hiển thị trên sản phẩm và được xác nhận lại tại trang thanh toán của cửa hàng.
Đơn hàng được đóng gói trong 1 ngày làm việc sau khi xác nhận. Mỗi người bán giao đơn của mình riêng.$$,
  $$Đổi trả trong 7 ngày kể từ khi nhận hàng nếu sản phẩm còn nguyên tem, nhãn và chưa qua sử dụng.
Sản phẩm lỗi do nhà sản xuất hoặc giao sai mẫu, sai kích cỡ được đổi miễn phí. Đồ lót và sản phẩm giảm giá cuối mùa không áp dụng đổi trả.$$,
  $$Hỗ trợ khách hàng: hotro@cuahang-demo.example (8:00–21:00 mỗi ngày). Đây là cửa hàng mô phỏng, không có cửa hàng thực tế.$$,
  $$[{"question":"Tôi thanh toán như thế nào?","answer":"Đây là cửa hàng mô phỏng: đơn hàng được xác nhận trên trang của cửa hàng và không thu tiền."},
    {"question":"Tôi có cần tạo tài khoản không?","answer":"Không cần để xem và chọn sản phẩm. Thông tin người nhận chỉ được nhập trên trang thanh toán của cửa hàng."},
    {"question":"Làm sao chọn đúng kích cỡ?","answer":"Mỗi sản phẩm ghi rõ kích cỡ có sẵn. Nếu không vừa, bạn có thể đổi kích cỡ trong 7 ngày theo chính sách đổi trả."},
    {"question":"Tôi có thể hủy đơn không?","answer":"Bạn có thể hủy đơn trước khi đơn được đóng gói bằng cách liên hệ bộ phận hỗ trợ."}]$$)
ON CONFLICT DO NOTHING;
GRANT SELECT,UPDATE ON store_policies TO retailer_app;
COMMIT;
