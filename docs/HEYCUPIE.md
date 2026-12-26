# Web bán hàng HeyCupie (heycupie.cv)

HeyCupie là shop mẫu bán trên web riêng. Web nằm ở `apps/heycupie`, có giỏ hàng, đặt hàng và trang quản lý đơn của riêng nó. ShowMeOut chỉ đưa khách tới đúng trang sản phẩm.

Đây là shop `dalat-knit` (Da Lat Knitwear) cũ được đổi tên. Database `showmeout_shop_dalat_knit` tự đổi thành `showmeout_shop_heycupie` ở lần chạy đầu và giữ các bản dữ liệu trước đó.

## Chạy trên máy

`pnpm dev:live`, `pnpm dev` hoặc `pnpm dev:full` tự chạy web ở `http://127.0.0.1:3103`. Lần đầu, stack cũng tự đăng ký shop HeyCupie, nhập và duyệt sản phẩm, rồi bật hiển thị với AI. Các lệnh `demo:shops` dùng bốn shop khác và không chạy web này.

| Biến trong `.env` | Ý nghĩa |
|---|---|
| `HEYCUPIE_ORIGIN` | Địa chỉ công khai của web. Để trống là `https://heycupie.cv`. Mọi đường dẫn sản phẩm trong ShowMeOut dùng địa chỉ này |
| `HEYCUPIE_ADMIN_PASSWORD` | Mật khẩu trang `/admin`, từ 12 ký tự. Để trống thì mật khẩu được tạo sẵn trong `.cache/live/heycupie-admin.txt` |
| `HEYCUPIE_MAIL_FROM` | Người gửi thư của shop, ví dụ `HeyCupie <shop@ten-mien.vn>`. Để trống thì dùng địa chỉ trong `MAIL_FROM` với tên HeyCupie |

## Email của shop

Khách phải điền email khi đặt hàng. HeyCupie tự gửi thư khi đơn được đặt, shop nhận đơn, gửi hàng, giao xong, từ chối hoặc đơn bị hủy. ShowMeOut không gửi thư cho các đơn này.

Thư dùng chung cài đặt `SMTP_*` trong `.env`. Chưa cài SMTP thì `pnpm dev:live` hiện thư ở `http://127.0.0.1:3104`. Khi chạy riêng bằng `pnpm dev:heycupie` mà chưa cài SMTP, thư chưa được gửi. Thư gửi lỗi được thử lại tối đa 6 lần trong một ngày. Email của khách không được xác thực bằng mã. Mẫu thư nằm ở `apps/heycupie/mails.ts`.

Giao diện nằm ở `apps/heycupie/style.ts` (màu, chữ, hiệu ứng) và `apps/heycupie/view.ts` (nội dung từng trang). Font Manrope và JetBrains Mono nằm trong `assets/heycupie`, web không tải gì từ nơi khác.

Trang `/admin` có danh sách đơn (nhận, từ chối, đã gửi) và bảng giá, tồn kho. Đổi giá hoặc tồn kho ở đây thì ShowMeOut đọc lại trong khoảng 30 giây.

Nút **Chuyển sang trang cửa hàng** mở địa chỉ công khai, nên chỉ mở được sau khi địa chỉ đó trỏ về máy đang chạy web.

## Thử ngay, chưa cần domain

1. Cài `cloudflared`, chạy `cloudflared tunnel --url http://127.0.0.1:3103` và chép địa chỉ `https://….trycloudflare.com` mà lệnh in ra. Cách này không cần tài khoản.
2. Đặt `HEYCUPIE_ORIGIN` bằng địa chỉ đó rồi khởi động lại stack.

Địa chỉ đổi sau mỗi lần chạy lệnh và chỉ dùng để thử.

## Trỏ heycupie.cv về máy bằng Cloudflare Tunnel

**Nếu domain đang chạy một trang khác, trang đó ngừng hiện ở địa chỉ này từ bước 5.** Chuẩn bị địa chỉ mới cho nó trước, hoặc cho web bán hàng một tên miền phụ: đặt `HEYCUPIE_ORIGIN=https://shop.heycupie.cv` và tạo route với subdomain `shop`.

Cách này miễn phí và không mở cổng modem. Web chỉ sống khi máy bật và stack đang chạy.

1. Trong Cloudflare, vào **Domains → Onboard a domain**, nhập `heycupie.cv`, chọn gói Free. Xem lại các bản ghi DNS được quét, nhất là bản ghi email nếu domain đang dùng email.
2. Ở nơi mua domain, tắt DNSSEC nếu đang bật, rồi thay nameserver bằng hai nameserver Cloudflare đưa. Chờ tới khi domain hiện **Active**, có thể mất tới 24 giờ.
3. Vào **Networking → Tunnels → Create Tunnel**, chọn Windows và chạy lệnh cài đặt mà trang đưa trong cửa sổ quyền quản trị. Lệnh có token riêng, không đưa vào Git hay slide.
4. Mở tunnel, chọn **Add route → Published application**. Để trống subdomain, chọn `heycupie.cv`, Service URL là `http://127.0.0.1:3103`. Thêm một route nữa với subdomain `www`: web tự chuyển `www` về địa chỉ chính.
5. Nếu Cloudflare báo tên này đã có bản ghi DNS, xóa bản ghi A, AAAA hoặc CNAME cũ của `heycupie.cv` và `www` rồi thêm lại route.
6. Để trống `HEYCUPIE_ORIGIN`, khởi động lại stack và mở `https://heycupie.cv`.

Nếu trang trả `wrong_host`, đặt **HTTP Host Header** của route chính là `heycupie.cv`. Web từ chối mọi tên miền khác.

ngrok cũng dùng được domain riêng, nhưng chỉ ở gói trả phí theo mức dùng. Xem [bảng giới hạn của ngrok](https://ngrok.com/docs/pricing-limits). Tài liệu Cloudflare: [thêm domain](https://developers.cloudflare.com/dns/zone-setups/full-setup/setup/), [tạo tunnel](https://developers.cloudflare.com/tunnel/setup/), [tunnel thử nhanh](https://developers.cloudflare.com/tunnel/get-started/quick-tunnels/).

## Chạy web riêng, không cần ShowMeOut

`pnpm dev:heycupie` chạy một mình trang web với `HEYCUPIE_DATABASE_URL` trỏ tới một database PostgreSQL trống. Đặt `HEYCUPIE_ADMIN_PASSWORD` để mở được trang quản lý. Không chạy cùng lúc với stack vì cả hai dùng cổng 3103.

Muốn ShowMeOut ở máy khác đọc sản phẩm từ web này, đặt `HEYCUPIE_FEED_TOKEN` (từ 32 ký tự) rồi khai báo nguồn REST là địa chỉ web với token đó. Định dạng theo [RETAILER_CONTRACT.md](RETAILER_CONTRACT.md).

## Giới hạn

- Đơn là mô phỏng: không thu tiền, không giao hàng. Trang nào cũng ghi điều này ở chân trang.
- Đơn đặt trên heycupie.cv không hiện trong Portal của ShowMeOut, chỉ hiện ở `/admin` của web. Đơn đến từ ShowMeOut có ghi "Từ ShowMeOut".
- Sản phẩm mẫu nằm ở `packages/contracts/heycupie-shop.ts`. Giá và tồn kho sửa ở `/admin` được giữ khi dữ liệu mẫu thay đổi.
