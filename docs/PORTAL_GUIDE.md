# Hướng dẫn Retailer Portal

Portal là nơi nhân viên cửa hàng (gọi là **operator**) quản lý việc bán hàng qua AI: kết nối dữ liệu sản phẩm, duyệt dữ liệu, bật/tắt kênh, đặt quy định checkout và xem đơn hàng.

Địa chỉ: giá trị `PORTAL_ORIGIN` trong `.env`. Đăng nhập bằng Auth0.

Trong khu vực tài khoản, bấm **VI** hoặc **EN** để mở danh sách ngôn ngữ. Bấm mặt trăng để chuyển ngay sang giao diện tối, mặt trời để chuyển sang sáng. Mặc định Portal dùng tiếng Việt và theo giao diện thiết bị cho đến lần đầu bạn tự chọn. Trình duyệt lưu từng lựa chọn trong cookie một năm, kể cả khi đăng xuất. Đổi tùy chọn sẽ tải lại trang, nên hãy lưu biểu mẫu và sao chép khóa Push API dùng một lần trước khi đổi.

---

## Hai vai trò, hai giao diện

Portal có hai loại người dùng, mỗi bên chỉ thấy tab của mình:

- **Retailer operator** (nhân viên shop): làm việc trên shop của mình.
- **Super admin** (quản trị viên hệ thống ShowMeOut): quản trị cả nền tảng, **không** có action nào ở Overview, Catalog connection, Import history, Orders, Checkout, AI channels, Store policies. Mở một trang của retailer sẽ bị chuyển về `/platform`; gửi action của retailer bị từ chối (`retailer_action_only`). Ngược lại operator mở trang platform bị chuyển về `/`, API trả `super_admin_required`.

Chưa đăng nhập (kể cả sau khi bấm Sign out, hay mở `/logout`): không hiện tab nào, chỉ có trang **You are signed out** với nút **Sign in** (`/signed-out`).

### Tab của retailer operator

| Trang | Dùng để |
| --- | --- |
| **Overview** | Tình trạng chung, các bước bắt đầu, việc cần xử lý, doanh số |
| **Catalog connection** | Kết nối nguồn, map trường, preview, duyệt mapping, chạy import |
| **Import history** | Lịch sử import, job, bản ghi bị cách ly |
| **Orders** | Danh sách đơn đã xác nhận, lọc theo kênh/shop/trạng thái |
| **Checkout** | Quy định thông tin người mua khi checkout |
| **AI channels** | Bật/tắt kênh Claude và web agent |
| **Store policies** | Vận chuyển, đổi trả, liên hệ, FAQ của shop (hiện ở trang checkout của shop, không hiện trong chat) |
| **Portal access** | Xem trạng thái quyền của mình, xin quyền |

### Tab của super admin

| Trang | Dùng để |
| --- | --- |
| **Retailers** (`/platform`) | Tạm ngưng (Suspend), khóa (Lock), kích hoạt lại (Reactivate) từng shop, bắt buộc ghi lý do. Shop không active biến mất khỏi search trên mọi kênh; dữ liệu giữ nguyên |
| **Catalog moderation** (`/platform/catalog`) | Ẩn (Hide) / gỡ (Remove) / khôi phục sản phẩm vi phạm; báo cáo chất lượng dữ liệu (thiếu category, category lạ không map được, thiếu thuộc tính, giá bất thường so với trung vị category, giá hết hạn); lỗi feed của lần import gần nhất; bảng taxonomy hệ thống |
| **All orders** (`/platform/orders`) | Đơn của mọi shop, lọc theo trạng thái / shop / kênh, kèm checkout chưa rõ kết quả. Đơn COD của các seller chưa đăng ký shop cũng xử lý ở đây; đơn của shop đã đăng ký do shop tự xử lý |
| **Connection health** (`/platform/health`) | Sức khỏe adapter (nguồn catalog, lần đồng bộ cuối, job import lỗi) + API, giới hạn tải, khóa ghi (trang Operations cũ) |
| **Portal access** | Duyệt / thu hồi tài khoản nhân viên retailer |
| **Audit log** (`/platform/audit`) | Mọi quyết định: shop, sản phẩm, quyền truy cập; ai (mã băm), lúc nào, lý do |

Chưa làm (ngoài MVP): phân xử khiếu nại giữa khách và shop, log lời gọi agent và tỷ lệ chuyển đổi, cấp/thu quyền agent client và giới hạn tần suất theo client, chặn checkout của shop bị khóa khi sản phẩm đã nằm sẵn trong giỏ.

## Category: taxonomy chung

Mỗi retailer gọi category theo cách riêng ("Áo", "Shirts & Tops", "giay_dep"). Khi import, từ của shop được so khớp **chính xác** (bỏ dấu, không phân biệt hoa thường) với danh sách đồng nghĩa trong `packages/contracts/system-taxonomy.ts`, quy về 6 category hệ thống, mỗi category neo vào một node của **Google Product Taxonomy** (vd. Shoes = 187, Shirts & Tops = 212). Từ không có trong danh sách **không bị đoán**: sản phẩm thành "chưa phân loại" và hiện trong báo cáo chất lượng để super admin xử lý. Dữ liệu demo: Saigon Basics dùng từ tiếng Việt, Sneaker Hub dùng nhãn tiếng Anh riêng.

---

## 1. Overview

Trang này viết bằng tiếng Việt. Tài khoản của một shop thấy thanh 7 bước, đơn hàng và lần nhập gần nhất. Các mục dưới đây là của retailer chính.

Ba ô trạng thái ở trên cùng: **Nguồn sản phẩm**, **Lần nhập gần nhất**, **Kênh AI**.

**Bắt đầu**: 5 bước từ kết nối nguồn tới đơn hàng đầu tiên. Dấu ✓ là xong, mũi tên là bước đang tới, vòng tròn rỗng là chưa đến lượt, dấu hỏi nghĩa là hệ thống chưa đọc được trạng thái đó (không phải lỗi, thường do backend tạm thời không trả lời).

**Cần xử lý**: chỉ hiện vấn đề có thật — nguồn mất kết nối, job import chết, bản ghi bị cách ly, checkout thất bại, chưa bật kênh nào. Không có gì thì ghi "Không có việc gì cần xử lý".

**Đơn hàng qua ShowMeOut**: doanh số tổng hợp theo kênh và theo shop trong 7/30/90 ngày. Đây là đơn **ShowMeOut quan sát được**, không phải báo cáo tài chính của cửa hàng.

---

## 2. Kết nối danh mục

Trong bước 4 **Kết nối sản phẩm**, vào **Kết nối danh mục** (`/catalog`). Thanh tiến độ bên dưới tiêu đề cho biết bạn đang ở đâu trong lần kết nối này.

1. **Chọn nguồn**. Chọn **File Excel hoặc CSV** để tải từng lần, **Đường dẫn tự cập nhật** để đọc [file theo lịch](FEED_SETUP.md), **Cơ sở dữ liệu riêng** cho PostgreSQL qua adapter hoặc **Push API** để hệ thống của shop chủ động gửi dữ liệu.
2. **Kết nối**. Điền thông tin cho phương thức đã chọn. **Chọn cách khác** đưa bạn về danh sách nguồn. Nếu chưa chắc, mở **Chưa biết chọn cách nào?** và trả lời hai câu hỏi để xem gợi ý. Với KiotViet, có thể xuất CSV trong khi chờ kết nối trực tiếp.
3. **Kiểm tra**. Ghép cột nếu cần, xem trước sản phẩm và xử lý các dòng lỗi. Kiểm tra số sản phẩm bị gỡ trước khi xác nhận thay toàn bộ danh mục.
4. **Kết quả**. Khi dữ liệu đang chờ xử lý, bấm **Kiểm tra lại**. Khi nguồn hoạt động, xem **Nguồn đang dùng**, lịch sử nhập và bước tiếp theo của shop. Bạn có thể cập nhật hoặc đổi nguồn từ đây.

Mở lại `/catalog` để tiếp tục công việc đang chờ. Nếu cần trợ giúp, chọn **Nhờ ShowMeOut hỗ trợ** để gửi thông tin liên hệ và theo dõi yêu cầu. Mỗi shop có một yêu cầu đang mở, gửi lại sẽ cập nhật yêu cầu đó. Super admin xử lý tại **Retailers → Connection help requests**. Hệ thống không gửi email.

### Nguồn dữ liệu và trạng thái đồng bộ

Hệ thống không bao giờ giữ mật khẩu database của retailer. Cửa hàng dựng một **nguồn đọc-chỉ** (một view SQL + một adapter HTTP); portal chỉ thấy tên cột và dữ liệu đã kiểm tra.

Shop chưa có nguồn tự nhập địa chỉ adapter trong Portal (xem [Kết nối database qua adapter](#kết-nối-database-qua-adapter)). Super admin cũng có thể tạo nguồn nháp `retailer_rest` tại `PUT /admin/platform/shops/{shop}/catalog-source`. Nhập origin HTTPS của adapter và token riêng cho catalog qua kết nối bảo mật. Token được mã hóa khi lưu. Chỉ các shop demo do máy chủ cục bộ quản lý mới được dùng adapter trên máy đó.

Chủ shop xem trước và duyệt mapping. Có thể kiểm tra toàn bộ dữ liệu bằng `POST /admin/source/verify` với `mappingId` đã duyệt. Lần import đầu tiên kiểm tra lại toàn bộ trước khi kích hoạt. Sản phẩm mới chờ super admin duyệt ở **Catalog moderation** trước khi xuất hiện trong tìm kiếm.

Vào **Import history → Catalog sync** để xem lần đồng bộ thành công gần nhất, thời điểm quan sát dữ liệu, lỗi cuối, lịch chạy tiếp và số biến thể hết hạn. Các mốc giờ hiển thị theo UTC. Giá và tồn kho của adapter hết hạn sau 15 phút kể từ lúc quan sát. Mô tả hết hạn sau 24 giờ. Super admin xem trạng thái từng shop tại **Retailers → Catalog sync**, lọc theo trạng thái, shop có dữ liệu cũ nhất đứng đầu.

**Sync history** liệt kê 30 lần đọc nguồn gần nhất, kèm lỗi và file CSV các dòng bị loại. Lịch sử giữ 90 ngày. **Offers without a current price** liệt kê sản phẩm đang ẩn giá hoặc hết hạn.

| Trạng thái | Nghĩa |
| --- | --- |
| Paused | Nguồn đang tạm dừng |
| Never synced | Chưa đọc lần nào |
| Failing | Ba lần đọc gần nhất đều lỗi |
| Expired | Mọi sản phẩm đã hết hạn mô tả |
| Prices out of date | Hơn một nửa sản phẩm đang ẩn giá |
| Partly out of date | Một phần sản phẩm ẩn giá, hoặc lần đọc thành công gần nhất trễ hơn hai chu kỳ (bảy ngày với CSV và Push) |
| Healthy | Bình thường |

Khi nguồn chuyển sang Failing, Expired hoặc Prices out of date, mọi trang của shop hiện một thông báo cho tới khi trạng thái thay đổi, và worker ghi một dòng log `catalog_source_alert`. Hệ thống không gửi email.

### Các thao tác nhập qua adapter

**Chọn cột dữ liệu nguồn**: chọn cột nguồn cho từng trường chuẩn (mã sản phẩm, mã biến thể, tên, giá, tiền tệ, tồn kho, URL, ảnh, revision) và hai giá trị cho biết còn hàng / hết hàng. Tên chung của sản phẩm, danh mục, size và màu là tùy chọn. Bấm **Preview mapping**.

**Xem trước và xác nhận**: hiện tối đa 20 dòng mẫu đã kiểm tra, kèm số dòng hỏng. Nếu giá không phải số nguyên VND, hoặc URL không phải HTTPS, dòng đó bị đánh dấu không hợp lệ. Bấm **Approve mapping** → mapping được lưu **bất biến**, có mã riêng.

**Start import**: tạo job cho worker. Nút này chỉ xếp hàng; worker mới là bên thực sự import.

**Lịch sử nhập**: trạng thái job (`pending` → `running` → `succeeded`, hoặc `dead` khi hết lượt thử) và danh sách bản ghi bị cách ly kèm lý do.

### Kết nối database qua adapter

1. Cài adapter ở phía shop theo [ADAPTER_SETUP.md](ADAPTER_SETUP.md). Mật khẩu database chỉ nằm ở đó, không nhập vào Portal.
2. Tại **Kết nối danh mục → Cơ sở dữ liệu riêng**, nhập địa chỉ HTTPS của adapter và mã truy cập (`CATALOG_ADAPTER_TOKEN`). Bấm **Lưu và kiểm tra kết nối**. Mã được mã hóa khi lưu và không hiện lại.
3. Nếu kiểm tra lỗi, Portal nêu một nguyên nhân: sai mã, không kết nối được, quá thời gian, dữ liệu không đúng định dạng, hoặc thiếu cột. Mỗi shop kiểm tra tối đa 6 lần mỗi phút.
4. Khi đã đọc được dữ liệu, làm tiếp bốn bước chọn cột, xem trước, duyệt và nhập ở trên.

Đổi sang địa chỉ khác tạo một nguồn nháp mới và phải nhập lại mã. Nếu quay lại một địa chỉ đã từng dùng, hệ thống nhớ dữ liệu nào của nó đã được nhập và không nhận bản cũ hơn.

### Đổi nguồn sản phẩm

Tại **Nguồn đang dùng**, chọn **Đổi nguồn sản phẩm**. Nguồn đang dùng vẫn chạy cho tới khi shop xác nhận.

1. Nhập nguồn mới: adapter khác, đường dẫn file JSON, file CSV ở chế độ **Thay toàn bộ catalog**, hoặc Push API.
2. Duyệt cột của nguồn mới. Với adapter, bấm **Compare with the current catalog**. Với Push API, bấm **Approve standard mapping and import** rồi **Compare with the current catalog**. Với file và feed, bản xem trước chính là phần so sánh.
3. Xem số mã khớp, mã mới và danh sách mã bị gỡ. Hệ thống so đúng mã phân loại, không so tên. Mã bị gỡ không dùng lại được.
4. Đánh dấu đồng ý với đúng số mã bị gỡ rồi bấm **Xác nhận đổi nguồn**.

Nếu catalog thay đổi sau khi so sánh, Portal yêu cầu **So sánh lại**. Nguồn mới có dòng lỗi thì chưa đổi được. Nguồn mới không có dòng nào, dùng lại mã phân loại đã bị gỡ, hoặc chuyển một mã sang sản phẩm khác cũng bị từ chối ngay khi so sánh. Feed CSV và file cập nhật một phần không thay được nguồn khác. **Không đổi nguồn nữa** bỏ nguồn mới đang chuẩn bị.

Adapter đang dùng được đọc lại mỗi 5 phút, và mỗi lần như vậy phải so sánh lại. Khi đổi từ adapter sang CSV hoặc Push API, dữ liệu mới phải có thời điểm mới hơn lần đọc cuối của adapter, nên hãy nhờ super admin tạm dừng adapter trước. Khi shop đang có nguồn chạy, Portal chưa cho chủ shop duyệt cột của nguồn mới do ShowMeOut chuẩn bị. Vì vậy shop nên tự đổi nguồn theo các bước trên.

### Giá đã hết hạn

Khi giá không còn mới, người mua thấy **Xem giá tại cửa hàng** kèm liên kết tới trang sản phẩm của shop, thay cho giá cũ. Sản phẩm đó chưa thêm vào giỏ được và không khớp với tìm kiếm theo khoảng giá.

### Tải file CSV

1. Lưu file từ Excel ở dạng **CSV UTF-8**, hoặc bắt đầu từ file mẫu. Tối đa 10 MB, 10.000 dòng, 100 cột.
2. Chọn cách áp dụng. Mặc định chỉ cập nhật sản phẩm có trong file. **Thay toàn bộ catalog** sẽ gỡ sản phẩm không có trong file, và mã đã gỡ không dùng lại được.
3. Nhập thời điểm xuất file theo giờ Việt Nam. Giá và tồn kho hiện trong 7 ngày kể từ thời điểm này. Nếu chọn **Tôi không biết thời điểm xuất file**, giá và tồn kho đang có giữ nguyên, còn sản phẩm mới chưa hiện giá.
4. Nếu tên cột khác file mẫu, chọn cột cho từng thông tin. Lựa chọn được nhớ cho lần sau.
5. Xem trước số sản phẩm mới, thay đổi, giữ nguyên, bị gỡ và dòng lỗi. Có thể tải danh sách lỗi và danh sách bị gỡ. Dòng lỗi không được nhập, sản phẩm đã có giữ thông tin cũ.
6. Bấm **Xác nhận nhập**. Trước bước này không có gì thay đổi. Nếu catalog đổi sau lần xem trước, hệ thống yêu cầu xem lại.

Shop đang dùng nguồn khác phải chọn **Thay toàn bộ catalog**, không có dòng lỗi, và xác nhận đúng số mã bị gỡ. Xem [Đổi nguồn sản phẩm](#đổi-nguồn-sản-phẩm).

### Push API (cho lập trình viên)

Tại **Kết nối danh mục**, chọn **Push API**. Hệ thống của shop tự gửi sản phẩm lên theo [tài liệu Push API](INGESTION_API.md).

1. Đặt tên và bấm **Create key**. Khóa chỉ hiện **một lần**. Mất khóa thì **Revoke** rồi tạo khóa mới.
2. Hệ thống gửi catalog đầy đủ lần đầu. Phần này hiện tối đa 10 dòng đầu, dòng hỏng được đánh dấu. Bấm **Approve standard mapping and import** để import, hoặc **Discard this upload** để bỏ và gửi lại bản đúng.
3. Nếu shop đang dùng nguồn khác, bấm **Compare with the current catalog**, xem mã bị gỡ rồi xác nhận. Catalog hiện tại vẫn chạy cho tới lúc đó. Xem [Đổi nguồn sản phẩm](#đổi-nguồn-sản-phẩm).
4. Nếu một bản gửi lỗi ba lần, phần này báo **is blocked** kèm mã lỗi và số bản đang chờ phía sau. **Retry** chạy lại đúng bản đó. **Skip this revision** cần lý do và xác nhận. Sau khi bỏ qua, hệ thống phải gửi lại catalog đầy đủ trước khi gửi cập nhật một phần.

> Quan trọng: import **không ghi đè** catalog đang chạy nếu thất bại. Catalog cũ vẫn phục vụ khách cho tới khi có bản mới được kích hoạt trọn vẹn.

---

## 3. AI channels

Tab này chỉ có trong không gian retailer dùng chung. Portal của super admin không có mục cấu hình kênh. Đường dẫn cũ `/platform/channels` chuyển về `/platform`. Chủ shop quản lý việc hiển thị của riêng shop ở bước 7.

Hai kênh, tắt/bật độc lập:

- **Claude / MCP** — sản phẩm hiện trong Claude qua connector.
- **Web agent / UCP** — sản phẩm hiện trên trang mua sắm của ShowMeOut.

Mỗi kênh có **danh sách kiểm tra** (catalog đã kích hoạt chưa, nguồn còn sống không, checkout đã cấu hình chưa). Trạng thái: *Ready* (đủ điều kiện, đang tắt), *Active* (đang bật và chạy), *Paused* (bật nhưng thao tác ghi bị khoá), *Not ready* (còn điều kiện chưa đạt).

Tắt một kênh thì khách không tìm thấy sản phẩm và không bắt đầu được thao tác mới, nhưng vẫn xem được giỏ đã có, vẫn huỷ và khôi phục được yêu cầu đang dở.

Mỗi lần lưu tăng **revision** và ghi lịch sử (ai đổi — dưới dạng mã băm, đổi lúc nào).

---

## 4. Checkout

Quy định khách phải cung cấp gì khi đặt hàng: cho phép mua với tư cách khách vãng lai hay bắt buộc đăng nhập tài khoản cửa hàng; từng trường (tên, điện thoại, địa chỉ, email, ghi chú) để *không thu thập / tuỳ chọn / bắt buộc*.

Lưu ý: đổi quy định làm **mất hiệu lực các phiên checkout đang mở** — khách phải nhập lại. Đơn đã đặt không bị ảnh hưởng.

---

## 5. Store policies

Bốn mục: vận chuyển, đổi trả, liên hệ, và tối đa 10 câu hỏi thường gặp. Đây là **văn bản thuần**, không phải HTML — chính vì vậy nó an toàn khi hiển thị trong Claude và trên web agent.

Văn bản này hiện ở **trang checkout của shop**, trước khi khách xác nhận đơn. Trong chat, agent (web agent và Claude) chỉ trả lời bằng **điều khoản của ShowMeOut** qua tool `get_showmeout_policy`, không đọc văn bản của shop nữa.

Đây là văn bản **chung của sàn**: nó được dùng khi một shop chưa viết điều khoản riêng. Mỗi shop trong chợ có bộ điều khoản của mình (bảng `seller_store_policies`), hiện trên trang thanh toán của shop đó. Còn nút khách thấy trong giỏ hàng là **điều khoản của ShowMeOut**, nằm trong mã nguồn (`packages/contracts/platform-policy.ts`), không sửa từ portal.

---

## 6. Orders và Connection health

**Orders**: lọc theo cửa sổ 7/30/90 ngày, theo kênh (Claude / web agent / không rõ), theo trạng thái (đã đặt / đã huỷ), theo shop. Có cả mục **yêu cầu chưa chắc kết quả** (gửi đi nhưng chưa nhận được phản hồi) và thống kê **checkout thất bại** theo mã lỗi.

**Đơn cần xử lý** (đầu trang Orders) là đơn COD khách gửi qua ShowMeOut. Shop thấy món hàng, người nhận, địa chỉ và ghi chú.

| Khách đang ở bước | Shop làm gì |
| --- | --- |
| Đã gửi yêu cầu | Nhập phí giao rồi **Nhận đơn và gửi giá cuối**, hoặc từ chối kèm lý do. Quá 48 giờ đơn tự hủy |
| Chờ khách đồng ý | Chờ. Khách có 48 giờ, quá hạn đơn tự hủy |
| Đã đồng ý | Gửi hàng rồi báo đã gửi. Vẫn từ chối được nếu không giao được |
| Đang giao | Khách bấm **Đã nhận hàng**. Hệ thống nhắc khách sau 3 ngày và tự hoàn tất sau 7 ngày. Hàng quay về thì shop báo giao không thành công |

Khiếu nại của khách hiện ngay dưới đơn, shop trả lời tại chỗ. Đơn có khiếu nại chưa trả lời thì không tự hoàn tất. Shop chỉ thêm được phí giao, không sửa được giá món hàng. Quy tắc đầy đủ: [ADR 0014](adr/0014-pay-on-delivery-through-an-order-link.md).

**Connection health** (super admin, trước đây là Operations): nhìn sâu hơn vào hàng đợi — phiên khách, thao tác đang chạy, giới hạn tải. Dùng khi cần giải thích "tại sao chậm" hoặc "tại sao bị từ chối".

---

## 7. Portal access

Trang duy nhất mà người **chưa được duyệt** cũng mở được.

- **Become a seller**: trang đăng xuất có link "Become a seller". Shop mới đăng nhập rồi điền form **Đăng ký shop trên ShowMeOut**: tên shop, khách đặt hàng ở đâu (qua ShowMeOut hoặc trên web của shop), website (HTTPS, chỉ bắt buộc khi bán trên web của shop), ngành hàng, người liên hệ, email, điện thoại và đồng ý [điều khoản cho shop](PORTAL_ONBOARDING.md). **Mã shop** (3 đến 40 ký tự a-z, 0-9, dấu gạch) để trống thì hệ thống tạo từ tên shop. Số sản phẩm và mã số thuế không bắt buộc. Điều khoản đọc được ở `/terms` mà không cần đăng nhập.
- Super admin duyệt shop mới ở tab **Retailers**, mục **New shops**: Approve hoặc Reject kèm lý do. Approve làm shop thành *active* và chủ shop thành operator của riêng shop đó (phần chỉ thấy dữ liệu shop mình làm ở bước sau). Ở Portal access, hàng của chủ shop đang chờ chỉ có link "Decide under Retailers".
- **Thanh 7 bước** hiện ngay trên trang: 1 Tài khoản → 2 Thông tin shop → 3 Chờ duyệt → 4 Kết nối sản phẩm → 5 Chính sách → 6 Kiểm tra & xem thử → 7 Bật kênh AI. Sau khi được duyệt, thanh này có ở Overview, Catalog connection, Store policies và Kiểm tra & xem thử.
- Form thiếu hoặc sai thì hiện lại ngay, giữ nguyên những gì đã gõ và ghi lỗi cạnh từng ô. Gửi xong, trang hiện *Đang chờ ShowMeOut duyệt*, thông tin đã gửi và file CSV mẫu để chuẩn bị.
- **Nhân viên của shop đã có**: mở mục "Xin tham gia bằng mã shop" ở cuối trang. Chủ shop duyệt.
- **Super admin** thấy bảng tất cả mọi người: subject Auth0, thông tin shop, email, vai trò, trạng thái, thời điểm gửi, kèm nút **Approve** / **Reject** (bắt buộc ghi lý do) cho hồ sơ đang chờ và **Revoke** cho người đã được duyệt.
- Shop bị **Reject** thấy lý do, sửa form rồi **Gửi lại**: hồ sơ quay lại hàng chờ. Người bị **Revoke** thì gửi lại không có tác dụng.
- Được duyệt → trang hiện **Kết nối sản phẩm**, dẫn thẳng vào Catalog connection.
- **Bật kênh AI** (bước 7, ở cuối trang Kiểm tra & xem thử): khi không còn việc bắt buộc, shop xác nhận số sản phẩm rồi bấm **Hiển thị shop với AI**. Trước đó khách không tìm thấy sản phẩm nào của shop. **Tạm dừng** có tác dụng ngay. Việc bắt buộc mới phát sinh không tự tắt shop đang hiển thị, nhưng shop đã tạm dừng thì phải làm xong mới bật lại được. Shop đang hoạt động trước khi có nút này vẫn hiển thị như cũ. Super admin thấy trạng thái ở bảng Mức sẵn sàng của shop.
- Khi điều khoản có bản mới, chủ shop đồng ý lại ở trang Kiểm tra & xem thử. Nhân viên không đồng ý thay được.
- Không ai tự duyệt chính mình (hàng của bạn không có nút).
- **Revoke** có hiệu lực ngay ở request kế tiếp, không cần khởi động lại.
- Mọi quyết định được ghi vào **Decision history**, người quyết định lưu dưới dạng mã băm 8 ký tự.
- Phiên đăng nhập hết hạn (hoặc middleware không còn nhận token): portal tự chuyển sang **Sign in** rồi quay lại đúng trang, hoặc đúng bước của Catalog connection nếu đang gửi form. Bản nháp Preview/Approve được giữ theo tài khoản; riêng các ô vừa gõ trong lần Preview bị hết phiên thì phải nhập lại.

Super admin được chỉ định bằng biến `AUTH_SUPER_ADMIN_SUBJECTS` trong `.env`; các subject trong `AUTH_OPERATOR_SUBJECTS` được tạo sẵn ở trạng thái đã duyệt (vai trò operator thường).

---

## 8. Những điều portal cố tình **không** làm

- **Không có form nhập mật khẩu database.** Retailer tự dựng nguồn đọc-chỉ.
- **Không sửa được mapping đã duyệt.** Muốn đổi thì duyệt mapping mới.
- **Không xoá được đơn hàng hay lịch sử.**
- **Không hiển thị bí mật nào** (token, secret) trên bất kỳ trang nào — có test kiểm tra điều này.
- **Không có trang thanh toán.** Khách trả tiền cho shop khi nhận hàng, ShowMeOut không thu và không giữ tiền.
