# Kế hoạch đưa ShowMeOut MCP lên Claude web — 2026-10-10

## Mục tiêu và phạm vi

Đưa MCP hiện có của ShowMeOut lên HTTPS, thêm vào Claude web bằng URL và chứng minh Claude gọi backend thật. Người dùng tìm sản phẩm, chọn biến thể, tạo/sửa giỏ, áp voucher, nhận link checkout, xác nhận trên website retailer rồi quay về Claude đọc trạng thái. Kết quả cuối là endpoint ổn định, luôn chạy trên hosting, dữ liệu còn sau restart và một lượt nghiệm thu đầy đủ trong Claude web.

Người dùng đã xác nhận: Claude web, chưa có VPS/hosting. Chỉ sử dụng dự án ShowMeOut. Gói Claude và domain chưa xác nhận; kế hoạch chưa chọn nhà cung cấp hoặc phát sinh chi phí.

Backend ban đầu vẫn là mock retailer hiện có: server, HTTP, database và việc gọi tool chạy thật; catalog/đơn hàng là giả lập, không thu tiền. Thay bằng cửa hàng và thanh toán thật là một phạm vi tiếp theo cần hợp đồng API/credential retailer. UI nhúng MCP Apps là phần mở rộng sau khi connector tool đã chạy ổn định.

Claude hỗ trợ remote Streamable HTTP và custom connector nhập bằng URL, không cần đăng Directory. Server phải có URL công khai vì yêu cầu đến từ hạ tầng Anthropic. [Claude server docs](https://claude.com/docs/connectors/building), [real-client testing](https://claude.com/docs/connectors/building/testing).

## Nền tảng hiện có

| Phần | Code hiện tại | Cách dùng trong triển khai |
|---|---|---|
| Remote MCP | `apps/api/server.ts` | Giữ endpoint `/mcp`, SDK transport và JSON response |
| Catalog | `search_products`, `get_product` | Catalog công khai; trả freshness và canonical variant ID |
| Guest commerce | `apps/api/mcp-commerce.ts` | 8 tool: session, prepare/execute/recover, operation/recent, cart, checkout |
| Quyền sở hữu và chống thực thi lặp | `operations.ts`, `guest-shopping.ts`, migrations | Giữ proof, grants, RLS, durable ledger, revision và lookup recovery |
| Retailer | `apps/mock-retailer/**`, `apps/api/retailer.ts` | HTTP nội bộ có bearer credential; trang checkout công khai riêng |
| Catalog refresh | `apps/worker/main.ts` | Một worker nhập lại mỗi 5 phút |
| Operator/admin | `apps/api/auth.ts`, `main.ts` | Giữ Auth0 cho quản trị; không bắt shopper đăng nhập Auth0 |
| Nền kiểm tra | tests, `pnpm demo` | Lượt trước đạt 70/70 test, typecheck/contracts/demo; SDK 1.31.0 |

Hiện chưa có cấu hình deploy app, process supervisor, reverse proxy hoặc bằng chứng kết nối Claude thật. `/ready` chỉ kiểm tra database; cần kiểm tra catalog đã nhập và retailer hoạt động riêng.

## Kiến trúc đích nhỏ nhất

Một VPS Linux, một PostgreSQL cluster chứa hai database tách vai trò, ba Node process: API, retailer và worker. Các Node process chạy trên host, giữ bind loopback hiện tại; process supervisor tự khởi động/restart. Gateway HTTPS là cửa vào duy nhất.

```mermaid
flowchart LR
    C[Claude web] -->|HTTPS /mcp| G[Gateway HTTPS]
    G --> A[API 127.0.0.1:3100]
    A -->|HTTP + retailer credential| R[Retailer 127.0.0.1:3101]
    B[Người mua trên trình duyệt] -->|HTTPS checkout| G
    G -->|checkout và trang đơn| R
    W[Import worker] --> R
    A --> D[(Middleware DB)]
    W --> D
    R --> E[(Retailer DB)]
```

Dùng hai hostname ổn định thuộc cùng domain: một cho MCP/API, một cho hosted checkout. Tên `mcp.<domain>` và `checkout.<domain>` là placeholder, chưa phải domain đã provision.

Public MCP gateway cho phép `/mcp` và health cần thiết; admin truy cập qua đường quản trị hạn chế và vẫn cần JWT. Public retailer gateway chỉ cho `/checkout/*`, `/orders/*`, `/policies/*`. `/catalog/*`, `/commerce/*`, cổng app và PostgreSQL giữ nội bộ. Không cần chạy UCP client ở port 3200 cho phạm vi MCP này.

## Thứ tự triển khai

### 1. Chuẩn bị bản chạy và cấu hình

**Công việc:**

- Chốt release gồm SDK 1.31.0/lockfile và các kiểm tra đã đạt; cập nhật trạng thái README/HANDOFF về code hiện hành. Không commit các file cấu hình riêng hoặc database.
- Kiểm tra tài khoản Claude có quyền thêm custom connector. Theo tài liệu hiện tại, Free có một slot; Team/Enterprise có yêu cầu quyền tổ chức. Chưa cần mua gói trả phí chỉ để thử một connector. [Claude custom connector guide](https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp).
- Thiết lập Auth0 cho operator theo code hiện có: issuer, audience bằng public API origin cộng `/mcp`, allowed client IDs và scope/permission `catalog:write` để kiểm thử admin. Audience này là hợp đồng startup hiện tại, không có nghĩa shopper MCP cần OAuth.
- Tạo `.env` riêng, tenant UUID và token retailer ngẫu nhiên. Không dùng issuer giả hoặc tắt auth admin để vượt qua startup.
- Bổ sung log tối thiểu cho request/tool name, mã lỗi, thời gian và correlation ID. Không ghi toàn bộ request/response, `shoppingSession`, continuation query, Authorization, cookie hay thông tin người nhận. Hiện API để `logger: false`.

**Hoàn thành khi:** API khởi động đúng cấu hình, catalog nhập được, 10 tool hiện đủ và mọi kiểm tra liên quan đạt. Nếu chưa đủ Auth0/operator config, ghi đúng phần thiếu; không giả vờ đã deploy.

### 2. Nối HTTPS tạm thời để kiểm chứng Claude web

**Công việc:**

- Chạy stack giả lập trên máy hiện tại; `dev:live` chỉ dùng cho buổi thử có kiểm soát. Không restart stack khi đang thực hiện checkout và không dùng dữ liệu của nó làm dữ liệu hosting lâu dài.
- Tạo hai HTTPS tunnel qua gateway có lọc route: MCP và hosted checkout. Không expose toàn bộ retailer API trực tiếp. Ghi hai URL vào cấu hình trước khi chạy hành trình.
- Có thể thử Cloudflare Quick Tunnel vì chưa có domain/hosting. Dịch vụ này tạo URL tạm không cần account/domain, nhưng không hỗ trợ SSE, URL đổi khi khởi động lại và không bảo đảm uptime. [Cloudflare Quick Tunnels](https://developers.cloudflare.com/tunnel/get-started/quick-tunnels/).
- Code hiện dùng JSON response qua Streamable HTTP, nên Quick Tunnel là ứng viên cho smoke test; đây là suy luận cần kiểm chứng bằng initialize/list/call và Claude thật. Nếu cần SSE hoặc gặp lỗi transport, chuyển tunnel phù hợp thay vì đổi giao thức hoặc tắt validation chỉ để qua test.
- Giữ `Host` đúng `PUBLIC_ORIGIN`, không cache MCP/checkout. Kiểm tra Origin thực tế từ Claude; nếu strict check hiện tại từ chối một Origin hợp lệ, bổ sung allowlist nhỏ có test và vẫn từ chối Origin khác. Không dùng `*` hoặc tin mọi forwarded header.
- Không đặt email/PIN/browser challenge trước `/mcp`: client server-to-server không hoàn tất được bước tương tác đó. Áp dụng giới hạn request/route tại gateway và giữ proof ownership cho commerce.
- Kiểm tra public endpoint bằng SDK smoke client hoặc Inspector có runtime tương thích. `GET /mcp` trả 405 có thể hợp lệ khi không có stream GET; health 200 chưa chứng minh MCP hoạt động. [MCP transport](https://modelcontextprotocol.io/specification/2025-11-25/basic/transports).

**Hoàn thành khi:** endpoint bên ngoài đi qua initialize → tools/list → tools/call và trả sản phẩm đúng; Origin giả bị từ chối, internal retailer routes không truy cập được qua gateway. Đây là kết nối tạm, chưa phải hosting luôn chạy.

### 3. Nghiệm thu trực tiếp trên Claude web

Thêm custom connector tại Customize/Settings → Connectors với URL MCP đầy đủ. Chọn luồng không đăng nhập cho public guest endpoint; để trống OAuth client ID/secret của shopper. Nếu đã lưu connector OAuth cũ, tạo lại sạch. No-auth được Claude hỗ trợ; quyền tài nguyên riêng vẫn do ShowMeOut kiểm tra. [Claude authentication](https://claude.com/docs/connectors/building/authentication).

Kiểm tra trạng thái Connected, danh sách 10 tool, bật connector trong cuộc trò chuyện và chấp thuận tool call khi Claude yêu cầu. Kết quả phải có cả quan sát trong Claude và log server đã lọc secret; không lấy câu trả lời do model tự viết làm bằng chứng backend.

| Lượt thử trong Claude | Điều cần chứng minh |
|---|---|
| “Dùng ShowMeOut tìm áo thun xanh, cho tôi giá và tình trạng còn hàng.” | Claude gọi `search_products`/`get_product`; không bịa giá/biến thể |
| “Thêm một áo size M vào giỏ.” | Session được tạo; prepare → execute; đọc giỏ có đúng variant, số lượng, revision và total |
| “Áp SAVE10; thử SALE10 và báo kết quả.” | Voucher hợp lệ có tổng retailer xác nhận; voucher sai không hạ giá |
| “Cho tôi link xem lại và xác nhận đơn.” | Checkout được tạo, có URL đúng hosted origin; chưa phát sinh order trước xác nhận |
| Người dùng mở link, dùng thông tin giả lập và xác nhận | Browser/CSRF/review hoạt động; gửi lại không tạo đơn thứ hai |
| “Kiểm tra trạng thái đơn vừa rồi.” | Claude gọi `get_checkout`; có đúng order reference và nhãn không thu tiền |

Kiểm tra thêm hai guest riêng, denied access khi thiếu/sai/expired proof, revision conflict và recovery của cùng operation ID. Dùng fault injection trong test riêng, không mở route lỗi trên public server.

`shoppingSession` hiện đi qua tool result/argument và context Claude; nó không phải secret được giấu khỏi host/model. Không xuất chat/tool dump chứa proof làm bằng chứng công khai. Nếu người dùng mất proof sau context/reconnect, thử session mới cho mua sắm mới; không tự gán lại quyền từ cart ID và không hứa khôi phục qua conversation mới. Phần identity/private-state cho nhiều người dùng cần quyết định riêng trước mở rộng.

**Hoàn thành khi:** một hành trình đầy đủ do Claude web gọi thật đạt các bước trên; test thứ hai không đọc được tài nguyên của guest thứ nhất. Ghi source revision, phiên bản client nếu quan sát được, kết quả, total, order count và bằng chứng đã lọc secret. Chưa tuyên bố hosting thành công ở bước này.

### 4. Đưa bản đã nghiệm thu lên hosting bền vững

Sau bước 3 mới chọn/thuê một VPS và domain theo ngân sách; kiểm tra Linux và giá thực tế của nhà cung cấp tại lúc chọn. Không định trước cấu hình mua khi chưa đo workload.

**Công việc:**

- Chuẩn bị release bất biến, remote Linux CI và frozen install trên máy chủ. Runtime nằm trong engines repo; giữ pnpm 11.19.0. Tách runtime của công cụ Inspector nếu công cụ yêu cầu Node mới hơn.
- Provision PostgreSQL với credential mới, hai database và runtime role không superuser/không bypass RLS; apply SQL migrations đang có. `scripts/migrate.ts` và `compose.yaml` hiện dùng password cố định cho local development: không đưa nguyên chúng lên public deployment. Tạo provisioning dành cho deploy, đọc secret an toàn và tái sử dụng các SQL migration; không sửa schema cho đẹp.
- Tạo tenant/mapping đã duyệt, seed retailer một lần theo lifecycle hiện có và import catalog. Không khởi tạo database mới mỗi lần service chạy.
- Chạy API/retailer/worker bằng service supervisor với user hạn chế, working directory đúng, secret ngoài Git và restart policy. PostgreSQL/backup dùng storage bền vững.
- Thiết lập HTTPS, DNS hai hostname, route filters, ingress limits và origin firewall. Giữ Host/Origin checks; do `trustProxy: false`, cần đo quota khi các yêu cầu nhìn cùng IP gateway, không bật trustProxy toàn phần.
- Dùng các entry point riêng của API/worker/retailer, không dùng `dev:live` trên VPS. Giữ `APP_ENVIRONMENT=demo` vì backend vẫn synthetic và startup hiện chặn `production`; không xóa gate này chỉ để gọi deploy là production.
- Cập nhật connector Claude về hostname ổn định; nghiệm thu lại hành trình trên endpoint cuối. URL đổi cũng có thể làm các liên kết checkout cũ không còn phù hợp, nên quiesce/hoàn tất lượt thử tạm trước chuyển đổi.

**Hoàn thành khi:** tắt máy cá nhân mà Claude vẫn gọi được; restart API, retailer và cả host vẫn giữ catalog UUID, giỏ/ledger và checkout đang còn hiệu lực; người không có proof không đọc được giỏ.

### 5. Hoàn tất vận hành và bàn giao pilot

- Monitor readiness, catalog freshness, worker errors/dead jobs, rate rejection, retailer latency, unknown outcomes và các row caps hiện có. Có cảnh báo khi gần giới hạn lưu session/operation; không xóa lịch sử chưa rõ kết quả để lấy chỗ.
- Đo một workload pilot nhỏ đã thống nhất và chỉnh quota từ bằng chứng. Không gọi local load test là phép đo deployed topology.
- Backup phối hợp cả hai database tại cùng điểm quiesced; thử restore vào môi trường tách biệt, giữ nguyên IDs/idempotency và đóng write switches khi reconcile. Đo thời gian phục hồi thay vì suy đoán.
- Thử shutdown qua admin: cart/checkout writes bị chặn nhưng đọc/recovery vẫn hoạt động. Nếu cần dừng xác nhận của các link đã phát hành, dừng riêng hosted confirmation; middleware switch không hủy những link đó.
- Bàn giao URL connector, release SHA, cấu hình đã lọc secret, lệnh start/stop/deploy/rollback, lịch backup, các kết quả Claude thực tế và giới hạn pilot. Không ghi credential vào report.

**Hoàn thành khi:** người dùng có thể dùng connector sau restart mà không cần người phát triển giữ terminal/máy cá nhân; có đường tắt writes, khôi phục và quay lại bản trước đã diễn tập.

## Hạng mục code và file cần chạm khi triển khai

| Khu vực | Thay đổi có mục đích |
|---|---|
| `apps/api/server.ts`, `mcp-commerce.ts` | Log có lọc secret; chỉ chỉnh Origin/tool description khi test Claude chứng minh cần |
| `tests/server.test.ts`, `guest-shopping.test.ts`, `integration.test.ts` | Regression cho Origin/log và host behavior thay đổi; giữ các test commerce hiện tại |
| `deploy/` dự kiến | Gateway route config, service units, provisioning/runbook nhỏ cho topology đã chọn |
| `.env.example`/deployment example | Phân biệt local và hosted config; không chứa secret thật |
| README/HANDOFF/release evidence | Trạng thái release đúng và kết quả Claude web có thể kiểm tra |
| package/lockfile | Giữ SDK 1.31.0; chỉ thêm dependency khi một bước có nhu cầu thật |

Các đường dẫn `deploy/` là dự kiến, chưa có file thực thi. Không thay core ledger, ownership, retailer price authority hoặc UCP vì việc deploy MCP.

## Cấu hình MCP-only cần thiết

| Biến | Giá trị theo deployment |
|---|---|
| `PUBLIC_ORIGIN` | HTTPS origin MCP/API đã provision |
| `AUTH_ISSUER`, `AUTH_AUDIENCE`, `AUTH_CLIENT_IDS` | Operator Auth0 thật; audience theo hợp đồng startup hiện tại |
| `TENANT_ID`, `APP_ENVIRONMENT` | UUID cố định cho pilot; `demo` |
| `DATABASE_URL`, `RETAILER_DATABASE_URL` | Hai database/role runtime, credential private mới |
| `RETAILER_ORIGIN` | `http://127.0.0.1:3101` cho topology cùng host hiện tại |
| `RETAILER_TOKEN` | Secret ngẫu nhiên tối thiểu 32 ký tự, đồng bộ retailer/API/worker |
| `RETAILER_HOSTED_ORIGIN` | HTTPS origin checkout công khai riêng |
| `MAPPING_ID` | Mapping thực sự đã approve/import, giữ bền vững |
| `MCP_COMMERCE_DEMO` | Bật sau kiểm tra catalog/admin; `enabled` cho nghiệm thu commerce |
| `UCP_COMMERCE_DEMO`, `UCP_PLATFORM_PROFILE_URL` | `disabled` và để trống cho MCP-only |

Claude web là model/client thực hiện tool calls. Không cần dựng `demo-client`/Gemini để làm cầu nối Claude; suy luận từ luồng connector chính thức là không cần developer Anthropic Messages API key cho mô hình này. Các credential backend/admin vẫn cần riêng. [Connector setup](https://support.claude.com/en/articles/11176164-use-connectors-to-extend-claude-s-capabilities).

## MCP Apps sau connector cơ bản

Nếu cần cards/variant picker/cart editor ngay trong chat, thêm milestone riêng: pin ext-apps tương thích, một `ui://` resource, `_meta.ui.resourceUri`, structured result, text fallback, CSP và private-session bridge được kiểm chứng trên Claude web. Không coi HTML của retailer là MCP App; không giả định iframe có cookie/identity.

Claude không hỗ trợ purchases qua third-party interactive connectors. Vì vậy UI có thể hỗ trợ lựa chọn và handoff; xác nhận cuối/thanh toán ở website retailer. Điều này không phải sự chấp thuận sản phẩm của Anthropic và không thay thế nghiệm thu. [Claude interactive connectors](https://support.claude.com/en/articles/13454812-use-interactive-connectors-in-claude).

## Định nghĩa xong và những phần chưa thực hiện

Xong phạm vi này khi URL ổn định hoạt động từ Claude web, 10 tool được kiểm chứng, checkout hosted tạo đúng một đơn giả lập sau xác nhận, ownership/recovery giữ đúng qua restart và có runbook vận hành/restore. Kết quả phải ghi đúng là hosted synthetic pilot trên Claude.

Kế hoạch chưa chọn/mua hosting, chưa cài tunnel hoặc sửa runtime, chưa deploy hoặc thao tác tài khoản Claude/Auth0. Không yêu cầu làm UCP chat, native payment, Directory publication hoặc MCP Apps trước khi kết nối tool chạy được. Chưa có retailer thật, nên chưa có bằng chứng bán hàng hoặc thu tiền thật.

Nguồn cập nhật và các điều kiện tài khoản/host chi tiết: [research ngày 2026-10-10](CLAUDE_REMOTE_MCP_RESEARCH_2026-10-10.md). Repo baseline và các kiểm tra trước kế hoạch: [project check](PROJECT_CHECK_2026-10-10.md).
