# Đưa bản demo lên một máy chủ

Dành cho nhan. Bản demo chạy bằng Docker Compose trên một máy, với `APP_ENVIRONMENT=demo`. Production vẫn khóa.

**Trạng thái (2026-12-14):** các file đã viết xong nhưng chưa chạy bằng Docker và chưa đưa lên máy nào. Mục [Kiểm tra](#5-kiểm-tra) là những điều phải xác nhận ở lần chạy thật đầu tiên. Việc đăng ký máy chủ, tên miền, Auth0 và lệnh deploy là của bạn.

## Máy chủ chạy những gì

[compose.demo.yaml](../compose.demo.yaml) đặt mọi dịch vụ trong một mạng riêng. Chỉ cổng 80 và 443 của Caddy mở ra Internet.

| Tên công khai | Dịch vụ |
| --- | --- |
| `PUBLIC_ORIGIN` | API, MCP, UCP và Push API |
| `PORTAL_ORIGIN` | Portal của shop và super admin |
| `CLIENT_ORIGIN` | Trang mua sắm |
| `RETAILER_HOSTED_ORIGIN` | Trang checkout, ảnh của retailer mẫu và file feed mẫu `/demo-feed.json` |
| `ADAPTER_ORIGIN` | Adapter của shop mẫu, đóng vai máy chủ riêng của shop |

Nguồn nhập trong Portal không bao giờ đọc được địa chỉ nội bộ. Chỉ feed chung do bạn cấu hình được đọc qua `127.0.0.1`, và chỉ ở đúng cổng ghi trong `TRUSTED_SOURCE_HOSTS`. Không chạy `pnpm dev:live` trên máy chủ này.

## 1. Chuẩn bị

- Một máy Linux có Docker với Compose v2.24 trở lên, git, và cổng 80, 443 mở ở cả tường lửa của nhà cung cấp lẫn của máy. Cấu hình dự kiến là Oracle Always Free Ampere A1 (arm64). Gói miễn phí hay đổi, nên kiểm tra lại trước khi đăng ký.
- Năm tên miền trỏ về IP của máy.
- Một ứng dụng Auth0 loại Regular Web Application cho Portal:
  - Allowed Callback URLs: `<PORTAL_ORIGIN>/auth/callback`
  - Một API có identifier là `<PUBLIC_ORIGIN>/mcp`, với hai quyền `catalog:read` và `catalog:write`.
  - Chi tiết quyền ở [AUTH0_SETUP.md](AUTH0_SETUP.md) và [CONTRIBUTING.md](../CONTRIBUTING.md).

## 2. Bí mật

```
sh scripts/init-demo-env.sh
```

Script tạo `.env.demo` (quyền 600) và sinh mật khẩu, token, khóa. Nó không in giá trị nào. Mở file và điền các dòng còn trống: năm tên miền và phần Auth0.

**Chép cả file `.env.demo` ra một nơi khác ngay**, ví dụ trình quản lý mật khẩu, và chép lại sau khi điền `MAPPING_ID`. `SOURCE_SECRETS_KEY` trong đó mã hóa thông tin kết nối của các shop. Mất khóa thì bản backup không dùng lại được phần đó. Không để khóa cùng chỗ với backup.

## 3. Deploy lần đầu

```
sh scripts/deploy-demo.sh
```

Lần đầu script in ra `MAPPING_ID=...`. Ghi dòng đó vào `.env.demo` rồi chạy lại lệnh trên. Nếu thiếu, feed chung không được nhập, còn các shop vẫn chạy bình thường.

API đọc hồ sơ công khai của trang mua sắm khi khởi động, nên có thể tự khởi động lại vài lần cho tới khi Caddy có chứng chỉ.

## 4. Deploy lại và quay lại bản cũ

Lấy mã mới bằng `git pull`, rồi chạy lại `sh scripts/deploy-demo.sh`. Script backup trước, build theo commit, chạy migration, rồi thay dịch vụ.

```
docker images showmeout-demo
sh scripts/deploy-demo.sh rollback <release>
```

Rollback chỉ đổi chương trình, không đổi database. Nếu bản mới đã thêm migration mà bản cũ không chạy được, hãy [khôi phục backup](#6-backup-và-khôi-phục) tạo ngay trước lần deploy đó, rồi chạy lệnh rollback. Dùng đúng thời điểm mà lệnh deploy đã in ra (`backup ... complete`). Bản mới nhất trong `backups/` có thể được tạo sau migration.

Sau khi máy khởi động lại, chạy lại `sh scripts/deploy-demo.sh`. Lệnh này tạo lại mọi dịch vụ và giữ nguyên dữ liệu.

## 5. Kiểm tra

1. `curl -i <PUBLIC_ORIGIN>/health` trả `200`. Đây cũng là bằng chứng Caddy giữ nguyên header `Host`, vì API từ chối host lạ.
2. Máy tự gọi được tên công khai của chính nó. API, Portal và worker đều cần điều này:

   ```
   docker compose --env-file .env.demo -f compose.demo.yaml exec api node -e "fetch(process.env.UCP_PLATFORM_PROFILE_URL).then(r=>console.log(r.status))"
   ```

   Phải ra `200`. Nếu treo hoặc lỗi, mạng của nhà cung cấp không cho đi vòng qua IP công khai. Khi đó dùng tunnel ở cuối trang.
3. `curl -i <ADAPTER_ORIGIN>/catalog/snapshot` trả `401`.
4. `curl -i <RETAILER_HOSTED_ORIGIN>/catalog/snapshot` trả `404`.
5. Từ máy khác, cổng 5432, 3100 đến 3102, 3200 và 3201 đều không mở.
6. Đăng nhập Portal, rồi đi hết phần Demo v1 trong [DEMO_SCRIPT.md](DEMO_SCRIPT.md).

## 6. Backup và khôi phục

Dịch vụ `backup` dump ba database (ShowMeOut, retailer mẫu, shop adapter mẫu) mỗi ngày vào `backups/` và giữ 7 ngày. Hãy chép file ra ngoài máy chủ định kỳ. File chứa dữ liệu shop và thông tin kết nối đã mã hóa, nên cần giữ kín.

Thử khôi phục vào một database riêng. Cách này không đụng dữ liệu đang chạy và không gửi gì ra ngoài:

```
dc="docker compose --env-file .env.demo -f compose.demo.yaml"
$dc exec backup createdb -h 127.0.0.1 -U postgres restore_check
$dc exec backup pg_restore -h 127.0.0.1 -U postgres -d restore_check --exit-on-error /backups/showmeout-<thời điểm>.dump
$dc exec worker sh -c 'DATABASE_URL="${DATABASE_URL%/*}/restore_check" node --import tsx scripts/verify-restore.ts'
$dc exec backup dropdb -h 127.0.0.1 -U postgres restore_check
```

[verify-restore.ts](../scripts/verify-restore.ts) mở kết nối chỉ đọc và kiểm tra ba điều: khóa giải mã được thông tin kết nối, shop khác không đọc được dữ liệu, tìm kiếm chạy được. `found: 0` là đúng khi `unexpired: 0`, vì sản phẩm trong backup cũ đã hết hạn hiển thị.

Khi phải khôi phục thật, dùng thời điểm trong tên file dump:

```
ls backups
sh scripts/deploy-demo.sh restore <thời điểm>
```

[restore-demo.sh](../scripts/restore-demo.sh) khôi phục đầy đủ vào database mới trước, rồi mới đổi tên. Database cũ được giữ với tên `..._before_...`. Sau đó chạy lệnh deploy, hoặc `rollback <release>` nếu backup cũ hơn migration của bản mới. Khi mọi thứ ổn, xóa database cũ: `$dc exec backup dropdb -h 127.0.0.1 -U postgres <tên>`.

**Trên máy mới:** chép file `.env.demo` cũ sang, deploy một lần, chép cả ba file dump cùng thời điểm vào `backups/`, chạy `restore`, rồi deploy lại. Dùng file `.env.demo` mới thì token adapter, `MAPPING_ID` và khóa mã hóa sẽ không khớp dữ liệu cũ. Giữ file dump gốc ở nơi khác, vì file quá 7 ngày trong `backups/` sẽ bị xóa.

## Phương án dự phòng: máy cá nhân và tunnel

Nếu chưa có máy chủ, dùng [start-ngrok.bat](../scripts/start-ngrok.bat) và `pnpm dev:live` như [DEMO_SCRIPT.md](DEMO_SCRIPT.md). Demo chỉ chạy khi máy bật. Tunnel chỉ công khai các cổng của dịch vụ. Nguồn nhập trong Portal vẫn phải là HTTPS công khai.
