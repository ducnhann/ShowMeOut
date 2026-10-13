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
| B | Tick 1 sản phẩm, đổi số lượng, bấm **Thêm vào giỏ** | **Không có tin nhắn nào trong chat.** Giao diện tự gọi `start_shopping_session`, `prepare_mutation`, `execute_mutation` qua host và hiện luôn **giỏ hàng** ngay trong thẻ. Bấm `+`/`−`/Xóa đổi số lượng tại chỗ | Giỏ có hiện mà không có tin nhắn không? Nếu thẻ báo "Host này chưa cho giao diện thao tác trực tiếp" thì host không chuyển `tools/call` từ giao diện: ghi lại, giao diện đã chuyển sang gửi tin nhắn (ui/message) hoặc ô văn bản để copy |
| C | Trong thẻ giỏ hàng: nhập mã `SAVE10`, bấm **Áp mã**, rồi **Tạo thanh toán** | Giỏ hiện mã được chấp nhận, rồi thẻ **checkout** với nút "Mở trang xác nhận của retailer", vẫn không có tin nhắn nào | Nút có mở trang retailer không (ui/open-link)? Nếu không, URL hiện ra để bấm tay: có không? |
| D | Trên trang retailer, điền thông tin **giả** và xác nhận; quay lại chat: "Kiểm tra đơn của tôi" | Claude gọi `get_checkout`; thẻ hiện trạng thái hoàn tất và mã đơn | Trạng thái và mã đơn có đúng không? Tổng tiền có khớp trang retailer? |
| E | Đổi giao diện sáng/tối, thu hẹp cửa sổ (hoặc dùng app mobile nếu có) | Giao diện đọc được, không tràn ngang | Có lỗi hiển thị nào không? |
| F | Nhắn Claude đọc một giỏ hàng bằng `shoppingSession` sai hoặc đã hết hạn | Thẻ hiện "Không thực hiện được" kèm lời giải thích, không phải "Kết quả này chưa có giao diện" | Thẻ lỗi có hiện không? Log có dòng `toolErrors` tương ứng không? |

## Cần biết khi đọc kết quả

- Claude không cho mua hàng trực tiếp trong connector tương tác; thanh toán luôn kết thúc ở trang retailer. Đó là thiết kế, không phải lỗi.
- `shoppingSession` vẫn nằm trong lời gọi tool mà Claude hiển thị trong cuộc trò chuyện của chính bạn. Giao diện thẻ thì không chứa nó. Khi chụp ảnh gửi người khác, hãy che phần tool-call.
- Nếu bước A chỉ ra văn bản mà không có thẻ, giao diện MCP Apps chưa được host này dùng. Thử lại trên một nền tảng khác (ví dụ Claude desktop) trước khi kết luận.
- Phiên mua sắm do giao diện tự bắt đầu chỉ nằm trong bộ nhớ của thẻ và được chia sẻ với Claude qua `ui/update-model-context` (nếu host hỗ trợ). Nếu bước sau đó bạn nhắn Claude xem giỏ mà Claude không biết giỏ nào, host chưa hỗ trợ ngữ cảnh này: ghi lại.
- Nếu một tool báo lỗi `ownership_denied` hoặc `shopping_session_required`, Claude đã dùng sai phiên: nhắn "dùng lại phiên mua sắm hiện tại".

## Gửi lại cho mình

- Khối `=== Public endpoint check ===`.
- Các dòng log JSON trong terminal (mỗi request một dòng: route, mã phản hồi, thời gian, `id`, tên tool, mã lỗi). Log không chứa tham số tool, `shoppingSession`, query hay URL retailer, nên dán nguyên được. Mã `id` trùng header `x-request-id` của phản hồi.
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

## Lượt 2 — giao diện thao tác trực tiếp (chưa thử trên Claude thật)

Thay đổi: bấm trong thẻ không còn gửi tin nhắn nhờ Claude. Giao diện yêu cầu host chuyển `tools/call` tới đúng các tool MCP hiện có (`prepare_mutation` rồi `execute_mutation`, mỗi thao tác một `operationId`; `recover_mutation` khi chưa rõ kết quả), nên tính idempotent và quyền sở hữu phiên giữ nguyên. Dòng giỏ hàng nay có thêm `catalogId` (mã catalog chuẩn) để gửi `replace_cart`.

Đã kiểm tra: 7 test của giao diện (host giả trong Node) và một lượt chạy Chromium thật với host giả lập có retailer trong bộ nhớ (thêm vào giỏ, +, gộp sản phẩm, mã giảm giá, tạo thanh toán, và nhánh host không hỗ trợ `tools/call`). Chưa kiểm tra: Claude web có chuyển `tools/call` từ giao diện hay không. Nếu không, giao diện tự lùi về `ui/message` rồi ô văn bản như trước. Điền lại bảng A–F ở trên cho lượt này.

## Lượt 3 — một phiên, một giỏ (chưa thử trên Claude thật)

Vấn đề: mỗi kết quả tool là một khung giao diện riêng; khung nào chưa biết phiên của Claude thì tự mở phiên mới, khung nào chưa thấy giỏ thì `create_cart`, nên một cuộc mua sắm có thể ra nhiều giỏ.

Thay đổi:

- `search_products` và `get_product` nhận `shoppingSession` tùy chọn (chỉ khi bật guest commerce). Server chỉ kiểm tra phiên còn hiệu lực, không trả lại nó; kết quả catalog như nhau dù có hay không. Giao diện lấy phiên từ tool-input nên dùng chung phiên với Claude.
- Instructions của server và mô tả tool yêu cầu Claude gọi `start_shopping_session` một lần, dùng lại phiên đó cho mọi tool, đọc `get_active_cart` trước khi thêm.
- Tool chỉ đọc `get_active_cart`: giỏ đang mở của phiên, đọc từ retailer (hoặc `cart: null`). Giỏ đã sang checkout hay bị hủy không còn tính là mở.
- `prepare_mutation` từ chối `create_cart` với mã `active_cart_exists` (409) khi phiên đã có giỏ mở; gửi lại đúng `operationId` cũ vẫn được trả lời như trước. Quy tắc này chỉ áp dụng cho MCP; UCP không đổi (retailer vẫn chỉ cho một giỏ mở mỗi chủ sở hữu như trước).
- "Thêm vào giỏ" luôn gọi `get_active_cart` trước: có giỏ thì `replace_cart` gộp dòng cũ với dòng mới, chưa có thì `create_cart`. Gặp `revision_conflict` hoặc `active_cart_exists` thì đọc lại và thử lại tối đa 2 lần, mỗi lần một `operationId` mới (lần trước đã được retailer xác nhận thất bại nên không gửi trùng). Sửa số lượng/xóa mà gặp `revision_conflict` thì tải lại giỏ và báo người dùng thử lại.
- `search_products` nhận `queries` (1–5) thay cho `query`: một lần gọi, một kết quả gộp theo nhóm; thẻ hiện từng nhóm nhưng chung một lựa chọn và một nút "Thêm vào giỏ".

Đã kiểm tra bằng test: 10 test giao diện (host giả trong Node) và `tests/mcp-single-cart.test.ts` (PostgreSQL + retailer HTTP + MCP client chính thức): tìm "áo thun" và "quần jean" trong một lần gọi, thêm cả hai vào đúng một giỏ 2 dòng, `create_cart` thứ hai bị từ chối mà retailer không tạo giỏ mới, phiên khác không thấy giỏ này, sau checkout thì không còn giỏ mở. Chưa kiểm tra: Claude thật có gọi `start_shopping_session` trước khi tìm và truyền phiên vào `search_products` theo instructions hay không; nếu Claude tìm mà không truyền phiên, khung giao diện đó vẫn tự mở phiên riêng (khi đó Claude và khung đó có hai giỏ khác nhau).

Bảng thử bổ sung cho lượt này:

| # | Bạn nhắn cho Claude | Kỳ vọng |
|---|---|---|
| G | "Tìm áo thun và quần jean" | Một lần gọi `search_products` với `queries`, một thẻ có 2 nhóm |
| H | Chọn 1 áo và 1 quần trong thẻ, bấm **Thêm vào giỏ** | Một giỏ có 2 dòng; log có `get_active_cart` rồi `prepare_mutation` |
| I | Nhắn "tìm thêm vớ", chọn trong thẻ mới, bấm **Thêm vào giỏ** | Vẫn giỏ cũ, thành 3 dòng (không có giỏ thứ hai) |
| J | Nhắn Claude "tạo giỏ mới với 1 áo polo" khi đã có giỏ | Claude nhận `active_cart_exists` và gộp vào giỏ hiện có |

## Lượt 4 — dữ liệu nhiều nhà bán, giao hàng, biến thể, bundle (chưa thử trên Claude thật)

Dữ liệu (toàn bộ là giả lập): mỗi sản phẩm có 2–3 nhà bán bịa ra (ShowMeOut Official, Tiệm Áo Phố, Kho Thời Trang 24h), mỗi nhà bán có giá, phí giao và số ngày giao riêng; size và màu là trường tường minh; có 2 sản phẩm nhiều màu (Áo polo basic, Quần jogger). Mỗi nhà bán là một offer có mã biến thể riêng, nên retailer vẫn tự định giá từng dòng giỏ và hợp đồng thao tác giỏ (prepare/execute, idempotent) không đổi.

Thay đổi người dùng thấy trong thẻ:

- Kết quả tìm kiếm gộp các offer của một sản phẩm thành một thẻ: chọn size, màu, nhà bán (offer hết hàng không chọn được), xem giá và "Giao dự kiến 2–4 ngày · phí giao …" của offer đang chọn. `limit` của `search_products` nay đếm sản phẩm, không đếm dòng.
- Giỏ hiện khuyến mãi tự động của retailer (`COMBO_AO_QUAN`: 50.000 ₫ mỗi bộ áo + quần; `VO_TU_2_DOI`: giảm 10% tiền vớ từ 2 đôi) kèm số tiền, rồi mã voucher. Tổng tiền vẫn do retailer tính và chưa gồm phí giao.
- Thẻ MCP chưa hiện ảnh vì CSP của view chặn ảnh ngoài; ảnh minh họa có ở retailer (`/assets/*.svg`) để Chat App web dùng.

Đã kiểm tra bằng test: `tests/marketplace.test.ts` (PostgreSQL + retailer HTTP: giá theo nhà bán, bundle, SAVE10 sau bundle, phát lại idempotent, ảnh, phản hồi UCP hợp lệ theo schema khóa) và 12 test giao diện bằng host giả. Chưa kiểm tra trên Claude thật.

| # | Bạn làm | Kỳ vọng |
|---|---|---|
| K | "Tìm áo polo basic", đổi màu/size, chọn nhà bán khác | Giá và dòng giao hàng đổi theo; nhà bán hết hàng bị mờ |
| L | Chọn 1 áo + 1 quần, thêm vào giỏ, áp `SAVE10` | Giỏ hiện `COMBO_AO_QUAN -50.000 ₫`, mã SAVE10 đã áp dụng, tổng khớp trang retailer |

## Lượt 5 — giao diện mới kiểu ứng dụng mua sắm (chưa thử trên Claude thật)

Giao diện thẻ được làm lại theo mẫu ứng dụng mua sắm trong chat: một hàng thẻ sản phẩm vuốt ngang cho mỗi truy vấn, chạm vào thẻ để sang màn chi tiết, giỏ hàng có ảnh và nhóm theo nhà bán, màn thanh toán và màn "Đặt đơn thành công". Không dùng thương hiệu hay giao diện của dịch vụ thanh toán nào; thanh toán vẫn là trang xác nhận của retailer, không thu tiền, không có ô nhập thẻ.

- Danh sách: ảnh, tên, màu, giá thấp nhất (có chữ "Từ" nếu các nhà bán khác giá), nhà bán đầu tiên cộng số nhà bán còn lại. Thẻ không còn ô chọn: chọn và thêm hàng ở màn chi tiết.
- Chi tiết: ảnh lớn, ảnh nhỏ theo màu, chip size, danh sách nhà bán (giá, phí giao, ngày giao dự kiến tính từ hôm nay), bộ đếm số lượng, **Thêm vào giỏ** và **Mua ngay**. "Mua ngay" thêm vào giỏ rồi tạo checkout cho cả giỏ của phiên (giao diện nói rõ điều này).
- Giỏ: nhóm theo nhà bán, ảnh và "màu · Size" từng dòng, `−`/`+`/Xóa, khuyến mãi và mã giảm giá, nút **Thanh toán** kèm tổng tiền. Nút **Giỏ** ở đầu mỗi màn đọc giỏ đang mở từ retailer, nên một thẻ cũ trong chat không hiện giỏ lỗi thời.
- Ảnh: giao diện tự vẽ ảnh minh họa theo loại hàng và màu nên không cần mạng. Nếu feed của retailer có ảnh https thì server đưa đúng các origin đó vào CSP (`resourceDomains`, `connectDomains` vẫn trống) và ảnh thật được phủ lên trên; ảnh lỗi thì quay về ảnh vẽ.
- Hoàn tất: danh sách món (từ giỏ mà thẻ này đã thấy), "Dự kiến giao" (giả lập), "Bán bởi", tổng đơn, mã đơn. Thẻ mới mở chỉ từ `get_checkout` thì không có danh sách món vì kết quả đó không kèm giỏ.
- Chưa có: giá gạch ngang (retailer chưa trả giá gốc), điểm sao, nhiều ảnh cho một sản phẩm, giỏ tách theo từng nhà bán thành nhiều checkout (một phiên vẫn một giỏ, một checkout).

Phía server: dòng giỏ có thêm `productId`, tên sản phẩm, loại hàng, ảnh, size/màu, nhà bán, giao hàng (tra từ catalog theo mã biến thể của retailer); mục sản phẩm có thêm loại hàng và ảnh https.

Đã kiểm tra: 16 test giao diện (host giả trong Node) và một lượt chạy Chromium thật với host giả lập có retailer trong bộ nhớ (sáng/tối, thêm vào giỏ, gộp áo và quần vào một giỏ, bundle, tạo thanh toán, hoàn tất; 0 tin nhắn gửi vào chat). Chưa kiểm tra: Claude web có hiện ảnh từ địa chỉ tunnel hay không, chiều cao thẻ, và thao tác chuyển màn trong thẻ trên host thật.

| # | Bạn làm | Kỳ vọng |
|---|---|---|
| M | "Tìm áo và quần" | Một thẻ, hai hàng thẻ vuốt ngang; chạm một thẻ mở màn chi tiết |
| N | Chọn size, màu, nhà bán khác, bấm **Thêm vào giỏ**, rồi quay lại và thêm quần | Một giỏ, hai dòng, nhóm theo nhà bán, có khuyến mãi combo |
| O | Bấm **Thanh toán**, mở trang retailer, xác nhận, quay lại bấm "Kiểm tra trạng thái đơn" | Màn "Đặt đơn thành công" có món, nhà bán, ngày giao dự kiến |

## Lượt 6 — diện mạo mới và lớp sự kiện (chưa thử trên Claude thật)

Giao diện đổi diện mạo (bảng màu mực chàm, giỏ dạng hóa đơn, size là nút chữ thường) và tách mọi trao đổi với host thành ba loại sự kiện `notification`, `tool_call`, `prompt`. Chức năng, chữ hiển thị chính và mã tool giữ nguyên lượt 5. Mô tả đầy đủ ở `docs/MCP_APP_UI.md`.

- Màn "Đặt đơn thành công" có nút **Quay lại cửa hàng**: về danh sách sản phẩm vừa xem, hoặc nhờ Claude gợi ý thêm nếu thẻ không có danh sách. Sau khi đặt đơn, nút **Giỏ** không còn hiện số của giỏ cũ.
- Tìm kiếm: từ khóa chỉ khớp đầu từ của tên sản phẩm, màu, size. Tìm "áo" không còn trả về sản phẩm của "Tiệm Áo Phố" chỉ vì tên shop (nguyên nhân: mã biến thể có đuôi mã nhà bán). Chi tiết ở `docs/MCP_APP_UI.md`.
- Một khung duy nhất: view có ô tìm kiếm và lối tắt; tìm ngay trong khung, kết quả rỗng thì dừng ("Không có sản phẩm phù hợp với ..."); server dặn Claude không tìm lại khi rỗng. Mọi màn có nút **Quay lại cửa hàng**.
- Thêm `pnpm dev:view`: host thử nghiệm cục bộ để xem giao diện và nhật ký sự kiện mà không cần Claude.
- Đã kiểm tra: 19 test giao diện (có test cho ba loại sự kiện, tìm trong khung, kết quả rỗng và nút quay lại cửa hàng trên từng màn) và 3 test khớp từ khóa (chạy không cần DB), một lượt Chromium ở 320 px và 420 px, sáng và tối, và luồng chọn → giỏ → thanh toán → hoàn tất → quay lại cửa hàng trên host thử nghiệm (0 lỗi console).
- Chưa kiểm tra: Claude web thật (ảnh qua tunnel, chiều cao thẻ, chuyển màn). Ba bước M, N, O của lượt 5 vẫn là bước thử; thêm: sau bước O, bấm **Quay lại cửa hàng** phải về danh sách sản phẩm. Thêm: (P) nhắn "tìm áo": không có sản phẩm của Tiệm Áo Phố nào không phải áo; (Q) nhắn một thứ shop không bán (ví dụ "tìm kính mát"): Claude báo không có và dừng, trong chat chỉ có một thẻ mới; (R) trong thẻ, gõ "quần" vào ô tìm kiếm rồi bấm Tìm: kết quả thay trong cùng khung. (S) mở một sản phẩm: ảnh phải hiện trọn món đồ (không bị cắt hay phóng to) ở cả khung rộng lẫn hẹp; bấm vào ảnh phải mở ảnh lớn trong cùng khung, đóng được bằng **Đóng** hoặc bấm nền tối, và chọn size/nhà bán trước đó vẫn còn. Dữ liệu catalog đã nạp không cần nạp lại. Phần test có DB (`tests/marketplace.test.ts`) chưa chạy ở phiên này.
