# HTQLHDK — quản lý quét lỗ hổng website định kỳ

Ứng dụng React/TypeScript, ASP.NET Core/.NET 10 và PostgreSQL 17 đã triển khai nghiệp vụ theo **mô hình lõi mở rộng 14 bảng với luồng xét duyệt**: tài sản và phạm vi, cấu hình quét website bằng ZAP, kế hoạch/lần quét, nhập báo cáo, phân loại phát hiện, khắc phục, xác minh, phân quyền và nhật ký.

Quy trình hiện hành: Phân công và xét duyệt. Chủ tài sản không chọn nhân sự; ADMIN phân công, operator chuẩn bị kế hoạch/báo cáo, remediator chuẩn bị phương án/bằng chứng, security xét duyệt.

## Chạy thử

1. Mở Docker Desktop.
2. Nếu chưa cấu hình, sao chép `.env.local.example` thành `.env.local`, đặt hai mật khẩu database khác nhau. Các công cụ cần có: Node.js 24+, .NET SDK 10.0.400 và Docker.
3. Nếu vừa tải repository, chạy `scripts/test.ps1` để cài phụ thuộc và biên dịch.
4. Chạy `start-local.cmd` tại thư mục gốc. Script tạo/migrate database theo migration hiện hành, chuẩn bị tài khoản mẫu, khởi động API, frontend và worker.
5. Mở [ứng dụng local](http://127.0.0.1:5173/). Tài khoản và mật khẩu mẫu được lưu riêng trong `.codex_tmp/local-accounts.txt`; không có mật khẩu cố định trong mã nguồn.

Dừng bằng `start-local.cmd -Stop`. PostgreSQL và dữ liệu tiếp tục được giữ. Sau khi sửa mã backend, dừng dịch vụ trước khi biên dịch lại.

Worker sẵn sàng nhưng **tự động quét ZAP mặc định tắt**. Có thể nhập báo cáo JSON/XML từ lần quét ngoài để dùng thử đầy đủ luồng nghiệp vụ. Chỉ bật `start-local.cmd -EnableZap` sau khi khai báo mục tiêu thử nghiệm, phạm vi, khung giờ và hồ sơ được duyệt. Chi tiết trong hướng dẫn quy trình mới.

## Nghiệp vụ và quyền

Trước khi quét, chủ tài sản phải mở chi tiết website và hoàn tất **Xác minh quyền kiểm soát website**:

1. Chọn **File** hoặc **DNS TXT**, tạo mã xác minh có hiệu lực 30 phút.
2. Với File, tải file và đặt tại đúng URL `/.well-known/htqlhdk-verification/<mã>.txt` được hiển thị; nội dung chỉ gồm giá trị được cấp. URL phải trả 200 trực tiếp, không đăng nhập hoặc chuyển hướng; với website Internet, hỗ trợ cổng 80/443 và kiểm tra chứng chỉ HTTPS bình thường.
3. Với DNS TXT, tạo bản ghi TXT trực tiếp tại `_htqlhdk-verification.<hostname>` với đúng giá trị được cấp, rồi chờ DNS cập nhật. Không dùng bản ghi của tên miền cha hoặc CNAME để thay thế.
4. Chọn **Kiểm tra xác minh**. Worker Windows kiểm tra file hoặc truy vấn TXT qua DNS-over-HTTPS của Cloudflare. API không nhận kết quả xác minh do trình duyệt tự gửi.
5. Khi **Đã xác minh**, tiếp tục xác nhận phạm vi và xét duyệt kế hoạch theo vai trò. Xác minh có hiệu lực 30 ngày, gắn với tài sản, URL và chủ tài sản. Đổi URL/chủ tài sản hoặc tạo mã mới làm mất hiệu lực cũ; kế hoạch phải được tiếp tục/xét duyệt phù hợp sau khi xác minh lại.

API, worker và database đều chặn quét khi xác minh chưa hợp lệ. Luật Include chỉ được bao phủ cùng origin của tài sản; website/hostname/cổng khác phải được khai báo và xác minh riêng. Xác minh quyền kiểm soát không thay thế việc được cho phép kiểm thử.

Worker mặc định từ chối lấy file từ IP nội bộ, loopback, link-local và địa chỉ metadata; không theo chuyển hướng và ghim địa chỉ IP khi kết nối. Nếu cần quét website mẫu nội bộ do bạn quản lý, quản trị viên máy quét có thể đặt **đúng origin** trong `HTQLHDK_OWNERSHIP_PRIVATE_ORIGINS`, ví dụ `http://host.docker.internal:8088`; cấu hình này chỉ ở worker, không do người dùng website tự đặt.

Các tài sản đã có phải xác minh trước lần quét mới; migration V004 giữ nguyên lịch sử và tạm dừng kế hoạch đang hoạt động. `--seed-local` chỉ đánh dấu các tài sản mẫu `.example.invalid` cố định trong môi trường Local/Development; fixture của kiểm thử nghiệp vụ chỉ được cài vào database `htqlhdk_core_test_local`. Kiểm thử ownership riêng dùng HTTP thật và không nhận fixture này. Chạy `python tests/ownership/run.py` sau khi build để kiểm tra toàn bộ luồng và chống vượt chặn.

| Vai trò | Công việc |
|---|---|
| Chủ tài sản | Khai báo, xem tài sản sở hữu, xác nhận phạm vi; được suy ra từ người sở hữu tài sản |
| ADMIN | Tài khoản, cấp/thu hồi quyền, phân công security/operator/remediator phụ trách tài sản |
| SECURITY | Phê duyệt phạm vi và kế hoạch tài sản phụ trách, đánh giá mức độ, phân công, kết luận xác minh, truy cập báo cáo gốc có lý do |
| SCAN_OPERATOR | Cấu hình quét website bằng ZAP, lập/gửi duyệt kế hoạch và lịch, thực hiện quét, lập báo cáo phân tích và xác minh |
| REMEDIATOR | Lập phương án khắc phục gửi duyệt, cập nhật phiếu/tiến độ, báo cáo kết quả và bằng chứng |
| AUDITOR | Đọc dữ liệu đã che và nhật ký trong tài sản được cấp quyền |

ADMIN không tự có quyền đọc dữ liệu lỗ hổng hoặc báo cáo gốc. Quyền có `asset_id=NULL` chỉ thể hiện điều kiện nhận nhiệm vụ, không mở quyền trên mọi tài sản. Kiểm tra quyền và phiên bản dữ liệu được thực hiện lại tại API cho mỗi yêu cầu.

Chỉ đóng phát hiện sau khắc phục khi báo cáo quét xác minh đã xử lý thành công, fingerprint không còn xuất hiện và người phê duyệt độc lập xác nhận coverage. Phát hiện xuất hiện lại trong lần quét sau sẽ được mở lại.

## Kiểm thử và dữ liệu

- `scripts/test.ps1`: biên dịch, kiểm thử backend/frontend, kiểm tra thiết kế cũ và ràng buộc schema và xét duyệt.
- `scripts/test.ps1 -IncludeDatabase`: thêm các luồng HTTP và worker mô phỏng trên **database riêng** `htqlhdk_core_test_local`.
- `scripts/test-core13.ps1`: chạy riêng kiểm thử HTTP/worker sau khi đã biên dịch.
- Database dùng thử: `htqlhdk_core_local`, 14 bảng trong schema `htqlhdk`.
- Database cũ `htqlhdk_local` được giữ nguyên. Bản mới dùng dữ liệu mẫu riêng; không tự chuyển đổi dữ liệu từ mô hình 30 bảng.

## Mã nguồn và tài liệu

| Thư mục | Nội dung |
|---|---|
| `src/backend/Htqlhdk.Core` | Nghiệp vụ, quyền, parser ZAP, mã hóa và lịch quét |
| `src/backend/Htqlhdk.Api` | Đăng nhập, cookie/CSRF, API nghiệp vụ và health check database |
| `src/backend/Htqlhdk.Worker` | Lập lịch, thực thi Docker ZAP, heartbeat/hủy và nhập báo cáo |
| `src/frontend` | Màn hình tiếng Việt và thao tác theo quyền |
| `ops/core-migrations` | Migration lõi và xét duyệt, checksum và kiểm thử ràng buộc |
| `tests/core13` | Kiểm thử nghiệp vụ và phân quyền qua HTTP |

Không commit `.env.local`, `.env.cloud`, khóa mã hóa, cookie, mật khẩu mẫu, báo cáo gốc hoặc dữ liệu lỗ hổng thật. Migration đã áp dụng được giữ bất biến.

## Hybrid Cloud – Local Scanner

Frontend chạy trên Vercel; API .NET 10 và PostgreSQL 17 chạy trên Render.
Worker trên Windows đọc lịch trực tiếp từ PostgreSQL cloud, chạy ZAP bằng Docker Desktop
và nhập kết quả. Worker không nhận việc qua một API agent và không cần mở cổng vào máy Windows.
API và worker dùng chung một bucket S3 riêng tư và cùng khóa mã hóa 32 byte.
Không chạy worker cloud trên Render.

### 1. Chuẩn bị bucket và cấu hình riêng

Tạo bucket riêng tư trên dịch vụ tương thích S3 (nhà cung cấp cần hỗ trợ Put/Get/Delete/ListObjectsV2).
Cấp credential có quyền đọc/ghi/xóa object và liệt kê bucket theo prefix `htqlhdk/`.
Không bật public bucket. Giữ endpoint HTTPS, region, bucket và credential ngoài Git.
Nếu nhà cung cấp dùng region `auto`, đặt đúng giá trị đó trong cấu hình.
Với Cloudflare R2, dùng endpoint S3 của account, region `auto`. Mã nhận diện hostname
`*.r2.cloudflarestorage.com` và dùng upload HTTPS không streaming payload signing theo
[hướng dẫn R2](https://developers.cloudflare.com/r2/examples/aws/aws-sdk-net/).
Endpoint tùy chỉnh cần chế độ này có thể đặt `HTQLHDK_S3_DISABLE_PAYLOAD_SIGNING=true`
ở cả API và worker; chế độ này chỉ được phép qua HTTPS.

Chạy bằng PowerShell 7 tại thư mục repository:

```powershell
./scripts/new-cloud-config.ps1
```

Script tạo `.env.cloud` đã bị Git bỏ qua, sinh khóa mã hóa, mật khẩu runtime và ADMIN ngẫu nhiên.
Điền các placeholder database/S3 còn lại. Định dạng file là `TEN=giá trị` không bọc dấu nháy;
giá trị mật khẩu chứa dấu chấm phẩy phải được quote theo định dạng connection string Npgsql.
Lưu bản sao khóa mã hóa an toàn: đổi hoặc mất khóa sẽ làm mất khả năng đọc file và đối chiếu fingerprint cũ.
Đây là hướng dẫn cho database cloud mới; không tự động chuyển database/file của bản local.

### 2. Render: API và PostgreSQL

Trong tài khoản Render, tạo Blueprint từ repository này, nhánh `main`, file `render.yaml`.
Blueprint dùng Dockerfile gốc, PostgreSQL 17 cùng region Singapore và plan free cho đồ án.
Xem giới hạn plan trước khi tạo: API Free có thể ngủ sau 15 phút; PostgreSQL Free hết hạn sau 30 ngày.
Nếu cần giữ dữ liệu lâu hơn, chọn plan phù hợp trước khi hết hạn và thực hiện backup riêng.

Điền secret được Render yêu cầu từ `.env.cloud`: mật khẩu `htqlhdk_app`, khóa base64 và các biến S3.
API dùng hostname database nội bộ và tài khoản `htqlhdk_app`, không dùng tài khoản migrator.
Không khai báo `HTQLHDK_DATABASE_URL` bằng tài khoản owner trong service API.
Không đặt mật khẩu ADMIN/migrator trong biến môi trường chạy thường xuyên của API.

Trong trang PostgreSQL, thêm IP public của mạng Windows dưới dạng `/32` vào danh sách
external access. Blueprint mặc định chặn toàn bộ kết nối ngoài; cập nhật khi IP nhà mạng thay đổi.
Trong `.env.cloud`, đặt hostname hoặc URL **external** để máy Windows kết nối qua TLS.
`HTQLHDK_DATABASE_URL` chấp nhận chuỗi Npgsql hoặc URL `postgresql://...` của Render.

Chạy lần lượt:

```powershell
./scripts/cloud.ps1 -Action Migrate
./scripts/cloud.ps1 -Action BootstrapAdmin
./scripts/cloud.ps1 -Action CheckStorage
```

`Migrate` dùng `HTQLHDK_MIGRATION_DATABASE_URL` (tài khoản owner/migrator), kiểm checksum,
áp dụng V001–V003, ghi ledger riêng và cấp quyền DML cho `htqlhdk_app`.
Chạy lại sẽ bỏ qua migration đã áp dụng; không sửa migration đã chạy.
Nếu runtime role đã tồn tại, lệnh không thay đổi mật khẩu của role đó.
Không dùng lệnh này để tiếp quản schema local/cũ chưa có ledger cloud.

`BootstrapAdmin` dùng kết nối runtime, chỉ tạo ADMIN đầu tiên, không reset ADMIN đã có.
Sau khi thành công, bỏ `HTQLHDK_MIGRATION_DATABASE_URL` và các biến
`HTQLHDK_BOOTSTRAP_ADMIN_*` khỏi `.env.cloud` đang dùng cho worker; lưu credential quản trị riêng.
`CheckStorage` thử upload/read/delete một object đã mã hóa trên bucket thật.

Xác nhận API Render trả `Healthy` tại `/health/ready`. `/health/live` chỉ xác nhận tiến trình chạy.
API dùng cổng `10000`, bind `0.0.0.0`. TLS được Render kết thúc bên ngoài container.

### 3. Vercel: frontend và proxy API

Import cùng repository vào Vercel, chọn Root Directory `src/frontend`, framework Vite,
Node.js 24, build `npm run build`, output `dist`, install `npm ci`.
File `src/frontend/vercel.json` tạo rewrite `/api/*` tới
`https://htqlhdk-api.onrender.com/api/*`. Khi thay đổi địa chỉ backend,
cập nhật `rewrites[0].destination` trong file này và push lên nhánh `main`.
Cấu hình JSON được dùng cho cả triển khai từ GitHub và CLI.
Các URL giao diện như `/dang-nhap`, `/dang-ky` và `/app` được rewrite về `index.html`
để mở trực tiếp hoặc tải lại trang; rewrite `/api/*` tới Render được giữ ở đầu danh sách.
Sau khi cấp quyền GitHub App cho repository và liên kết các project,
push lên `main` sẽ tự triển khai frontend Vercel và API Render.
Windows worker vẫn cần cập nhật và khởi động lại riêng khi mã worker thay đổi.

Frontend tiếp tục dùng cookie cùng origin và CSRF, không cần CORS wildcard.
Không tạo Vercel Function để trung chuyển API. Kiểm tra upload thực tế qua external rewrite;
API giới hạn multipart 50 MiB và proxy/provider có thể có giới hạn riêng.
GET/CSRF chờ tối đa 90 giây để chịu được cold start; thao tác ghi không tự động retry.
API lưu key ring đăng nhập dưới dạng object mã hóa `htqlhdk/session/`, không phụ thuộc ổ đĩa tạm.

### 4. Windows: worker local

Bật Docker Desktop ở chế độ Linux containers. Máy cần .NET SDK 10.0.400, Git và mạng Internet.
Dùng đúng `.env.cloud` với kết nối database external, bucket, prefix và khóa mã hóa trùng API.

```powershell
./scripts/cloud.ps1 -Action Worker
```

Lệnh trên chạy foreground và dừng theo Ctrl+C. Để cài worker tự chạy ẩn sau khi đăng nhập Windows:

```powershell
./scripts/windows-worker.ps1 -Action Install
./scripts/windows-worker.ps1 -Action Status
```

Script tạo shortcut `HTQLHDK Cloud Worker` trong thư mục Startup của người dùng hiện tại.
Worker chạy bằng tài khoản đó, khởi động Docker Desktop nếu cần và chờ Docker Linux sẵn sàng.
Không cần lưu mật khẩu Windows. Worker đã publish là bản self-contained; chỉ cần SDK khi cài/cập nhật.
SDK có thể nằm ở `.codex_tmp/dotnet` hoặc được cài trên máy.
Supervisor ngăn chạy trùng và khởi động lại worker sau 10 giây nếu tiến trình worker thoát.
Các bản publish, thông tin phiên bản và log nằm trong `local-data/cloud/worker` và được Git bỏ qua;
credential runtime tiếp tục lấy từ `.env.cloud`.

```powershell
./scripts/windows-worker.ps1 -Action Stop
./scripts/windows-worker.ps1 -Action Start
./scripts/windows-worker.ps1 -Action Uninstall # dừng và bỏ tự khởi động
```

Chọn lúc không có ZAP scan đang chạy để dừng/cập nhật. Script từ chối nếu thấy container quét hoạt động.
Để cập nhật từ GitHub, chạy tại repository local đang ở nhánh `main`:

```powershell
./scripts/windows-worker.ps1 -Action Update
./scripts/windows-worker.ps1 -Action Status
```

`Update` yêu cầu working tree sạch, chạy `git pull --ff-only origin main`, rồi publish một bản mới
trước khi dừng bản đang dùng. Sau đó script đổi phiên bản và khởi động lại worker, kiểm tra log Ready;
nếu khởi động thất bại, script thử quay về bản trước. Các bản publish cũ được giữ lại.
Lệnh này không tự chạy migration database; nếu phiên bản mới đổi schema, áp dụng migration cloud
theo mục Render/PostgreSQL trước khi cho worker mới xử lý công việc.

Máy tắt/ngủ, Docker dừng hoặc mất mạng thì quét bị gián đoạn. Lịch chỉ được xử lý khi worker chạy;
sau khi bật lại, kiểm tra các lần quét quá hạn trước khi tiếp tục.
Worker hiện thực hiện từng lần quét; container ZAP mặc định giới hạn 2 CPU, 2 GiB RAM.
Thư mục tạm là `local-data/cloud/zap-work`; báo cáo/bằng chứng chính thức nằm trong bucket.
Website mục tiêu phải truy cập được từ container ZAP; localhost trong container không phải Windows.

### 5. Kiểm tra triển khai và cập nhật

Kiểm tra đăng nhập/CSRF, tạo tài khoản, tài sản và phân quyền; lập lịch đã được duyệt,
chạy worker, xem báo cáo từ Vercel và tải bằng chứng. Khởi động lại API để kiểm tra phiên đăng nhập.
Chỉ quét website có quyền kiểm thử và phạm vi đã được duyệt.
Kiểm tra forwarded headers/IP thật trước khi tăng số người dùng: rate limiter hiện dựa trên IP
kết nối tới API, có thể gộp người dùng đi qua proxy; không tin header IP tùy ý từ client.

Vercel/Render tự deploy nhánh Git đã liên kết. Windows worker cập nhật theo yêu cầu bằng
`./scripts/windows-worker.ps1 -Action Update`; không tự pull mã nguồn mỗi lần bật máy.
Giữ API/worker cùng phiên bản; không tự deploy thay đổi schema khi chưa có kế hoạch tương thích.

Kiểm thử tích hợp cloud bằng container tạm, không dùng tài khoản cloud thật:

```powershell
python tests/cloud/run.py
```

Harness tạo PostgreSQL và Adobe S3Mock riêng rồi gỡ khi xong; kiểm migration chạy lại,
bootstrap không tạo trùng ADMIN, quyền runtime, báo cáo mã hóa và key ring dùng chung.
S3Mock không xác nhận quyền IAM/TLS/chữ ký của nhà cung cấp thật; vẫn phải chạy `CheckStorage`
và kiểm tra luồng trên deployment thật sau khi cấp credential.

Tham khảo: [Render Blueprint](https://render.com/docs/blueprint-spec),
[Render Free](https://render.com/docs/free),
[Render PostgreSQL](https://render.com/docs/postgresql-creating-connecting),
[Vercel programmatic config](https://vercel.com/docs/project-configuration/vercel-ts).
