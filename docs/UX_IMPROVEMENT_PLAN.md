# ShowMeOut · Đánh giá lại UX và kế hoạch cải thiện

Ngày 14/12/2026 · Nhánh `catalog-target` · Mốc đối chiếu `11c236c` · [Bản audit gốc](UX_AUDIT.md)

**Ưu tiên đầu tiên là giúp người dùng tiếp tục công việc sau lỗi.** Một FAQ thiếu câu trả lời khiến shop mất cả bản chính sách trên màn hình. Khi quản trị viên khóa shop gặp lỗi mạng, trang lại chỉ đường sang khu vực của nhà bán hàng. Hai tình huống này đã tái hiện được với API giả lập.

Đề xuất tiếp theo là làm rõ điều kiện hiển thị giá trước khi shop chọn CSV và hoàn thiện luồng mua bằng tiếng Việt trước buổi demo cho người Việt. Việc cho đăng ký không có website và tự chuyển từ lưu giỏ sang tạo phiên đặt hàng cần quyết định riêng.

## Căn cứ và giới hạn

43 đề xuất trong audit là giả thuyết từ một agent đóng vai người dùng. Những câu trích dẫn mô tả tình huống giả định. Chưa có số liệu về tần suất, tỷ lệ bỏ cuộc hay phản hồi của người dùng thật. Thứ tự dưới đây dựa trên hậu quả khi thao tác thất bại, khả năng tự khắc phục và phạm vi thay đổi. Giả định buổi demo hướng đến người dùng Việt Nam.

| Phép kiểm tra tại mốc đối chiếu | Kết quả quan sát được |
|---|---|
| Gửi chính sách có FAQ điền một nửa, rồi thử một bản hợp lệ nhưng xung đột phiên bản | Cả 400 và 409 đều thiếu biểu mẫu và đoạn văn thử trong HTML trả về. Thử thêm `/policies?saved=1` bị 400 do bộ kiểm tra tham số hiện tại. |
| Cho API khóa shop trả 502 rồi mở lại `/platform` bằng cùng cookie | Trang lỗi có đường sang `/catalog`, thiếu menu nền tảng và nút đăng xuất. Lần mở lại trả 200 đúng vai trò. S1 mô tả đúng màn hình, nhưng chưa đủ căn cứ kết luận phiên đã mất. |
| Cho riêng `/admin/source` lỗi khi mở `/policies` | Trang trả 502 trước khi hỏi API chính sách. Khi nguồn phản hồi bình thường, trang trả 200. R2 ảnh hưởng cả trang ngoài luồng nhập hàng. |
| Gửi lý do khóa shop dài 200 rồi 201 ký tự | 200 tới được API. 201 bị Portal chặn với 400 trước khi gọi API. **Phát hiện thêm** vì giao diện và quy tắc nghiệp vụ đều cho phép 300. Cùng bộ kiểm tra đầu vào áp dụng cho quyết định sản phẩm. |
| Thử `WebsiteSchema` với `https://www.facebook.com/shopx` và `https://shopee.vn/shopx` | Kết quả lần lượt là `facebook.com` và `shopee.vn`. Cả hai đều mất phần định danh gian hàng. |
| Dựng HTML trang chọn nguồn khi shop chưa hoàn tất và dựng hội thoại có hai lượt tìm | Có hai thanh 7 và 4 bước, thẻ CSV chưa ghi 15 phút. Chỉ lượt tìm sau có thẻ sản phẩm. Cả hai phần lịch sử tìm kiếm đều đóng sẵn. |

Đã chạy 48 kiểm thử hiện có, tất cả đều đạt, thuộc [Portal và đăng nhập](../tests/portal-sign-in-return.test.ts), [giao diện Portal](../tests/retailer-portal-view.test.ts), [điều kiện hiển thị](../tests/readiness.test.ts) và [giao diện mua hàng](../tests/shopping-view.test.ts). Các phép thử thêm ở trên dùng Fastify `inject`, hàm kiểm tra dữ liệu và hàm dựng HTML. Chưa chạy thử trên trình duyệt với người dùng, Auth0 hay Gemini thật. Các kiểm thử hiện tại xác nhận hành vi nền, chưa chứng minh các cải tiến đề xuất có hiệu quả.

## Thứ tự triển khai

Mỗi hàng là một phần có thể nghiệm thu riêng. P0 xử lý lỗi đã tái hiện làm mất công hoặc cản trở thao tác. P1 phục vụ luồng đăng ký, nhập sản phẩm và demo mua hàng. P2 cải thiện vận hành sau khi luồng chính ổn định. Các mã S, R, B đối chiếu với mục 4 của audit.

| Thứ tự | Phạm vi và người phụ trách dự kiến | Điều kiện hoàn thành |
|---|---|---|
| P0.1 | Portal · S1, R1, phần lỗi của R11 và giới hạn lý do | Khi phiên hợp lệ, người dùng sửa được lỗi ngay tại chỗ, biết thao tác nào đã được ghi nhận và quay về đúng khu vực. |
| P0.2 | Portal · R2 | Với từng API phụ bị lỗi riêng lẻ, trang vẫn thực hiện được tác vụ chính nếu có đủ dữ liệu và quyền. |
| P1.1 | Portal shop · R4–R9, R11–R13, S10 | Chủ shop chọn nguồn, biết khi nào giá bị ẩn, tìm được dòng cần sửa và biết cách kiểm tra kết quả. |
| P1.2 | Web agent và shop mô phỏng · B1, B4–B11, R16 | Hoàn tất một đơn mô phỏng bằng tiếng Việt, kể cả khi chat tắt nhưng vẫn duyệt được hàng. Quay lại biết đúng trạng thái đơn. |
| P1.3 | Portal quản trị · S2–S4, S6–S8, S11 | Tìm được việc chờ xử lý, hiểu phạm vi quyết định và phân biệt shop đang lỗi với nguồn khác đang hoạt động. |
| P2 | Từng ứng dụng · các mục còn lại trong bảng dưới | Chỉ mở rộng dữ liệu, quyền hoặc hành vi giao dịch sau khi kiểm chứng nhu cầu và chốt điều kiện tương ứng. |

Có thể làm P1.2 song song với P1.1. Nếu lịch demo gần, đưa P1.2 lên ngay sau P0. Hai việc cần giữ riêng trong P0 là bảo toàn nội dung khi **ghi** thất bại và giảm phụ thuộc khi **đọc** trang. Sửa mỗi trang lỗi chung sẽ để sót cả hai.

## P0 · Cách sửa và kiểm thử hồi quy

### P0.1 · Trả người dùng về đúng tác vụ

Điểm sửa chính gồm [xử lý yêu cầu Portal](../apps/retailer-portal/server.ts), [khung trang](../apps/retailer-portal/view.ts), [biểu mẫu chính sách](../apps/retailer-portal/policies-view.ts) và [quy tắc chính sách](../packages/contracts/store-policies.ts).

- **S1 · Đúng một phần.** Dùng phiên còn hiệu lực và vai trò đã xác minh trong yêu cầu. Dùng `returnFor` cho đích quay lại theo thao tác, chẳng hạn `/platform#retailers`. Nếu chưa xác minh được vai trò, hiển thị trang trung lập có thể thử lại. Giữ luồng đăng nhập lại khi phiên thực sự hết hạn. Khi không rõ kết quả khóa shop, hướng dẫn kiểm tra trạng thái trước khi gửi lại.
- **R1 · Xác nhận.** Sau kiểm tra phiên, quyền và CSRF, trả lại các trường văn bản được phép, đúng vị trí FAQ và phiên bản gốc, có mã hóa HTML. Lỗi 400 chỉ rõ trường cần sửa. Lỗi 409 giữ bản đang soạn để đối chiếu với bản mới nhất, không tự ghi đè. Nếu mất phản hồi sau khi gửi, cho phép kiểm tra bản đã lưu. Chỉ báo “Đã lưu bản …” từ kết quả đã xác nhận. Không đưa bản nháp vào URL, log hoặc dựa vào `?saved=1` làm bằng chứng.
- **R11 và gửi trùng · Xác nhận.** Phân biệt “Đang xử lý yêu cầu trước”, “Chưa xác nhận được kết quả” và “Cần sửa dữ liệu”. Giữ chặn gửi trùng. Đặt mã hỗ trợ đã lọc vào phần chi tiết. Với lý do xử lý shop và sản phẩm, thống nhất giới hạn 300 ở giao diện, kiểm tra đầu vào theo thao tác và API. Giữ giới hạn của các trường khác.

**Nghiệm thu** bằng cách bổ sung ca vào [store-policies](../tests/store-policies.test.ts), [portal-sign-in-return](../tests/portal-sign-in-return.test.ts) và [platform-admin](../tests/platform-admin.test.ts). Thử FAQ thiếu nửa dòng, văn bản nhiều dòng chứa ký tự HTML, xung đột hai cửa sổ, 502, gửi hai lần, lý do dài 200/201/300/301 ký tự. Xác nhận không ghi hai lần, không mất nội dung hợp lệ, không phản chiếu dữ liệu khi sai CSRF, hết phiên hoặc bị thu hồi quyền.

### P0.2 · Trang chỉ phụ thuộc vào dữ liệu thực sự cần

**R2 · Xác nhận, cần sửa theo từng trang.** Trong [nhóm GET của Portal](../apps/retailer-portal/server.ts#L201), bỏ các lần đọc thừa trước khi thêm xử lý lỗi. Ví dụ, `/policies` cần chính sách, `/orders` cần danh sách đơn. Cả hai đều không cần tải danh sách ghép cột. Ở `/catalog`, kiểm tra theo phương thức đang chọn vì nhánh shop đã bỏ qua một số lần đọc.

- Khi dữ liệu phụ bị lỗi hoặc quá thời gian, chỉ phần tương ứng báo “Chưa tải được” và có đường thử lại. [Lịch sử nhập](../apps/retailer-portal/imports-view.ts) đang biến dữ liệu vắng thành mảng rỗng. Phải phân biệt chưa tải được, chưa từng nhập và đã nhập nhưng có lỗi.
- Nếu thiếu dữ liệu để xác nhận quyền, phiên bản hay trạng thái nguồn, vô hiệu hóa thao tác phụ thuộc. Không nuốt lỗi 401/403 bằng cách bọc mọi lời gọi trong `optional`. Giữ nguyên quy tắc [onboarding](PORTAL_ONBOARDING.md) về bước chưa kiểm tra được.

**Nghiệm thu** bằng cách lần lượt giả lập lỗi nguồn, lịch sử nhập, ghép cột và quyền truy cập. Kiểm tra cả danh sách API đã gọi và HTML. Trang chính sách vẫn lưu được khi nguồn lỗi. Khi chính sách chưa đọc được, không cho lưu một bản trống lên bản hiện hành. Kiểm tra riêng tài khoản shop, nhà bán hàng cũ, tài khoản chờ duyệt và superadmin.

## Đánh giá từng đề xuất còn lại

### Chủ shop và nhân viên

Căn cứ chính gồm [đăng ký](../packages/contracts/shop-profile.ts), [kiểm tra điều kiện](../packages/contracts/readiness.ts), [lựa chọn nguồn](../apps/retailer-portal/connect-view.ts), [trình kết nối](../apps/retailer-portal/catalog-wizard.ts), [tải CSV](../apps/retailer-portal/file-view.ts) và [quy tắc dữ liệu sản phẩm](../packages/contracts/catalog.ts).

| Mã | Đánh giá | Cải thiện và điều kiện chấp nhận |
|---|---|---|
| R3 | Cần quyết định sản phẩm | [Đặc tả](PORTAL_ONBOARDING.md) yêu cầu website để đối chiếu đường dẫn. Form bắt buộc, API có hỗ trợ hồ sơ thiếu website. Trước mắt nói rõ chỉ lưu tên miền. Nếu mở cho shop chỉ bán trên sàn, ưu tiên thử tùy chọn “Chưa có website riêng”, giữ cảnh báo `website_unknown` và kiểm tra HTTPS. Không coi chung tên miền sàn là bằng chứng hai đường dẫn thuộc cùng shop. Thử với hai gian hàng cùng sàn trước khi đổi quy tắc. |
| R4, R13 | Đúng một phần | Đã có nút tải lại. Ghi ngay cạnh trạng thái “Đã gửi. Bấm Kiểm tra lại để xem kết quả”. Phân biệt chờ người duyệt, hệ thống đang nhập và đã dừng vì lỗi. Người dùng rời trang rồi quay lại thấy đúng bước. Chỉ công bố thời gian dự kiến khi đã đo. Hoãn email và tự tải lại. |
| R5, S10 | Xác nhận | Dùng “Đăng ký bán hàng”, “Kết nối sản phẩm” và “Danh mục” cho nhóm hàng. Đối chiếu menu, nút, tiêu đề, trạng thái lỗi và hướng dẫn trong [bộ chữ tiếng Việt](../apps/retailer-portal/i18n/vi.ts). Giữ nguyên tên cột CSV và khóa API. |
| R6 | Đúng khi chưa xong thiết lập | Trong trang kết nối, thu gọn tiến độ tổng thành “Bước 4/7 · Kết nối sản phẩm” kèm đường xem toàn bộ. Giữ tiến độ theo phương thức vì hỗ trợ có 3 bước, còn Push cần tạo khóa. Chỉ đánh dấu bước cần làm dựa trên dữ liệu thật. Cập nhật [kiểm thử thanh bước](../tests/shop-onboarding.test.ts). |
| R7 | Xác nhận | Đặt nhu cầu lên trước tên công nghệ. Ghi “Tải CSV xuất từ Excel” vì đầu vào chỉ nhận CSV. Đưa tùy chọn cho đội kỹ thuật vào nhóm dễ tìm, vẫn mở thẳng được từ gợi ý. Thay đường dẫn nội bộ bằng hướng dẫn có thể đọc từ Portal. |
| R8 | Nâng ưu tiên | Trên thẻ CSV ghi “Giá và tồn kho hiển thị trong 15 phút kể từ lúc xuất file”. Giải thích riêng khi không biết giờ xuất. Sau nhập, dẫn đến mục giá bị ẩn nếu có số liệu. Thử file mới, file quá 15 phút và file không rõ giờ. Không hứa nguồn tự cập nhật luôn có giá mới. |
| R9 | Đúng vấn đề, bỏ đề xuất mặc định giờ hiện tại | Yêu cầu chọn thời điểm thật hoặc “Không biết” trước khi chọn file. Với Portal không chạy script, có thể tách bước chọn cách khai giờ, rồi chỉ hiện trường bắt buộc phù hợp trên form tải. Vẫn kiểm tra phía máy chủ. Thử cả thiếu và khai mâu thuẫn. Không hứa giữ file sau chuyển trang. |
| R10 | Cần sửa ví dụ | Dùng “Cột phiên bản dạng số, ví dụ revision = 12”. `sourceRevision` bắt buộc, chuỗi ngày giờ `updated_at` không dùng trực tiếp được. Hiển thị ví dụ giá trị tồn kho và yêu cầu hai nhãn khác nhau. Chỉ hiện mẫu từ nguồn nếu API cung cấp dữ liệu an toàn. |
| R11, R12 | Xác nhận một phần | Đã dịch một số trạng thái và giải thích một số mã. Đưa kết quả, số dòng lỗi, vị trí sửa và hành động tiếp theo lên trước. Có file lỗi thì cho tải, nếu chỉ có mã dòng thì ghi rõ mã để tra. Thu gọn UUID, lần thử, mã Push và bảng thuật ngữ. Khi xác nhận chưa có lần nhập, chỉ cần một lời mời kết nối. |
| R14 | Đúng về thông tin, cần giữ ranh giới truy cập | Ẩn bộ lọc và cột shop khi phạm vi đã cố định. [Trang đơn hiện tại](../apps/retailer-portal/orders-view.ts) là báo cáo tóm tắt. Link đơn bên bán gắn với phiên người mua. Chỉ bổ sung dòng hàng hay đường dẫn quản trị khi có API được phân quyền theo shop và nhu cầu xử lý đơn đã xác nhận. |
| R15 | Tách hiển thị và tính toán | Thống nhất giờ Việt Nam cho thời điểm thao tác, ghi rõ múi giờ. Giữ nhãn ngày UTC cho [báo cáo đang tổng hợp theo UTC](../apps/api/retailer-settings.ts). Thử đơn 00:30 giờ Việt Nam và kiểm tra tổng ngày UTC vẫn đúng. Đổi ngày đối soát là quyết định riêng. |
| R16, B11 | Xác nhận | Với tiếng Việt, dùng cùng quy ước `Intl.NumberFormat` cho VND, ví dụ 249.000 ₫. Kiểm tra 0, thiếu giá, tổng giỏ và đơn. Giữ đúng tiền tệ gốc. |
| R17 | Đúng một phần | [Trang nhân viên](../apps/retailer-portal/access-view.ts) đã có email. Ưu tiên tên và email, cho xem mã trong phần chi tiết dùng được với bàn phím và cảm ứng. Vẫn phân biệt được hai người trùng tên hoặc thiếu email. |
| R18 | Giữ hiện trạng | [JSON xem thử](../apps/retailer-portal/readiness-view.ts#L51) đã nằm trong phần đóng sẵn. Có thể đổi nhãn thành “Chi tiết kỹ thuật” nếu người thử vẫn nhầm. |
| R19 | Đúng với lần đầu | Form đã lấy dữ liệu yêu cầu hỗ trợ đang mở. Lần đầu, chỉ điền thông tin liên hệ người dùng có quyền xem và sửa. [Các khoảng quy mô hỗ trợ](../apps/api/onboarding.ts) chia nhỏ nhóm dưới 1.000. Để người dùng chọn nếu không thể suy ra duy nhất. |
| R20 | Xác nhận | [Biểu mẫu](../apps/retailer-portal/policies-view.ts) dựng đủ 10 FAQ. Sau R1, hiện các dòng đã nhập và một dòng trống nếu còn chỗ. Thu gọn phần còn lại, mở đúng dòng có lỗi, giữ giới hạn 10. |

**Bổ sung cho Tổng quan.** Với shop đã đăng ký, tận dụng dữ liệu điều kiện hiện có để chỉ ra một việc tiếp theo, ví dụ “Sửa 3 dòng thiếu ảnh” nếu có đúng dữ liệu đó. Ẩn bảng phân tách theo shop khi chỉ có một shop trong phạm vi. Giữ tổng đơn và kết quả nhập gần nhất.

### Người mua

Căn cứ chính gồm [màn mua hàng và xử lý giỏ](../apps/demo-client/shopping-view.ts), [chat và duyệt danh mục](../apps/demo-client/chat.ts), [hướng dẫn cho model](../apps/demo-client/shopping-prompt.ts), [phiên khách](../packages/contracts/guest-session.ts) và [trang xác nhận mô phỏng](../apps/mock-retailer/hosted.ts).

| Mã | Đánh giá | Cải thiện và điều kiện chấp nhận |
|---|---|---|
| B1 | Ưu tiên cao cho demo Việt Nam | Giao diện cố định chủ yếu bằng tiếng Anh. Model đã được yêu cầu trả lời theo ngôn ngữ người hỏi. Việt hóa từ gợi ý, nhãn hỗ trợ trình đọc màn hình, lỗi, giỏ, trạng thái chờ đến trang xác nhận và kết quả đơn. Giữ bản tiếng Anh. Thử gợi ý với dữ liệu demo thật sự có kết quả. Luôn ghi rõ đơn mô phỏng, chưa thu tiền. |
| B2 | Đúng có điều kiện, hạ ưu tiên tự động hóa | Số lượng tự lưu sau khoảng 700 ms. Bấm sớm hoặc đổi mã giảm giá có thể khiến người mua phải bấm lại. Trước mắt hiển thị “Đang lưu giỏ…” và giải thích khi cần xem lại tổng. Chỉ nối hai thao tác nếu lần lưu đã xác nhận, đúng shop, đúng phiên bản giỏ, giá và ưu đãi không đổi ngoài dự kiến. Dừng khi bị từ chối hoặc chưa rõ kết quả. Enter chỉ lưu, không tự đặt đơn. |
| B3 | Xác nhận | Thêm “Xem lại kết quả” ở lượt cũ, cho so sánh trong cùng phiên. Phân biệt kết quả cũ với dữ liệu hiện hành, kiểm tra lại trước khi mua. Thử cùng sản phẩm ở hai lượt, lượt sau rỗng và giá đã đổi. Không trùng ID hay mở sai hộp chi tiết. |
| B4 | Đúng về vị trí cảnh báo | Ghi thời hạn trong giỏ có hàng theo `guestIdleMinutes()`, mặc định 30 phút. Sau khi hết phiên, hướng dẫn bắt đầu lại. Không phục dựng giỏ hoặc lịch sử của phiên trước cho khách mới trên cùng thiết bị. |
| B5 | Xác nhận | Tách còn hàng, hết hàng, chưa rõ và giá cần kiểm tra lại. Chỉ ghi số phút khi có mốc thời gian đáng tin. Không ngụ ý đã giữ hàng. Chỉ hiển thị mô tả, chất liệu và ảnh bổ sung nếu dữ liệu đã được xác minh. |
| B6, B7 | Xác nhận | Lỗi đọc giỏ cho “Tải lại giỏ”. Thao tác ghi chưa rõ kết quả cho “Kiểm tra thao tác trước”. Giữ cơ chế khôi phục với khóa gốc, chặn thao tác mới cho tới khi biết kết quả. Thử ngắt mạng sau khi gửi và xác nhận không thêm hàng hai lần. |
| B8 | Đúng một phần | Tab gốc đã có hướng dẫn, tự kiểm tra và nút kiểm tra. Bổ sung ở trang kết quả “Đã đặt đơn mô phỏng. Bạn có thể đóng tab này và quay lại ShowMeOut”. Giữ tab gốc và kiểm tra trạng thái theo từng shop. Chưa cần nhận URL chuyển hướng tùy ý. |
| B9, B10 | Xác nhận, tách ba trạng thái | Khi chat tắt nhưng phiên còn hợp lệ, mở chọn danh mục sẵn có thay cho trang kỹ thuật. Khi không có kết quả, gợi ý bỏ bộ lọc hoặc chọn danh mục khác. Khi nguồn lỗi, cho thử lại. Nếu thiếu CSRF, hướng dẫn khởi tạo phiên. Giữ lối kiểm tra yêu cầu đang chờ. |
| B12 | Giữ hiện trạng | “How I searched” đã đóng sẵn và [có kiểm thử](../tests/shopping-view.test.ts). Dịch nhãn cùng B1. Chỉ đổi bố cục nếu thử trên màn hình nhỏ cho thấy phần tóm tắt gây vướng. |

### Superadmin

Căn cứ chính gồm [màn quản trị](../apps/retailer-portal/platform-view.ts), [duyệt theo shop](../apps/retailer-portal/readiness-view.ts#L60), [API kiểm duyệt và nhật ký](../apps/api/platform-admin.ts) và [phân quyền](../apps/api/admin-gate.ts). S1 ở P0.1, S10 đi cùng R5.

| Mã | Đánh giá | Cải thiện và điều kiện chấp nhận |
|---|---|---|
| S2 | Audit bỏ sót duyệt theo lô | Ưu tiên đường dẫn đến danh sách đủ điều kiện theo shop. Đã có xác nhận đã xem và kiểm tra danh sách chưa thay đổi. Duyệt lẻ và khôi phục dùng chung trạng thái `visible`, API đòi lý do. Giữ lịch sử quyết định. Thử danh sách thay đổi giữa xem và duyệt, yêu cầu xem lại khi có xung đột. |
| S3, S6 | Có cơ sở | Đưa liên kết đến việc chờ xử lý lên đầu, gồm đăng ký, hỗ trợ mới, duyệt sản phẩm và quyền truy cập trong phạm vi người xem. Chủ shop vẫn duyệt nhân viên của mình. Chỉ hiện tổng khi dữ liệu đầy đủ, không biến lỗi tải thành số 0. Dẫn từ dòng shop sang đúng kết quả kiểm tra bằng mã shop. |
| S4 | Nâng ưu tiên vì hậu quả chọn nhầm | Đặt giải thích ngắn cạnh nút, cho xem lại tên shop, mã, lý do và tác động trước khi khóa. Xác nhận bằng form phía máy chủ, có đường hủy. Kiểm tra lại quyền khi gửi. Không hứa shop tự mở lại nếu chưa có chức năng đó. |
| S5 | Chấp nhận một phần | Dịch quyết định theo loại sự kiện, hiện giờ Việt Nam và giữ mã người thao tác. API trả 8 ký tự băm, không thể suy ra email. Nếu thêm lọc lịch sử, lọc phía API trước khi giới hạn kết quả hoặc ghi rõ chỉ tìm trong danh sách đang xem. |
| S7, S8 | Xác nhận nguy cơ hiểu sai phạm vi | Tách tình trạng theo shop khỏi thẻ nguồn đơn. Dịch mã lỗi nhập bằng cùng từ điển với R11. Dữ liệu tổng hợp `quarantineReasons` chỉ có lý do và số dòng. Không gắn tên shop nếu chưa biết nguồn. Thử một nguồn khỏe và một shop lỗi cùng lúc. |
| S9 | Giữ hiện trạng | Bảng phân loại đã đóng trong `details`. Chưa cần trang mới. |
| S11 | Tăng ưu tiên khi có trên 200 sản phẩm | API đã có tìm kiếm và lọc trạng thái. Ghi rõ kết quả bị cắt, chỉ cách thu hẹp ngay tại bảng. Nếu cần rà soát toàn bộ, phân trang từ API theo thứ tự ổn định, giữ bộ lọc. Thử với 201 sản phẩm và bảo đảm truy cập được mục cuối. |

## Kiểm chứng với người dùng trước khi mở rộng

Đề xuất thử với 3 chủ shop (có người dùng CSV và người chỉ bán trên sàn), 3 người mua dùng điện thoại và 1 người vận hành. Đây là mẫu thử định tính để tìm chỗ vướng. Đo cùng tác vụ trên bản hiện tại và bản sửa, đảo thứ tự hai bản giữa người thử. Dùng dữ liệu giả và ghi kết quả theo vai trò, không lưu chính sách hay thông tin liên hệ thật.

| Vai trò | Giao tác vụ, không gợi ý nút bấm | Dấu hiệu đạt đề xuất |
|---|---|---|
| Chủ shop | Chọn cách nhập bảng tính đã xuất 30 phút trước. Tìm dòng lỗi. Lưu chính sách có một FAQ thiếu câu trả lời rồi sửa lại. | Ít nhất 2/3 giải thích được vì sao giá bị ẩn và tìm được chỗ sửa. Cả 3 giữ được nội dung khi lưu lỗi. Ghi riêng bước đăng ký của shop không có tên miền. |
| Người mua | Tìm hai mẫu, sửa số lượng, xác nhận một shop trong giỏ hai shop, quay lại kiểm tra. Lặp lại bước tìm khi chat tắt. | Ít nhất 2/3 hoàn thành không cần trợ giúp. Cả 3 phân biệt đúng đơn đã đặt, shop còn trong giỏ và việc chưa thu tiền. Không có thao tác trùng. |
| Superadmin | Tìm yêu cầu hỗ trợ mới, duyệt lô hợp lệ, phân biệt hai trạng thái ngừng bán, xử lý lần khóa bị mất phản hồi. | Tìm đúng shop, kiểm tra được trạng thái sau lỗi, không chuyển sai khu vực hay khóa nhầm. |

Ghi thời gian hoàn tất, số lần cần trợ giúp, số lần bấm lại và bước dừng. Kiểm tra thêm ở chiều rộng 360 px và màn hình máy tính, bằng bàn phím, với cả hai ngôn ngữ. Nếu có mất nội dung, lộ dữ liệu giữa các shop hoặc phát sinh giao dịch trùng, dừng phát hành phần liên quan dù các chỉ số khác đạt.

**Điểm bắt đầu cho nhóm phát triển** là viết ca tái hiện P0.1, sửa luồng trả lỗi rồi triển khai P0.2. Sau P1, dùng kết quả quan sát để quyết định có mở đăng ký thiếu website, nối thao tác lưu giỏ với tạo phiên đặt hàng hay mở rộng báo cáo đơn.
