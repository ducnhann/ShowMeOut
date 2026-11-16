# Hướng dẫn Retailer Portal

Portal là nơi nhân viên cửa hàng (gọi là **operator**) quản lý việc bán hàng qua AI: kết nối dữ liệu sản phẩm, duyệt dữ liệu, bật/tắt kênh, đặt quy định checkout và xem đơn hàng.

Địa chỉ: giá trị `PORTAL_ORIGIN` trong `.env`. Đăng nhập bằng Auth0.

---

## Tổng quan 9 trang

| Trang | Dùng để | Ai vào được |
| --- | --- | --- |
| **Overview** | Tình trạng chung, Getting started, việc cần xử lý, doanh số | Operator đã duyệt |
| **Catalog connection** | Kết nối nguồn, map trường, preview, duyệt mapping, chạy import | Operator đã duyệt |
| **Import history** | Lịch sử import, job, bản ghi bị cách ly | Operator đã duyệt |
| **Orders** | Danh sách đơn đã xác nhận, lọc theo kênh/shop/trạng thái | Operator đã duyệt |
| **Checkout** | Quy định thông tin người mua khi checkout | Operator đã duyệt |
| **AI channels** | Bật/tắt kênh Claude và web agent | Operator đã duyệt |
| **Store policies** | Vận chuyển, đổi trả, liên hệ, FAQ | Operator đã duyệt |
| **Operations** | Theo dõi vận hành, yêu cầu chưa chắc kết quả | Operator đã duyệt |
| **Portal access** | Xin quyền / duyệt quyền cho người khác | Ai đăng nhập cũng vào được |

---

## 1. Overview

Ba ô trạng thái ở trên cùng: **Catalog source**, **Last import**, **AI channels**.

**Getting started**: 5 bước từ kết nối nguồn tới đơn hàng đầu tiên. Dấu ✓ là xong, mũi tên là bước đang tới, vòng tròn rỗng là chưa đến lượt, dấu hỏi nghĩa là hệ thống chưa đọc được trạng thái đó (không phải lỗi, thường do backend tạm thời không trả lời).

**Needs attention**: chỉ hiện vấn đề có thật — nguồn mất kết nối, job import chết, bản ghi bị cách ly, checkout thất bại, chưa bật kênh nào. Không có gì thì ghi "Nothing needs attention".

**Sales**: doanh số tổng hợp theo kênh và theo shop trong 7/30/90 ngày. Đây là đơn **ShowMeOut quan sát được**, không phải báo cáo tài chính của cửa hàng.

---

## 2. Catalog connection — bốn bước

Hệ thống không bao giờ giữ mật khẩu database của retailer. Cửa hàng dựng một **nguồn đọc-chỉ** (một view SQL + một adapter HTTP); portal chỉ thấy tên cột và dữ liệu đã kiểm tra.

**Bước 1 — Select source fields**: chọn cột nguồn cho từng trường chuẩn (mã sản phẩm, mã biến thể, tên, giá, tiền tệ, tồn kho, URL, ảnh, revision) và hai giá trị cho biết còn hàng / hết hàng. Bấm **Preview mapping**.

**Bước 2 — Review preview**: hiện tối đa 20 dòng mẫu đã kiểm tra, kèm số dòng hỏng. Nếu giá không phải số nguyên VND, hoặc URL không phải HTTPS, dòng đó bị đánh dấu không hợp lệ. Bấm **Approve mapping** → mapping được lưu **bất biến**, có mã riêng.

**Bước 3 — Start import**: tạo job cho worker. Nút này chỉ xếp hàng; worker mới là bên thực sự import.

**Bước 4 — Import and quarantine status**: trạng thái job (`pending` → `running` → `succeeded`, hoặc `dead` khi hết lượt thử) và danh sách bản ghi bị cách ly kèm lý do.

> Quan trọng: import **không ghi đè** catalog đang chạy nếu thất bại. Catalog cũ vẫn phục vụ khách cho tới khi có bản mới được kích hoạt trọn vẹn.

---

## 3. AI channels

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

Agent đọc đúng văn bản này qua `get_store_policies` và **chỉ được trích dẫn**, không được tự suy diễn thêm.

Đây là văn bản **chung của sàn**: nó được dùng khi một shop chưa viết điều khoản riêng. Mỗi shop trong chợ có bộ điều khoản của mình (bảng `seller_store_policies`), hiện trên trang thanh toán của shop đó. Còn nút khách thấy trong giỏ hàng là **điều khoản của ShowMeOut**, nằm trong mã nguồn (`packages/contracts/platform-policy.ts`), không sửa từ portal.

---

## 6. Orders và Operations

**Orders**: lọc theo cửa sổ 7/30/90 ngày, theo kênh (Claude / web agent / không rõ), theo trạng thái (đã đặt / đã huỷ), theo shop. Có cả mục **yêu cầu chưa chắc kết quả** (gửi đi nhưng chưa nhận được phản hồi) và thống kê **checkout thất bại** theo mã lỗi.

**Operations**: nhìn sâu hơn vào hàng đợi — phiên khách, thao tác đang chạy, giới hạn tải. Dùng khi cần giải thích "tại sao chậm" hoặc "tại sao bị từ chối".

---

## 7. Portal access

Trang duy nhất mà người **chưa được duyệt** cũng mở được.

- Người mới đăng nhập → thấy nút **Ask for access** (có thể để lại email) → trạng thái *Waiting for approval*.
- **Super admin** thấy bảng tất cả mọi người: subject Auth0, email, vai trò, trạng thái, thời điểm xin quyền, kèm nút **Approve** / **Revoke**.
- Không ai tự duyệt chính mình (hàng của bạn không có nút).
- **Revoke** có hiệu lực ngay ở request kế tiếp, không cần khởi động lại.
- Mọi quyết định được ghi vào **Decision history**, người quyết định lưu dưới dạng mã băm 8 ký tự.

Super admin được chỉ định bằng biến `AUTH_SUPER_ADMIN_SUBJECTS` trong `.env`; các subject trong `AUTH_OPERATOR_SUBJECTS` được tạo sẵn ở trạng thái đã duyệt (vai trò operator thường).

---

## 8. Những điều portal cố tình **không** làm

- **Không có form nhập mật khẩu database.** Retailer tự dựng nguồn đọc-chỉ.
- **Không sửa được mapping đã duyệt.** Muốn đổi thì duyệt mapping mới.
- **Không xoá được đơn hàng hay lịch sử.** Chỉ đọc.
- **Không hiển thị bí mật nào** (token, secret) trên bất kỳ trang nào — có test kiểm tra điều này.
- **Không có trang thanh toán.** Toàn bộ là đơn hàng tổng hợp, không thu tiền.
