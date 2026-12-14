# Cài adapter chỉ đọc cho database của shop

Dành cho người quản trị máy chủ của shop. Adapter là một chương trình nhỏ chạy ở phía shop. Nó đọc hai view trong PostgreSQL và trả dữ liệu cho ShowMeOut qua HTTPS. Địa chỉ và mật khẩu database không rời khỏi máy của shop.

Cần có: PostgreSQL 13 trở lên, quyền tạo view và role trong database, một tên miền trỏ về máy chạy adapter, và mã nguồn này. Giới hạn: 10.000 phân loại, mỗi dòng tối đa 8 KB. Hợp đồng dữ liệu đầy đủ: [RETAILER_CONTRACT.md](RETAILER_CONTRACT.md).

## 1. Tạo view và role chỉ đọc

Mở [catalog-view.example.sql](../apps/retailer-adapter/sql/catalog-view.example.sql), sửa tên bảng và cột bên phải cho khớp database của shop, giữ nguyên tên sau `AS`. Chạy bằng tài khoản sở hữu các bảng đó. Tài khoản này cần quyền tạo role, và trên PostgreSQL 14 trở xuống phải là superuser (thường là `postgres`) để thu hồi quyền trong schema `public`:

```
psql -d ten_database -v ON_ERROR_STOP=1 -f apps/retailer-adapter/sql/catalog-view.example.sql
psql -d ten_database -c "\password showmeout_reader"
```

File này chỉ thêm schema `showmeout`, hai view và một role. Nó không sửa bảng nào, trừ việc thu hồi quyền tạo bảng trong schema `public` của mọi role (PostgreSQL 15 trở lên đã mặc định như vậy). Kiểm tra trước nếu phần mềm khác của shop dựa vào quyền đó.

Kiểm tra kết quả bằng role mới:

```
psql "postgresql://showmeout_reader@localhost/ten_database" -c "SELECT * FROM showmeout.catalog LIMIT 5"
```

- `gia_ban` là số đồng nguyên. `url` và `anh` phải bắt đầu bằng `https://`.
- `ma_bien_the` phải cố định và không trùng. Phân loại biến mất khỏi view sẽ bị gỡ, và mã đó không dùng lại được.
- Bốn cột cuối là tùy chọn. Không có thì bỏ khỏi cả view lẫn `CATALOG_COLUMNS`.

## 2. Cấu hình

Chép `apps/retailer-adapter/.env.example` thành `apps/retailer-adapter/.env` và điền:

| Biến | Giá trị |
| --- | --- |
| `CATALOG_DATABASE_URL` | `postgresql://showmeout_reader:<mật khẩu>@<máy>:5432/<database>`. Ký tự đặc biệt trong mật khẩu phải mã hóa kiểu URL. |
| `CATALOG_ADAPTER_TOKEN` | Chuỗi ngẫu nhiên từ 32 ký tự. Tạo bằng `node -p "crypto.randomUUID()+crypto.randomUUID()"`. |
| `ADAPTER_DOMAIN` | Chỉ cần khi dùng Docker, ví dụ `catalog.shop-cua-ban.vn`. |

Các biến còn lại đã khớp với file SQL mẫu. Không gửi file `.env` cho ai, kể cả ShowMeOut.

## 3. Chạy adapter sau HTTPS

**Cách A: Docker.** Proxy Caddy tự xin và gia hạn chứng chỉ. Cổng 80 và 443 phải mở ra Internet.

```
docker compose --env-file apps/retailer-adapter/.env -f apps/retailer-adapter/compose.example.yaml up -d --build
```

Nếu PostgreSQL chạy trên chính máy đó, dùng `host.docker.internal` thay cho `localhost` trong `CATALOG_DATABASE_URL`, và cho PostgreSQL nhận kết nối từ mạng của Docker.

**Cách B: chạy trực tiếp.** Cần Node.js 22.14 trở lên và pnpm.

```
pnpm install --frozen-lockfile
pnpm dev:catalog-adapter
```

Adapter chỉ nghe ở `127.0.0.1:3102`. Trỏ proxy HTTPS sẵn có của shop tới đó.

Kiểm tra từ một máy khác. Kết quả đúng là `401`, vì lệnh này không gửi mã truy cập:

```
curl -i https://catalog.shop-cua-ban.vn/catalog/snapshot
```

## 4. Kết nối trong Portal

1. Đăng nhập bằng tài khoản của shop, mở **Catalog connection**, tới **Kết nối database qua adapter**.
2. Nhập địa chỉ `https://catalog.shop-cua-ban.vn` và mã truy cập, bấm **Lưu và kiểm tra kết nối**.
3. Ở **Select source fields**, các cột của view mẫu đã được chọn sẵn. Giữ `con_hang` và `tam_het`. Bấm **Preview mapping**.
4. Kiểm tra bản xem trước, bấm **Approve mapping**, rồi **Start import**.
5. Super admin duyệt sản phẩm mới trước khi người mua thấy. Sau đó ShowMeOut tự đọc lại mỗi 5 phút. Giá và tồn kho bị ẩn nếu 15 phút không đọc được.

Nếu shop đang dùng nguồn khác, bước 4 là **Compare with the current catalog** rồi **Xác nhận đổi nguồn**. Xem [Đổi nguồn sản phẩm](PORTAL_GUIDE.md#đổi-nguồn-sản-phẩm).

## Khi có lỗi

| Portal báo | Kiểm tra |
| --- | --- |
| Adapter từ chối mã truy cập | `CATALOG_ADAPTER_TOKEN` và mã đã nhập phải giống hệt nhau. Khởi động lại adapter sau khi sửa `.env`. |
| Không kết nối được | Tên miền, cổng 443, chứng chỉ, adapter có đang chạy. Địa chỉ nội bộ bị từ chối. |
| Không trả lời trong 5 giây | Tốc độ của view và đường tới database. Mỗi câu truy vấn có tối đa 3 giây. |
| Dữ liệu không đúng định dạng | Gọi lại bằng `curl` kèm `Authorization: Bearer <mã>` ngay trên máy chủ và xem mã lỗi ở bảng dưới. |
| Thiếu cột bắt buộc | `CATALOG_COLUMNS` và tên cột của view. |

| Mã lỗi của adapter | Nghĩa |
| --- | --- |
| `catalog_read_only_role_required` | Role có quyền ghi, tạo bảng hoặc là superuser. Dùng `showmeout_reader`. |
| `catalog_view_required` | Sai `CATALOG_SCHEMA`, `CATALOG_VIEW` hoặc `CATALOG_REVISION_VIEW`. |
| `catalog_source_unavailable` | Không vào được database, sai tên cột, hoặc truy vấn quá 3 giây. |
| `snapshot_row_limit`, `snapshot_row_payload_limit`, `snapshot_payload_limit` | Quá 10.000 dòng, 8 KB mỗi dòng hoặc 8 MB tổng. |
| `invalid_source_revision`, `invalid_snapshot_revision` | Hai view không cùng cách tính `revision`. |
| `snapshot_capacity_reached` | Bốn lượt đọc đang dở dang. Lượt đã đọc hết hoặc bỏ dở quá 30 giây không tính. Đợi 30 giây rồi thử lại. |
