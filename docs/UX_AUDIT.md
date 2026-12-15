# Đánh giá UX ShowMeOut: Superadmin, Retailer và Người mua

Nhánh `catalog-target`, đọc ngày 14/12/2026. Đây là review chỉ đọc: không sửa code, không chạy app. Mọi nhận xét dựa trên JSX/HTML được render, state, validation, routing và text hiển thị trong code. Đường dẫn file tính từ gốc repo. Số dòng là số dòng trong file tại thời điểm đọc.

**Ba vai trò và nơi họ thao tác**

| Vai trò | Ứng dụng | File chính |
|---|---|---|
| Superadmin | Retailer Portal, tab `/platform*` | `apps/retailer-portal/platform-view.ts`, `readiness-view.ts` (reviewView), `access-view.ts`, `server.ts` |
| Retailer (chủ shop/nhân viên) | Retailer Portal: landing, `/access`, `/catalog`, `/imports`, `/orders`, `/policies`, `/readiness` | `landing-view.ts`, `onboarding-view.ts`, `catalog-wizard.ts`, `connect-view.ts`, `file-view.ts`, `push-view.ts`, `imports-view.ts`, `view.ts`, `i18n/vi.ts` |
| Người mua | Web agent chat + giỏ hàng trượt, trang xác nhận đơn của shop | `apps/demo-client/shopping-view.ts`, `main.ts`, `chat.ts`, `apps/mock-retailer/hosted.ts` |

**Mức độ:** 🔴 Cao (chặn luồng) · 🟠 Trung bình (gây khựng) · 🟢 Thấp (thẩm mỹ/copy)

---

## Bước 1. Người dùng mới (First-time user)

### Superadmin
- **Bấm vào đâu đầu tiên:** đăng nhập xong được chuyển thẳng tới `/platform` (`server.ts:206`, route retailer redirect về `/platform`). Trang này xếp chồng 5 khối: Shop mới, Đồng bộ danh mục, Shop trên nền tảng, Mức sẵn sàng, Yêu cầu hỗ trợ kết nối (`view.ts:103`). Khối "Shop mới chờ duyệt" nằm đầu nên việc đầu tiên khá rõ. Nhưng "Yêu cầu hỗ trợ kết nối" (shop đang chờ người gọi lại) nằm cuối trang, không có badge đếm.
- **Thuật ngữ mơ hồ:** "Nhật ký kiểm toán", "Adapter của nhà bán hàng", "Mã tài khoản Auth0", "Danh mục hệ thống (theo Google Product Taxonomy)", "cách ly". Copy nhắc tới mục "Trở thành nhà bán hàng" (`vi.ts:693`) trong khi nút ở landing là "Đăng ký bán hàng" (`vi.ts:9`).
- **Quá nhiều bước:** duyệt shop có 1 bấm, ổn. Nhưng duyệt **từng sản phẩm** bắt buộc gõ lý do cả khi bấm "Duyệt" (`platform-view.ts:84-87, 96`), và việc duyệt người được chia ra hai nơi: shop mới ở `/platform`, nhân viên ở `/access` (`access-view.ts:41`).

### Retailer
- **Bấm vào đâu đầu tiên:** landing có 2 lối vào rõ ràng ("Đăng ký bán hàng" và "Đăng nhập"). Sau khi đăng nhập, người chưa được duyệt chỉ thấy đúng một tab "Quyền truy cập Portal" (`view.ts:36` `pendingNav`). Hướng đi rõ.
- **Thuật ngữ mơ hồ:** chữ "danh mục" vừa nghĩa là *catalog* ("Kết nối danh mục", tab nav, `vi.ts:810`) vừa nghĩa là *category* ("Danh mục", cột `danh_muc`). Cùng một việc được gọi bằng 3 tên: "Kết nối danh mục" (nav), "Kết nối sản phẩm" (nút ở Tổng quan, `vi.ts:967`), "Kết nối" (bước wizard). Các từ kỹ thuật lộ ra ngoài: "Push API", "adapter", "Phiên bản dòng", "Cách ly", "Phiên bản {n}", "Pending/Running/Succeeded/Dead" (`vi.ts:910`), "retailer-rest-v1" (`vi.ts:772`), "docs/ADAPTER_SETUP.md", "docs/INGESTION_API.md" (đường dẫn trong repo, retailer không mở được).
- **Quá nhiều thông tin/bước:** form đăng ký có 9 ô, trong đó Website là bắt buộc (`onboarding-view.ts:62`). Ở `/catalog`, shop thấy cùng lúc **hai thanh tiến độ**: thanh 7 bước onboarding (`view.ts:141-144`) và thanh 4 bước của wizard (`catalog-wizard.ts:58-63`). Nhãn 4 bước còn đổi theo phương thức (Push: "Chọn nguồn/Tạo khóa/Gửi danh mục/Kiểm tra", `catalog-wizard.ts:100`).

### Người mua
- **Bấm vào đâu đầu tiên:** màn đầu có một câu hỏi, ô chat và 4 gợi ý (`shopping-view.ts:79-81`). Rõ ràng.
- **Mơ hồ:** **toàn bộ giao diện người mua là tiếng Anh** (`<html lang="en">`, `shopping-view.ts:73`; trang xác nhận đơn `mock-retailer/hosted.ts` cũng `lang="en"`), trong khi landing quảng bá "Trợ lý mua sắm ShowMeOut" cho người mua Việt Nam, và giá là VND. Giá in theo kiểu Mỹ `249,000 VND` (`shopping-view.ts:65`). Các nhãn kỹ thuật "Catalog snapshot · not reserved", "Stale snapshot", "Freshness not supplied" (`shopping-view.ts:220`), "Recover original request" (`:134`).
- **Bước thừa:** sửa số lượng rồi bấm Check out thì app chỉ lưu và báo "Saving your changes first. Then press Check out again." (`shopping-view.ts:529-530`). Người dùng phải bấm thanh toán hai lần.

---

## Bước 2. Độ hữu dụng (Utility)

### Superadmin
- Bảng shop (`platform-view.ts:67-71`) chỉ có số sản phẩm và trạng thái. Không có số đơn, điểm chất lượng hay mức sẵn sàng trên cùng một dòng; những thứ đó nằm ở bảng "Mức sẵn sàng" riêng (`readiness-view.ts:72-76`). Muốn quyết định "khóa shop này không" thì phải dò 2–3 bảng bằng mắt.
- Nhật ký (`platform-view.ts:111-118`) in trạng thái thô (`escape(event.state)` → `active`, `suspended`, `rejected`), người thực hiện là 8 ký tự băm, giờ theo UTC. Không lọc được theo shop hay khoảng ngày.
- "Lỗi feed trong lần nhập gần nhất" in mã lý do thô (`platform-view.ts:102-103`).
- Bảng taxonomy với mã node Google (`platform-view.ts:104-108`) và thẻ "Adapter của nhà bán hàng" ở `/platform/health` (`connectionView`, `platform-view.ts:125-136`, đọc `/admin/source` của nguồn đơn lẻ cũ) ít giá trị cho việc vận hành nhiều shop và dễ gây hiểu nhầm là "toàn hệ thống khỏe".
- Danh sách sản phẩm cắt ở 200 dòng ("200 sản phẩm đầu", `vi.ts:725`) và không phân trang.

### Retailer
- **Giá từ CSV chỉ hiện 15 phút** sau thời điểm xuất file (`vi.ts:236, 424`). Với shop dùng CSV (cách được gợi ý nhiều nhất, `connect-view.ts:26`), gần như lúc nào khách cũng thấy "Xem giá tại cửa hàng". Đây là quyết định sản phẩm đã duyệt, nhưng về mặt utility, shop nhập file xong vẫn không bán được với giá hiển thị. Cần nói rõ hệ quả này ngay ở bước chọn phương thức, không chỉ khi trả lời câu hỏi gợi ý.
- **Tổng quan của shop** chỉ có số đơn và lần nhập gần nhất (`view.ts:132`). Các ô "Cần xử lý" / "Bắt đầu" (`overview-view.ts`) chỉ dành cho retailer cũ, không có cho shop đã đăng ký. Bảng "Đơn theo shop" vẫn hiện cho shop chỉ có chính nó (`view.ts:198+`).
- **Đơn hàng** (`orders-view.ts:35-37`): chỉ có mã đơn, trạng thái, số tiền, giờ UTC, kênh. Không có sản phẩm nào, số lượng bao nhiêu, cũng không có link sang trang đơn của shop. Shop vẫn phải mở hệ thống riêng để biết cần giao gì. Bộ lọc "Shop" và cột "Shop" thừa với tài khoản một shop.
- **Lịch sử nhập** (`imports-view.ts`) được viết cho dev: mã job UUID, "worker lease", "Phiên bản", tỷ lệ chấp nhận, bảng giải thích trạng thái tiếng Anh (`:47`), thời gian ISO thô `row.created_at` (`:46`), mã lý do thô `invalid_source_item` (`:54`). Câu hỏi thật của shop là "sản phẩm nào lỗi, sửa ở đâu" thì phải tự đối chiếu `source_id`.
- **Xem thử như AI** (`readiness-view.ts:51`) có khối JSON "Dữ liệu AI nhận". Shop không dùng được khối này.
- Thời gian hiển thị 3 kiểu khác nhau: giờ Việt Nam (`vnTime`), "UTC" (`push-view.ts:5`, `imports-view.ts:15`, `orders-view.ts:7`), và chuỗi ISO thô. Tiền cũng 3 kiểu: `249.000 ₫`, `249,000 VND` (`push-view.ts:24`), `249.000 VND` (salesView).

### Người mua
- **Thẻ sản phẩm chỉ hiện cho tin nhắn có kết quả gần nhất** (`shopping-view.ts:143`). Kéo lên đọc lại câu trả lời cũ ("xem các thẻ bên dưới") thì thẻ đã biến mất, không so sánh được với lần tìm trước.
- Chi tiết sản phẩm hiện các dòng metadata ít giá trị ("Catalog snapshot · not reserved", "Freshness not supplied") nhưng lại không có mô tả, chất liệu, ảnh thứ hai.
- Khối "How I searched" (`shopping-view.ts:51-63`) hữu ích cho demo, nhưng với người mua thật thì là nhiễu.

---

## Bước 3. Tình huống khó chịu (Edge cases & friction)

### Empty state
- **Retailer:** shop mới vào `/` thấy thẻ "Sản phẩm của shop" và nút "Kết nối sản phẩm" (`view.ts:32`). Tốt. Nhưng `/imports` lúc chưa có gì hiện 4 khối rỗng liên tiếp ("Chưa có lần nhập", "Chưa có tác vụ", bảng chú giải trạng thái…) thay vì một lời mời duy nhất về `/catalog`.
- **Superadmin:** các bảng rỗng đều có câu `role="status"`. Ổn.
- **Người mua:** giỏ rỗng có minh họa, lời giải thích và nút "Keep shopping" (`shopping-view.ts:141`). Tốt. Tìm không ra thì chỉ có "No products returned. Send a new message to search again." mà không gợi ý từ khác. Nếu đang bật bộ lọc danh mục thì có cảnh báo riêng.

### Nhập sai / lỗi hệ thống
- 🔴 **Trang lỗi chung của Portal làm rơi phiên và vai trò.** Mọi lỗi không thuộc nhóm form CSV/feed/adapter đều đi về `portalPage(...,'/error', undefined, ...)` (`server.ts:593`): `session` là `undefined`, nên sidebar hiện menu retailer mặc định không có tài khoản, và nút đổi ngôn ngữ/giao diện mất CSRF. Nội dung là "Không hoàn tất được yêu cầu" + **mã lỗi thô** (`view.ts:110`, ví dụ `portal_request_failed`, `action_in_progress`, `invalid_input`). Lời khuyên luôn là "Quay về Kết nối danh mục", kể cả khi người gặp lỗi là superadmin vừa khóa shop. Các trang GET của retailer gọi API không bọc `optional` (`server.ts:217-219`: `/admin/source`, `/admin/imports`, `/admin/mappings`), nên chỉ cần API chậm hay rớt là cả trang thành trang lỗi này.
- 🔴 **Lưu chính sách lỗi là mất trắng nội dung.** `/actions/store-policies` lỗi thì render `policiesView(undefined, '', error)` (`server.ts:593` → `policies-view.ts:13`). Text Giao hàng/Đổi trả vừa gõ (tới vài nghìn ký tự) không được trả lại, chỉ có mã lỗi và link "Đăng nhập" dù người dùng vẫn đang đăng nhập. Lưu thành công thì chỉ redirect, không có thông báo "Đã lưu".
- 🟠 Bấm 2 lần liên tiếp (double-submit) bị chặn bằng `action_in_progress` 409 (`server.ts:353`) và rơi vào trang lỗi chung ở trên.
- 🟠 Thông báo lỗi kèm mã kỹ thuật: `importErrors()[error]+' ('+error+')'` (`view.ts:88`), "Không xử lý được yêu cầu (`mã`)." làm fallback (`file-view.ts:51`, `connect-view.ts:70`), `outcome_code` thô của push bị chặn (`push-view.ts:26`), "Lỗi gần nhất `mã`" (`imports-view.ts:29`).
- 🟠 Upload CSV: thiếu "thời điểm xuất" hoặc chọn cả hai thì báo lỗi (`server.ts:339-341`) và **phải chọn lại file** (input file không giữ được giá trị sau redirect, `file-view.ts:118`). Trường này bắt buộc nhưng UI không đánh dấu `*`, cũng không mặc định "Bây giờ".
- **Người mua:** lỗi trạng thái giỏ ghép chuỗi kỹ thuật "Active cart read returned an HTTP error (HTTP 502)" (`shopping-view.ts:66-67, 104-110`). Chat lỗi thì câu nhắn được trả lại vào ô nhập (`undo()`). Tốt. Khi chat tắt, link thay thế dẫn tới trang dev `/search?q=tee` tiếng Anh, có "UCP protocol exchange" và "v1 mapping reference" (`shopping-view.ts:163`, `main.ts:49-50, 101`).

### Quay lại / thoát ngang
- **Retailer:** form đăng ký shop lỗi thì giữ lại toàn bộ giá trị (`server.ts:117-126` `returnedForm`). Tốt. Wizard nhớ bước theo dữ liệu đã lưu (`catalog-wizard.ts:14-26`). Tốt. Nhưng các trang chờ ("Đang nhập sản phẩm", "Đang chờ ShowMeOut duyệt") **không tự cập nhật** vì Portal không cho script (`landing-view.ts:4`), và code không có email/thông báo nào. Câu "Trang này hiện kết quả khi có quyết định" (`vi.ts:959`) dễ hiểu nhầm là trang sẽ tự đổi.
- **Người mua:** sau **30 phút không hoạt động** (`guest-session.ts`, mặc định), chat và giỏ bị xóa. Có ghi chú nhỏ trong sidebar (`shopping-view.ts:98`). Trên mobile, sidebar bị đóng mặc định (`shopping-view.ts:451`), nên người mua thường không đọc được cảnh báo này trước khi mất giỏ. Xác nhận đơn mở **tab mới** (`shopping-view.ts:293`): đây là điểm dễ "lạc" nhất. Code có polling trạng thái và nút "Check now", nhưng trang của shop không có link quay về chat.

---

## Bước 4. Đề xuất cải thiện cụ thể

### 4.1 Superadmin

| # | Cảm nhận của user | Vị trí trong codebase | Mức độ | Cách cải thiện |
|---|---|---|---|---|
| S1 | "Tôi khóa một shop, mạng chập một nhịp, thế là ra trang lỗi có menu của retailer, chữ `portal_request_failed` và nút 'Quay về Kết nối danh mục'. Tôi đâu có danh mục nào." | `server.ts:593`, `view.ts:110` | 🔴 Cao | Truyền `session` và `role` vào trang lỗi. Đặt link quay lại theo `returnFor(request.url)` (đã có map `actionReturn`, `server.ts:112`). Với lỗi của action, redirect về đúng anchor kèm `?error=` như đang làm cho `shop-decide`. Dịch mã sang câu, chỉ để mã trong `<details>`. |
| S2 | "Duyệt một sản phẩm mà cũng bắt gõ lý do. Có 30 sản phẩm lẻ là 30 lần gõ." | `platform-view.ts:84-87, 96` (`decide` dùng chung `required` cho Duyệt và Gỡ) | 🟠 TB | Chỉ bắt lý do khi Ẩn/Gỡ/Từ chối. Nút "Duyệt" gửi form riêng, không cần `reason`. |
| S3 | "Shop mới thì duyệt ở 'Nhà bán hàng', nhân viên lại ở 'Quyền truy cập Portal'. Tôi không biết có ai đang chờ." | `access-view.ts:41`, `platform-view.ts:33-57`, `view.ts:38` `platformNav` | 🟠 TB | Gom vào một hộp "Chờ duyệt". Hoặc ít nhất gắn badge đếm lên tab nav cho Shop mới, Nhân viên, Sản phẩm chờ duyệt và Yêu cầu hỗ trợ. |
| S4 | "Nút Tạm ngưng và Khóa đứng sát nhau, dùng chung một ô lý do. Khác nhau thế nào thì phải đọc dòng chữ xám dưới đáy bảng." | `platform-view.ts:63-71, 78`; `vi.ts:716` | 🟠 TB | Gắn giải thích ngắn vào `title`/nhãn nút ("Tạm ngưng: ẩn tạm, shop tự sửa được" / "Khóa: vi phạm nghiêm trọng"). Bấm Khóa thì hỏi xác nhận lần hai (như "Press again" bên người mua). |
| S5 | "Nhật ký hiện `suspended`, người làm là `a1b2c3d4`, giờ UTC. Tôi phải tự đổi sang giờ Việt Nam." | `platform-view.ts:22, 116`; `vi.ts:151` | 🟠 TB | Map `state` qua `sellerLabel/productLabel`. Dùng `vnTime` như phía retailer. Hiện email/tên người thao tác cho superadmin. Thêm lọc theo shop/loại. |
| S6 | "Trang chủ admin dài 5 khối. Yêu cầu hỗ trợ kết nối, việc cần gọi lại cho shop, nằm tận cuối." | `view.ts:103` (thứ tự `sellersView + shopReadinessView + onboardingListView`) | 🟠 TB | Đưa "Yêu cầu hỗ trợ" (trạng thái Mới) lên ngay sau "Shop mới". Gộp "Mức sẵn sàng" vào bảng shop (thêm cột Bước/Điểm). |
| S7 | "Không hiểu 'Đồng bộ danh mục', 'Adapter của nhà bán hàng' khác 'Tình trạng kết nối' chỗ nào. Thẻ adapter báo 'Khỏe' nhưng shop khác đang lỗi." | `platform-view.ts:73-75, 125-136`; `server.ts:190-193` | 🟠 TB | Ở `/platform/health`, bỏ hoặc đổi tên thẻ `connectionView` thành "Nguồn demo cũ (một retailer)". Dùng một bảng sync-health theo shop làm nguồn sự thật duy nhất. |
| S8 | "Lỗi feed chỉ hiện `invalid_source_item · 12 dòng`." | `platform-view.ts:102-103` | 🟢 Thấp | Dùng lại map `reasons()` của `imports-view.ts:10` và ghi tên shop. |
| S9 | "Bảng taxonomy Google nằm ngay trang kiểm duyệt, tôi không bao giờ dùng." | `platform-view.ts:104-108` | 🟢 Thấp | Chuyển sang trang trợ giúp riêng hoặc tài liệu. |
| S10 | "Copy nói mục 'Trở thành nhà bán hàng' nhưng ở landing lại là 'Đăng ký bán hàng'." | `vi.ts:693` vs `vi.ts:9` | 🟢 Thấp | Thống nhất một tên. |
| S11 | "Danh sách sản phẩm chỉ 200 dòng đầu, không có trang tiếp." | `platform-view.ts:91`, `vi.ts:725` | 🟢 Thấp | Thêm phân trang `?page=`, hoặc nói rõ "lọc để thu hẹp". |

### 4.2 Retailer

| # | Cảm nhận của user | Vị trí trong codebase | Mức độ | Cách cải thiện |
|---|---|---|---|---|
| R1 | "Tôi gõ chính sách đổi trả mất 15 phút, bấm Lưu bị lỗi, quay lại thì trắng trơn." | `server.ts:507-514, 593`; `policies-view.ts:13` | 🔴 Cao | Khi lỗi, render lại `policiesView` với chính `body` vừa gửi (như `returnedForm` của đăng ký). Thêm thông báo "Đã lưu bản {n}" sau redirect (`?saved=1`). |
| R2 | "API chậm một chút là cả trang Tổng quan/Danh mục thành trang lỗi kỹ thuật." | `server.ts:217-219` (`sourceSchema.parse(await call(...))` không `optional`), `server.ts:593`, `view.ts:110` | 🔴 Cao | Bọc các lời gọi phụ bằng `optional` như đã làm ở `/platform` (`server.ts:170`), hiển thị từng thẻ "chưa tải được". Trang lỗi chung giữ session/nav (xem S1). |
| R3 | "Shop tôi bán trên Facebook/Shopee, không có website HTTPS. Form bắt buộc ô Website nên tôi không đăng ký được." | `onboarding-view.ts:62` (`input('website',true,…)`), `vi.ts:954` | 🔴 Cao (với nhóm shop nhỏ) | Cho phép để trống hoặc nhận link trang Facebook/Shopee. Giữ cảnh báo `website_unknown` ở bước Kiểm tra (đã có, `vi.ts:929`). |
| R4 | "Đăng ký xong thì trang bảo 'sẽ hiện kết quả khi có quyết định'. Tôi F5 cả ngày vì không có email." | `onboarding-view.ts:92`, `vi.ts:959`; không có code gửi mail trong `apps/` | 🟠 TB | Đổi copy thành "Tải lại trang để xem kết quả. Thường mất …". Hiện thời gian dự kiến. Nếu được, thêm `<meta http-equiv="refresh">` 60 giây cho đúng trang chờ, hoặc gửi email khi duyệt. |
| R5 | "Menu ghi 'Kết nối danh mục', nút ghi 'Kết nối sản phẩm', file lại có cột 'Danh mục' là loại hàng. Tôi tưởng phải tạo danh mục trước." | `vi.ts:810, 967, 26-28`; `view.ts:33` `shopNav` | 🟠 TB | Chọn một từ cho catalog: "Sản phẩm" / "Kết nối sản phẩm". Giữ "Danh mục" chỉ cho category. Áp dụng cho nav, tiêu đề trang, bước 4 của thanh tiến độ. |
| R6 | "Ở trang Kết nối tôi thấy 2 thanh tiến độ, 7 bước và 4 bước, không biết mình đang ở bước nào." | `view.ts:141-144` + `catalog-wizard.ts:58-63` | 🟠 TB | Trên `/catalog`, ẩn thanh 7 bước, hoặc thu gọn còn "Bước 4/7: Kết nối sản phẩm" làm eyebrow cho wizard. Giữ nhãn 4 bước cố định cho mọi phương thức. |
| R7 | "'Push API', 'Cơ sở dữ liệu riêng / adapter / PostgreSQL' là gì? Có chữ `docs/ADAPTER_SETUP.md` nhưng tôi bấm không được." | `connect-view.ts:42-48, 73`; `vi.ts:40-43, 261` | 🟠 TB | Ghi nhãn theo nhu cầu: "Đội kỹ thuật gửi tự động (cho lập trình viên)". Đẩy adapter/push xuống "Tùy chọn nâng cao". Thay đường dẫn repo bằng link tài liệu thật hoặc "Gửi hướng dẫn cho kỹ thuật viên". |
| R8 | "Tôi chọn CSV vì app gợi ý, nhập xong vẫn thấy khách bị 'Xem giá tại cửa hàng'." | `vi.ts:236, 424`; `connect-view.ts:26-27, 53` (cảnh báo chỉ hiện khi đã trả lời câu hỏi gợi ý) | 🟠 TB | Hiện câu "Giá từ file chỉ hiện 15 phút sau thời điểm xuất" ngay trên thẻ CSV. Sau khi nhập, ở thẻ "Nguồn đang dùng", ghi số phân loại đang ẩn giá kèm gợi ý chuyển sang link tự cập nhật. |
| R9 | "Upload CSV bị báo thiếu thời điểm xuất, và tôi phải chọn lại file từ đầu." | `file-view.ts:118-121`, `server.ts:339-341` | 🟠 TB | Đặt `required`/`*` rõ ràng. Mặc định radio "Vừa xuất xong (bây giờ)" / "Không biết" thay vì ô datetime + checkbox loại trừ nhau. Kiểm tra ở client trước khi gửi (form native `required` là đủ). |
| R10 | "Ghép cột adapter bắt chọn 'Phiên bản dòng', 'Giá trị còn hàng', 'Giá trị hết hàng'. Tôi không biết điền gì." | `view.ts:91-96` (mảng `keys`, `rowRevision` là `required`), `vi.ts:875, 886-887` | 🟠 TB | Đổi nhãn kèm ví dụ: "Cột ghi lần cập nhật (vd: updated_at)". Hiện 3 giá trị mẫu đọc từ nguồn ngay cạnh ô "còn hàng/hết hàng". Cho phép bỏ trống revision nếu API tự sinh. |
| R11 | "Thông báo lỗi có kèm mã như `(duplicate_variant)` hoặc 'Không xử lý được yêu cầu (`shop_busy`).'" | `view.ts:88`, `file-view.ts:51`, `connect-view.ts:70`, `push-view.ts:26`, `imports-view.ts:29` | 🟠 TB | Fallback chung: "Có lỗi chưa rõ. Thử lại sau ít phút, nếu vẫn lỗi gửi mã này cho ShowMeOut: …" và để mã trong `<small>`. Bổ sung câu tiếng Việt cho mã `outcome_code` của push. |
| R12 | "Trang Lịch sử nhập toàn chữ kỹ thuật: Pending/Running/Dead, job UUID, worker lease, thời gian kiểu `2026-12-14T08:15:09.123Z`." | `imports-view.ts:8, 46-47, 54-55`; `vi.ts:910, 521, 525` | 🟠 TB | Gộp lại thành "Lần nhập: thời gian (giờ VN), kết quả, số dòng lỗi, [Tải file lỗi]". Ẩn bảng job vào `<details>` "Chi tiết kỹ thuật". Dịch trạng thái qua `sourceState`, định dạng thời gian bằng `vnTime`. |
| R13 | "Trang chờ nhập chỉ có nút 'Kiểm tra lại', tôi không biết đợi bao lâu." | `catalog-wizard.ts:96-97, 118-119`; `vi.ts:69` | 🟢 Thấp | Ghi rõ "thường dưới 1 phút với 1.000 dòng". Có thể dùng `<meta refresh>` trên đúng trạng thái `waiting`. |
| R14 | "Đơn hàng chỉ có mã đơn và tổng tiền. Tôi không biết khách mua món gì." | `orders-view.ts:37` | 🟠 TB | Thêm cột số sản phẩm / tên sản phẩm đầu tiên và link "Mở đơn trong hệ thống shop". Ẩn bộ lọc/cột "Shop" khi `platform.shop` có giá trị. |
| R15 | "Giờ đơn hàng ghi UTC, giờ đăng ký ghi giờ VN, lịch sử nhập ghi ISO." | `orders-view.ts:7`, `push-view.ts:5`, `imports-view.ts:15`, `onboarding-view.ts:9`; `vi.ts:982` "ngày theo giờ UTC" | 🟢 Thấp | Dùng `vnTime` ở mọi nơi. Báo cáo theo ngày VN. |
| R16 | "Giá chỗ thì `249.000 ₫`, chỗ thì `249,000 VND`." | `push-view.ts:24` (`toLocaleString('en-US')`), `view.ts:201`, `file-view.ts:53` | 🟢 Thấp | Một helper `money()` dùng chung, `vi-VN` + `₫`. |
| R17 | "Trang Nhân viên có cột 'Mã tài khoản Auth0'." | `access-view.ts:43`, `vi.ts:139` | 🟢 Thấp | Hiện email/tên. Ẩn subject vào `title`. |
| R18 | "Xem thử như AI có khối JSON, tôi không hiểu." | `readiness-view.ts:51` | 🟢 Thấp | Chỉ giữ thẻ sản phẩm. JSON để sau một cờ "chế độ kỹ thuật". |
| R19 | "Yêu cầu hỗ trợ lại hỏi số sản phẩm và liên hệ, dù tôi đã khai lúc đăng ký. Mức chọn còn khác (dưới 1.000 vs dưới 100)." | `connect-view.ts:79-86`, `onboarding.ts` `catalogSizes` vs `shop-profile.ts` `shopSizes` | 🟢 Thấp | Điền sẵn từ hồ sơ shop. Dùng chung một thang kích thước. |
| R20 | "Trang Chính sách luôn hiện đủ ô FAQ trống, dài cả màn hình." | `policies-view.ts:18-19` | 🟢 Thấp | Hiện số FAQ đã có + 1 ô trống, có nút "Thêm câu hỏi" (không cần JS: `<details>`). |

### 4.3 Người mua

| # | Cảm nhận của user | Vị trí trong codebase | Mức độ | Cách cải thiện |
|---|---|---|---|---|
| B1 | "Web bán đồ Việt, giá VND mà toàn tiếng Anh: 'Add to cart', 'Check out', 'Waiting for your confirmation'. Mẹ tôi không dùng được." | `shopping-view.ts:73` (`lang="en"`) và mọi chuỗi UI; `main.ts:37-42`; `mock-retailer/hosted.ts` | 🔴 Cao | Tách chuỗi ra `i18n` như Portal (`retailer-portal/i18n/vi.ts`), mặc định `vi`, có nút đổi ngôn ngữ. Gợi ý mẫu bằng tiếng Việt ("Áo sơ mi xanh dưới 300k"). Trang xác nhận đơn của shop cũng vậy. |
| B2 | "Tôi bấm 'Check out', nó chỉ lưu số lượng rồi bảo tôi bấm lại." | `shopping-view.ts:529-530` | 🟠 TB | Sau khi `update` thành công thì tự gọi tiếp `checkout` (chuỗi hai bước trong cùng một lần bấm), chỉ dừng nếu update bị từ chối. |
| B3 | "Hỏi tiếp một câu thì mấy mẫu áo ở trên biến mất. Tôi muốn so với lúc nãy." | `shopping-view.ts:143` (chỉ lấy `latest`) | 🟠 TB | Render thẻ ngay dưới từng tin nhắn có `results` (dữ liệu đã có trong `messages`), hoặc nút "Xem lại kết quả" thu gọn. |
| B4 | "Quay lại sau bữa trưa thì giỏ hàng mất sạch. Cảnh báo 30 phút nằm trong sidebar đóng trên điện thoại." | `shopping-view.ts:98, 451`; `guest-session.ts` (30 phút) | 🟠 TB | Đưa cảnh báo vào ngăn giỏ khi giỏ có hàng ("Giỏ giữ trong 30 phút không hoạt động"). Khi phiên hết, hiện lại danh sách món vừa có để thêm lại nhanh. |
| B5 | "Nhãn 'Catalog snapshot · not reserved', 'Stale snapshot', 'Freshness not supplied' là sao? Còn hàng hay không?" | `shopping-view.ts:220`; `availability` in thô (`:219`) | 🟠 TB | Thay bằng ngôn ngữ người mua: "Còn hàng (cập nhật 10 phút trước)", "Giá có thể đã đổi, shop sẽ xác nhận". Map `in_stock/out_of_stock` sang chữ. |
| B6 | "Giỏ báo 'Active cart read returned an HTTP error (HTTP 502)'." | `shopping-view.ts:66-67, 104-110, 129` | 🟠 TB | Một câu: "Chưa tải được giỏ hàng. Thử lại." + nút Thử lại. Mã HTTP đưa vào `<details>`. |
| B7 | "'Recover original request', 'Outcome pending' nghĩa là gì? Tôi chỉ muốn biết đã thêm vào giỏ chưa." | `shopping-view.ts:133-134, 160`; `main.ts:40-41` | 🟠 TB | Đổi copy: "Lần thao tác trước chưa rõ kết quả. Kiểm tra lại" (một nút). Ẩn khái niệm request key. |
| B8 | "Bấm xác nhận đơn mở tab mới. Xác nhận xong tôi không biết quay lại đâu." | `shopping-view.ts:293`; `mock-retailer/hosted.ts` | 🟠 TB | Trang shop sau khi đặt xong có nút "Quay lại trợ lý" (dùng `return_url`). Hoặc mở cùng tab và quay về `/?c=…`. Giữ polling hiện có. |
| B9 | "Chat bị tắt, link 'browse products' mở ra trang trắng tiếng Anh với 'UCP protocol exchange'." | `shopping-view.ts:163` → `main.ts:101-110, 49-50` | 🟠 TB | Khi chat tắt, dùng bộ lọc Danh mục ngay trong trang (đã hoạt động không cần model, `shopping-view.ts:310`). Bỏ link sang trang dev. |
| B10 | "Không tìm ra gì thì chỉ bảo 'gửi tin nhắn mới'." | `shopping-view.ts:149` | 🟢 Thấp | Gợi ý 2–3 từ khóa hoặc danh mục có hàng. |
| B11 | "Giá ghi '249,000 VND' kiểu Mỹ." | `shopping-view.ts:65` | 🟢 Thấp | `toLocaleString('vi-VN')` + `₫`. |
| B12 | "Khung 'How I searched' chiếm chỗ dưới mỗi câu trả lời." | `shopping-view.ts:51-63` | 🟢 Thấp | Giữ cho demo nhưng ẩn mặc định trên mobile, hoặc chỉ hiện khi bật chế độ demo. |

---

## Ưu tiên sửa (theo tác động / công sức)

1. **R1 + S1 + R2:** trang lỗi chung giữ session/nav, link quay lại đúng chỗ, không mất nội dung form chính sách. Một chỗ sửa (`server.ts:550-593`) gỡ được 3 vấn đề Cao.
2. **B1:** Việt hóa giao diện người mua (chat, giỏ, trang xác nhận đơn). Đây là thứ giám khảo thấy đầu tiên trong demo.
3. **R3:** bỏ bắt buộc Website khi đăng ký.
4. **R5 + R6 + R7:** thống nhất thuật ngữ "sản phẩm/danh mục", một thanh tiến độ, đẩy Push API/adapter xuống mục nâng cao.
5. **B2 + B3:** checkout một lần bấm, giữ thẻ sản phẩm theo từng câu trả lời.
6. **R12 + R11:** dịch mã lỗi/trạng thái, chuẩn hóa thời gian giờ VN và tiền `₫`.
7. **S2 + S3:** duyệt sản phẩm không cần lý do, gom hàng chờ duyệt có badge.

*Không đánh giá:* hành vi thực tế của model Gemini (nội dung câu trả lời), hiệu năng, accessibility chi tiết, và luồng Claude/MCP Apps (`apps/api/mcp-app-view.ts`) vì không thuộc 3 giao diện trên.
