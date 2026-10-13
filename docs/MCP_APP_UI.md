# Giao diện MCP App của ShowMeOut

Tài liệu này mô tả lớp giao diện (view) chạy trong khung chat của Claude và cách thử nó mà không cần Claude. Phần retailer, giỏ hàng và thanh toán nằm ở lõi commerce dùng chung; view chỉ là một màn hình trên lõi đó.

## Cấu trúc file

| File | Vai trò |
|---|---|
| `apps/api/mcp-app.ts` | Đăng ký resource `ui://` (mime `text/html;profile=mcp-app`), `_meta.ui.csp`, và schema `structuredContent` của từng tool có giao diện. |
| `apps/api/mcp-app-view.ts` | Một trang HTML tự chứa (CSS + script, không script ngoài, không gọi mạng). Mọi chuỗi từ retailer đi vào `textContent`. |
| `apps/api/mcp-commerce.ts` | Các tool mua sắm mà view gọi qua host. |
| `scripts/view-playground.ts` | Host thử nghiệm cục bộ (`pnpm dev:view`): render view trong iframe sandbox, trả lời JSON-RPC, ghi nhật ký sự kiện. |
| `tests/mcp-app-view.test.ts` | Chạy script thật của view trên DOM giả và host giả. |

## Một khung duy nhất: tìm kiếm ngay trong view

Mỗi lần Claude gọi `search_products`, host dựng thêm một khung mới trong chat. Để người dùng chỉ làm việc trong một khung, view có ô **Tìm sản phẩm** (ở trang Cửa hàng và đầu danh sách kết quả) và các lối tắt Áo, Quần, Váy, Vớ, Mũ, Túi. Tìm trong view là một `tool_call` tới chính `search_products` (nhiều loại cách nhau bằng dấu phẩy, ví dụ "áo, quần", đi vào `queries`), kết quả thay màn hiện tại thay vì thêm khung. Khi không có kết quả, view nói "Không có sản phẩm phù hợp với ..." và dừng; không tự thử từ khác. Phía server cũng dặn Claude (instructions của server, mô tả tool, và trường `notice` trong chính dữ liệu kết quả rỗng, vì host có thể chỉ chuyển dữ liệu có cấu trúc cho model) rằng nếu tìm không thấy thì báo lại rồi dừng, và không gọi lại `search_products` chỉ để làm mới kết quả. Các lối tắt là danh sách cố định cho catalog demo.

## Cách khớp khi tìm kiếm

Một từ khóa chỉ khớp đầu một từ của tên sản phẩm, màu hoặc size (đã bỏ dấu, không phân biệt hoa thường), nên "ao" khớp "Áo thun" nhưng không khớp "tiem-ao-pho", "cao" hay "giao". Trước đây catalog khớp chuỗi con trên cả mã biến thể của retailer, mà mã đó có đuôi mã nhà bán (`~tiem-ao-pho`), nên tìm "áo" trả về cả quần của Tiệm Áo Phố. Quy tắc nằm ở `packages/contracts/search.ts`, dùng chung cho `searchCatalog` (MCP) và `/ucp/catalog/search`. Dữ liệu đã nạp không cần nạp lại vì quy tắc nằm ở truy vấn.

## Ba loại sự kiện giữa view và host

View không gọi retailer hay API nào khác. Mọi thứ ra khỏi iframe đi qua `postMessage` theo JSON-RPC của MCP Apps (phiên bản 2026-01-26), gom thành ba loại:

| Loại | Việc | Thông điệp thực tế | Ví dụ trong view |
|---|---|---|---|
| `notification` | Chỉ đổi trạng thái giao diện cục bộ, không gửi gì ra ngoài. | (không có) và `ui/notifications/size-changed`, `ui/notifications/initialized` cho host biết kích thước và trạng thái | chọn size, chọn nhà bán, đổi số lượng, mở/đóng ảnh lớn |
| `tool_call` | Nhờ host chạy một MCP tool và trả kết quả. | `tools/call` | `get_active_cart`, `prepare_mutation` + `execute_mutation` khi bấm **Thêm vào giỏ**, **Thanh toán** |
| `prompt` | Nhờ host gửi một câu ngôn ngữ tự nhiên thay người dùng. | `ui/message` | chỉ dùng khi host không cho chạy tool, hoặc khi cần Claude xử lý tiếp |

Trong `mcp-app-view.ts` ba loại này là object `events` (`events.notification`, `events.tool_call`, `events.prompt`); mã giao diện không gọi `postMessage` ở chỗ nào khác ngoài lớp này.

Hướng ngược lại (host → view, "state hydration"): `ui/notifications/tool-input` (đối số của tool đang chạy, để hiện "Đang tìm ..."), `ui/notifications/tool-result` (kết quả `structuredContent`), `ui/notifications/host-context-changed` (sáng/tối), `ui/notifications/tool-cancelled`.

Ngoài ba loại trên, view còn dùng `ui/open-link` (mở trang xác nhận của retailer, chỉ https) và `ui/update-model-context` (cho Claude biết giỏ và phiên hiện tại để lượt chat sau làm việc trên cùng một giỏ).

## Về thư viện `@modelcontextprotocol/ext-apps`

Repo hiện dùng cầu nối viết tay theo đúng đặc tả (resource, `_meta.ui`, `ui/initialize`, `tools/call`, `ui/message`). Chưa thêm gói `@modelcontextprotocol/ext-apps` vì: view là một trang HTML duy nhất không qua bước build, còn gói đó dành cho view được bundle; và việc cài gói cần chạy `pnpm add` trên máy có mạng cùng với `pnpm check` và `pnpm test`, điều chưa làm được trong phiên này. Nếu muốn chuyển: thêm bước bundle (ví dụ Vite + single file) cho view, dùng `App` của gói để thay `request`/`notify`, và dùng `registerAppTool`/`registerAppResource` ở `mcp-app.ts`. Hành vi và test hiện có là bản đối chiếu.

## Thiết kế

Giao diện gọn, ít trang trí; màu vàng chỉ dùng cho điểm nhấn nhỏ (số trong nút Giỏ, nhà bán đang chọn, dấu tích đặt đơn):

- Giỏ trình bày như hóa đơn: mỗi nhà bán một khối kẻ đậm, dòng hàng kẻ mảnh, tổng kẻ chấm.
- Size là các nút chữ thường; size đang chọn có viền đậm.
- Thẻ sản phẩm trong hàng vuốt ngang có viền và nền riêng: ảnh vuông có viền mảnh, tên tối đa 2 dòng, chấm màu cùng tên màu, giá (có chữ "Từ" nhỏ khi các nhà bán khác giá), nhà bán ở dưới đường kẻ mảnh; các thẻ cao bằng nhau và thanh cuộn ngang mảnh hợp nền tối.
- Màn chi tiết: ảnh sản phẩm hiện trọn (`object-fit: contain`, vuông, tối đa 340 px, canh giữa) nên không bị cắt/phóng khi khung rộng. Bấm vào ảnh mở cửa sổ xem ảnh lớn ngay trong khung (`role=dialog`, `aria-modal`); đóng bằng nút **Đóng**, phím Esc hoặc bấm nền tối; tiêu điểm về ảnh khi đóng. Đây là sự kiện `notification` `zoom`, không gửi gì ra ngoài và không tải thêm gì từ mạng.
- Nút chính màu mực. Mọi màn (chi tiết, giỏ, giỏ trống, thanh toán, hoàn tất, kết quả thao tác, lỗi) đều có nút **Quay lại cửa hàng**: về danh sách sản phẩm vừa xem, hoặc về trang Cửa hàng nếu chưa có danh sách.
- Màu: mực chàm `#18213b`, giấy trắng ngà xanh `#f4f6f5`, vàng `#f6c945`, đỏ `#c23b22` (lỗi), xanh `#17794f` (thành công); bản tối đảo mực và giấy.
- Chữ: font hệ thống (view không được tải font ngoài vì CSP không cho mạng), đặt nét bằng độ đậm 800, giãn chữ âm nhẹ cho tiêu đề và số liệu dạng bảng (`tabular-nums`) cho giá.
- Co giãn từ 320 px; focus bàn phím hiện rõ.

## Chạy thử

```
node --experimental-transform-types --test tests/mcp-app-view.test.ts tests/search-match.test.ts   # 19 test view, không cần DB
pnpm dev:view                                                           # mở http://127.0.0.1:4179/
```

Trang `dev:view` có ba kịch bản (tìm áo và quần, chi tiết một sản phẩm, giỏ trống), nút đổi sáng/tối, chọn bề rộng 320/420/640, bảng nhật ký sự kiện view gửi lên host (tô màu theo `notification` / `tool_call` / `prompt`), khung "tin nhắn view nhờ gửi hộ" và ô ngữ cảnh chia sẻ với model. Host này:

- chỉ nhận message từ đúng iframe nó tạo (`event.source`), iframe có `sandbox="allow-scripts"` (không cùng origin);
- chỉ cho view chạy các tool trong danh sách cho phép; tool khác bị từ chối với `-32601` và hiện chữ "blocked" trong nhật ký;
- dùng retailer giả trong trang, nên số tiền ở đây không phải số của retailer thật; đường dẫn thanh toán không được mở.

Playground không thay cho thử trên Claude thật: nó không kiểm được CSP của Claude, kích thước thẻ trong chat hay ảnh qua tunnel.
