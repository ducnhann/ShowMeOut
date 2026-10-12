# Kiểm thử MCP Apps trên Claude thật

Mục tiêu: biết giao diện MCP Apps (thẻ sản phẩm, giỏ hàng, nút sang trang thanh toán) có chạy trên Claude thật không, và host hỗ trợ đến đâu. Dữ liệu hoàn toàn giả lập, không thu tiền.

## Chuẩn bị (một lần)

1. Cài `cloudflared` (tunnel miễn phí, không cần tài khoản): `winget install --id Cloudflare.cloudflared`, rồi mở terminal mới.
2. Cần một tài khoản Claude có hỗ trợ custom connector (claude.ai trên web). Nếu mục *Settings > Connectors > Add custom connector* không xuất hiện, ghi lại gói đang dùng và báo lại.

## Chạy

```
pnpm dev:claude
```

Lệnh này mở 2 tunnel HTTPS (API 3100 và retailer 3101), khởi động stack tạm thời với MCP guest bật, rồi tự kiểm tra địa chỉ công khai. Khi thấy 4 dòng `PASS` và dòng `Ready for Claude` là sẵn sàng. Có `FAIL` thì dừng lại và dán nguyên khối `=== Public endpoint check ===` cho mình.

Mỗi lần chạy lại, địa chỉ tunnel đổi, nên phải thêm lại connector. Trong lúc chạy, 2 địa chỉ này là công khai (chỉ có dữ liệu giả lập). Nhấn Ctrl+C để dừng tất cả.

## Gắn vào Claude

Claude > Settings > Connectors > Add custom connector. Dán `<API origin>/mcp` (script in sẵn), để trống các ô OAuth. Mở một cuộc trò chuyện mới và bật connector này.

## Các bước thử

Ghi kết quả từng bước theo mẫu: **Có / Không / Một phần** kèm ảnh chụp (che `continueUrl` và mọi `shoppingSession`).

| # | Bạn nhắn cho Claude | Kỳ vọng nếu host hỗ trợ đầy đủ | Ghi lại |
|---|---|---|---|
| A | "Tìm giúp tôi áo thun" | Claude gọi `search_products`; trong chat hiện **thẻ sản phẩm** (không chỉ văn bản) | Thẻ có hiện không? Hay chỉ có văn bản JSON/mô tả? |
| B | Tick 1 sản phẩm, đổi số lượng, bấm **Thêm vào giỏ** | Một tin nhắn "Hãy thêm vào giỏ hàng của tôi: ..." xuất hiện trong chat như thể bạn gõ; Claude gọi `start_shopping_session`, `prepare_mutation`, `execute_mutation`, rồi hiện **giỏ hàng** | Nút có gửi được tin nhắn không (ui/message)? Nếu không, giao diện hiện ô văn bản để copy: có hiện không? |
| C | "Áp mã SAVE10 rồi tạo checkout cho tôi" | Hiện giỏ hàng có mã được chấp nhận, rồi thẻ **checkout** với nút "Mở trang xác nhận của retailer" | Nút có mở trang retailer không (ui/open-link)? Nếu không, URL hiện ra để bấm tay: có không? |
| D | Trên trang retailer, điền thông tin **giả** và xác nhận; quay lại chat: "Kiểm tra đơn của tôi" | Claude gọi `get_checkout`; thẻ hiện trạng thái hoàn tất và mã đơn | Trạng thái và mã đơn có đúng không? Tổng tiền có khớp trang retailer? |
| E | Đổi giao diện sáng/tối, thu hẹp cửa sổ (hoặc dùng app mobile nếu có) | Giao diện đọc được, không tràn ngang | Có lỗi hiển thị nào không? |

## Cần biết khi đọc kết quả

- Claude không cho mua hàng trực tiếp trong connector tương tác; thanh toán luôn kết thúc ở trang retailer. Đó là thiết kế, không phải lỗi.
- `shoppingSession` vẫn nằm trong lời gọi tool mà Claude hiển thị trong cuộc trò chuyện của chính bạn. Giao diện thẻ thì không chứa nó. Khi chụp ảnh gửi người khác, hãy che phần tool-call.
- Nếu bước A chỉ ra văn bản mà không có thẻ, giao diện MCP Apps chưa được host này dùng. Thử lại trên một nền tảng khác (ví dụ Claude desktop) trước khi kết luận.
- Nếu một tool báo lỗi `ownership_denied` hoặc `shopping_session_required`, Claude đã dùng sai phiên: nhắn "dùng lại phiên mua sắm hiện tại".

## Gửi lại cho mình

- Khối `=== Public endpoint check ===`.
- Bảng A–E đã điền (Có / Không / Một phần) và ảnh chụp đã che thông tin riêng.
- Bất kỳ thông báo lỗi nào trong terminal chạy `pnpm dev:claude`.

Từ kết quả này mình sẽ sửa phần giao diện (ví dụ bỏ hoặc đổi nút nếu host không hỗ trợ `ui/message` hay `ui/open-link`) và cập nhật trạng thái trong tài liệu kiến trúc.

## Kết quả lượt 1 — 2026-10-12

Host: Claude web (claude.ai trên trình duyệt), custom connector không OAuth, qua 2 Quick Tunnel của `pnpm dev:claude`. Dữ liệu giả lập, không thu tiền. A và C chạy trên `df6a662`; B, D, E chạy lại sau khi sửa, trên code của `5377c14`.

| # | Kết quả | Ghi chú |
|---|---|---|
| A | Có | Claude gọi `search_products`, thẻ sản phẩm hiện trong chat. Lời nhắn chung chung ("Tìm giúp tôi áo thun") có lúc khiến Claude hỏi lại thay vì gọi tool; nhắc tên connector thì gọi đúng. |
| B | Có | Lần đầu hiện 2 giỏ hàng: lời nhắn của nút yêu cầu "xem giỏ hàng" nên Claude gọi thêm `get_cart` sau `execute_mutation`. Đã sửa; lần chạy lại chỉ hiện 1 giỏ. |
| C | Có | Mã SAVE10 được chấp nhận; thẻ checkout có nút mở trang retailer. |
| D | Có | Lần đầu các nút trên trang retailer trả `{"error":"origin_denied"}`: `Referrer-Policy: no-referrer` khiến trình duyệt gửi `Origin: null` khi submit form cùng origin. Đổi sang `same-origin`; lần chạy lại xác nhận đơn và trạng thái hoàn tất trong chat. |
| E | Có | Sáng/tối và cửa sổ hẹp đọc được, không tràn ngang. |

Sửa thêm trong lượt này (`5377c14`): `GET`/`DELETE /mcp` trả 405 ngay (transport stateless không có SSE/session; GET treo làm kết nối qua Quick Tunnel lúc được lúc không, DELETE có header JSON rỗng trả 400); `dev:claude` tự tìm `cloudflared` ở thư mục cài mặc định và dừng sớm nếu cổng 3100/3101 đang bận. Sau khi sửa: `pnpm check` đạt, `pnpm test` 70/70.

Giới hạn của bằng chứng: kết quả do người thử quan sát trong Claude và báo lại; ảnh chụp không lưu trong repo. API chưa ghi log request (`logger: false`), nên phía server chỉ có bộ đếm mã phản hồi của cloudflared, không có danh sách tool call. Chưa đối chiếu số đơn trong database retailer; stack `dev:claude` là tạm thời và dữ liệu mất khi dừng. Chưa thử Claude desktop/mobile, hai guest song song hay recovery trên Claude thật. Tunnel retailer vẫn mở toàn bộ cổng 3101 (route nội bộ chỉ được bảo vệ bằng bearer token).
