======================================================================
GÂY QUỸ CỘNG ĐỒNG + AI — HƯỚNG DẪN CHẠY DỰ ÁN (BẢN WEB)
======================================================================
Cập nhật: 03/12/2026
Phiên bản: web-only (không còn ứng dụng mobile)

Mục lục
  1. Giới thiệu
  2. Yêu cầu môi trường
  3. Cấu trúc thư mục
  4. Chạy dự án trong 5 bước
  5. Cấu hình backend/.env
  6. Database, migration và dữ liệu mẫu
  7. Tài khoản thử nghiệm
  8. Kiểm thử
  9. Build và triển khai
  10. Luồng nghiệp vụ chính
  11. Lỗi thường gặp
  12. Bảo mật và lưu ý
  13. Tài liệu liên quan

======================================================================
1. GIỚI THIỆU
======================================================================
Đây là nền tảng gây quỹ cộng đồng tiếng Việt gồm:
  - Frontend React 19 + Vite + React Router + Tailwind CSS.
  - Backend Express 5 + PostgreSQL thật (Neon hoặc Postgres local).
  - Ba nhóm người dùng: nhà tài trợ (backer), chủ dự án (owner),
    quản trị viên (admin).
  - Ba bài toán AI: dự đoán thành công, gợi ý dự án, kiểm chứng
    gian lận kèm bằng chứng.

Dự án chỉ chạy trên web. Không cần cài ứng dụng mobile.

Mô hình tiền quan trọng:
  - Nhà tài trợ tạo CAM KẾT trước, chưa thanh toán ngay.
  - Chỉ thu tiền sau khi dự án thành công (đạt ngưỡng và kết thúc
    thời gian gây quỹ, hoặc chủ dự án đóng sớm khi đã đủ ngưỡng).
  - Dự án thất bại: cam kết tự hủy, nhà tài trợ không phải trả tiền.
  - Hoàn tiền chỉ là đường xử lý ngoại lệ do quản trị viên thực hiện.

======================================================================
2. YÊU CẦU MÔI TRƯỜNG
======================================================================
  - Node.js 20 trở lên (khuyến nghị 20 hoặc 22 LTS).
  - npm đi kèm Node.js.
  - PostgreSQL 15+ hoặc một project Neon (khuyến nghị region
    Singapore để gần Việt Nam).
  - Trình duyệt hiện đại: Chrome, Edge, Firefox.
  - Không bắt buộc Docker.

Kiểm tra phiên bản:
  node -v
  npm -v

======================================================================
3. CẤU TRÚC THƯ MỤC
======================================================================
  DACNTT/
    backend/      API Express, schema.sql, seed.sql, script migration
    frontend/     Ứng dụng React
    .github/      GitHub Actions CI
    README.md     Tài liệu tổng quan
    readme.txt    File hướng dẫn này

Các thư mục quan trọng:
  backend/src/              mã nguồn API
  backend/db/schema.sql     schema đầy đủ (18 bảng)
  backend/db/seed.sql       dữ liệu mẫu cơ bản
  backend/scripts/          script setup, migration, seed, smoke test
  frontend/src/pages/       các trang chính
  frontend/src/lib/api.js   client gọi API

======================================================================
4. CHẠY DỰ ÁN TRONG 5 BƯỚC
======================================================================
Lưu ý: dùng PowerShell trên Windows. macOS/Linux thay Copy-Item bằng cp.

Bước 1 — Cài dependency backend:
  cd backend
  npm install

Bước 2 — Tạo file môi trường:
  Copy-Item .env.example .env
  Mở backend/.env và điền tối thiểu:
    DATABASE_URL
    DIRECT_URL (nên điền; xem mục 5)
    JWT_SECRET
  Không commit file .env lên git.

Bước 3 — Kiểm tra database:
  npm run db:check
  - Nếu kết nối được nhưng báo thiếu bảng: làm mục 6.
  - Nếu chưa có database: tạo project Neon theo mục 5.

Bước 4 — Chạy backend:
  npm run dev
  API:    http://localhost:4000/api
  Health: http://localhost:4000/api/health

Bước 5 — Chạy frontend (mở terminal thứ hai):
  cd frontend
  npm install
  npm run dev
  Mở: http://localhost:5173

Nếu backend chạy cổng khác 4000:
  $env:VITE_PROXY_TARGET='http://localhost:4100'
  npm run dev

Frontend dev gọi /api và được Vite proxy sang backend, nên không cần
cấu hình CORS cho localhost:5173 (backend đã có sẵn trong .env.example).

======================================================================
5. CẤU HÌNH BACKEND/.ENV
======================================================================
Các biến bắt buộc:
  PORT=4000
  CORS_ORIGIN=http://localhost:5173
  APP_URL=http://localhost:5173
  JWT_SECRET=<chuỗi bí mật dài, tối thiểu 32 byte>
  DATABASE_URL=<chuỗi kết nối PostgreSQL/Neon>
  PGSSL=require          (Neon) hoặc disable (Postgres local)
  PG_POOL_MAX=5

Tạo JWT_SECRET bằng PowerShell:
  node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"

--- Kết nối Neon ---
1. Vào https://neon.tech, tạo project PostgreSQL.
2. Bấm Connect:
   - Bật Connection pooling, copy chuỗi host có dạng
     ep-xxx-pooler.ap-southeast-1.aws.neon.tech vào DATABASE_URL.
   - Tắt pooling, copy chuỗi direct vào DIRECT_URL.
   - DIRECT_URL dùng cho các script cần kết nối trực tiếp
     (pg_dump/psql, setup, migration). Nếu mạng không hỗ trợ IPv6,
     có thể để trống DIRECT_URL; script sẽ dùng DATABASE_URL.
3. Mật khẩu có ký tự đặc biệt (@, :, #, /, ?) phải được URL-encode.
4. Không dán thừa khoảng trắng hoặc xuống dòng vào .env.

Ví dụ:
  DATABASE_URL=postgresql://neondb_owner:MAT_KHAU@ep-xxx-pooler.ap-southeast-1.aws.neon.tech/neondb?sslmode=require
  DIRECT_URL=postgresql://neondb_owner:MAT_KHAU@ep-xxx.ap-southeast-1.aws.neon.tech/neondb?sslmode=require

--- Postgres local ---
  DATABASE_URL=postgresql://postgres:matkhau@localhost:5432/crowdfunding
  DIRECT_URL=
  PGSSL=disable

--- Email ---
Khi chưa cấu hình email, nội dung xác thực/OTP được in ra console
backend để test. Có thể dùng một trong các cách:
  - BREVO_API_KEY + MAIL_FROM (khuyến nghị khi deploy Render free).
  - RESEND_API_KEY + MAIL_FROM.
  - SENDGRID_API_KEY + MAIL_FROM.
  - SMTP_HOST/SMTP_PORT/SMTP_USER/SMTP_PASS/SMTP_FROM (local/VPS).
Lưu ý: Render free chặn SMTP cổng 25/465/587, nên dùng HTTP API.

--- VNPay ---
Điền VNPAY_TMN_CODE, VNPAY_HASH_SECRET, VNPAY_RETURN_URL nếu có
sandbox. Khi chưa điền, hệ thống chạy chế độ mô phỏng, không phát
sinh giao dịch thật. Có thể đặt VNPAY_MOCK=true để luôn mô phỏng.

Xem đầy đủ trong backend/.env.example và backend/README.md.

======================================================================
6. DATABASE, MIGRATION VÀ DỮ LIỆU MẪU
======================================================================
6.1. Kiểm tra nhanh
  cd backend
  npm run db:check
  Lệnh này kiểm tra kết nối, đủ 18 bảng, số dòng và trigger.

6.2. Database Neon MỚI, hoàn toàn trống
  Chỉ dùng cho database đồ án, vì lệnh sau DROP toàn bộ bảng:
    npm run db:setup -- --force

  Sau đó (theo thứ tự):
    npm run db:migrate-ai
    npm run db:seed:realistic -- --dry-run
    npm run db:seed:realistic -- --apply --force   (tùy chọn)
    npm run ai:refresh
    npm run db:check

  Ghi chú:
  - db:setup tạo schema + seed cơ bản 10 dự án.
  - Bộ seed thực tế nạp khoảng 200 dự án, 1.240 người dùng và hàng
    nghìn giao dịch; giữ lại tài khoản admin thật.
  - Mặc định các lệnh setup/seed từ chối chạy trên database remote.
    Chỉ thêm --force khi chắc chắn đó là database đồ án mới.

6.3. Database ĐÃ CÓ DỮ LIỆU (nâng cấp, không xóa bảng)
  Sao lưu trước, sau đó chạy đúng thứ tự 8 migration:
    npm run db:migrate-auth
    npm run db:migrate-ai
    npm run db:migrate-kyc-suspension
    npm run db:migrate-disbursement
    npm run db:migrate-disbursement-statuses
    npm run db:migrate-vnpay
    npm run db:migrate-trust
    npm run db:migrate-commitment
    npm run trust:recompute
    npm run ai:refresh

  Ý nghĩa nhanh:
    migrate-auth                  thêm cột xác thực email / reset mật khẩu
    migrate-ai                    thêm bảng/cột cho AI và bằng chứng
    migrate-kyc-suspension        thêm KYC, tạm ngưng dự án
    migrate-disbursement          thêm trạng thái đang triển khai, giải ngân
    migrate-disbursement-statuses thêm chờ giải ngân / đã giải ngân
    migrate-vnpay                 thêm dữ liệu gateway VNPay
    migrate-trust                 thêm bảng trust_events
    migrate-commitment            cam kết một lần, thanh toán sau thành công
    trust:recompute               tính lại điểm tín nhiệm từ bằng chứng
    ai:refresh                    huấn luyện lại và tạo dự báo/gợi ý

6.4. Cảnh báo quan trọng
  - KHÔNG chạy db:setup trên database đang có dữ liệu thật.
  - KHÔNG chạy seed --apply nếu chưa kiểm tra --dry-run.
  - Luôn kiểm tra DATABASE_URL đang trỏ đúng database trước khi chạy.
  - Nếu dùng OneDrive, tạm dừng sync khi npm install để tránh lock file.

======================================================================
7. TÀI KHOẢN THỬ NGHIỆM
======================================================================
Mật khẩu chung: 12345678

  minhanh.nguyen@gayquy.vn    Nhà tài trợ, KYC đã xác thực
  thu.ha.le@gayquy.vn         Nhà tài trợ, KYC đã xác thực
  hoang.nam.tran@gayquy.vn    Chủ dự án, KYC đã xác thực

Tài khoản admin production dùng tài khoản thật, không đưa mật khẩu
vào repository. Muốn test admin ở local, dùng tài khoản admin có sẵn
trong database hoặc tạo qua seed/script của bạn.

======================================================================
8. KIỂM THỬ
======================================================================
API end-to-end (backend đang chạy):
  cd backend
  npm run smoke

Kiểm tra model AI đang active:
  npm run ai:verify

Frontend:
  cd frontend
  npm run lint
  npm run build
  npm run preview

Lưu ý:
  - npm run lint dùng Oxlint; các cảnh báo set-state-in-effect hoặc
    fast-refresh mang tính khuyến nghị, không chặn build.
  - npm run smoke mặc định tạo tài khoản test trực tiếp trong DB và
    không gửi email ra ngoài.
  - Muốn test đầy đủ đăng ký + xác thực email, đặt
    SMOKE_REGISTER_EMAIL là hộp thư thật do bạn kiểm soát.

======================================================================
9. BUILD VÀ TRIỂN KHAI
======================================================================
Frontend:
  cd frontend
  npm run build
  Thư mục đầu ra: frontend/dist
  Deploy tĩnh lên Vercel. Cấu hình rewrite mọi route SPA về
  index.html và chuyển /api/* sang backend.

Backend:
  cd backend
  npm start
  Deploy lên Render (hoặc VPS). Đặt các biến môi trường giống
  backend/.env trên dashboard của Render, đặc biệt:
    DATABASE_URL, DIRECT_URL, JWT_SECRET, CORS_ORIGIN, APP_URL
    BREVO_API_KEY / MAIL_FROM (nếu gửi email thật)
    VNPAY_* (nếu dùng thanh toán)

URL tham chiếu hiện tại:
  Frontend: https://dacntt-web.vercel.app
  Backend:  https://gayquy-backend.onrender.com

Sau khi đổi biến môi trường phải restart/redeploy backend.
Không commit file .env hoặc khóa bí mật lên git.

======================================================================
10. LUỒNG NGHIỆP VỤ CHÍNH
======================================================================
Nhà tài trợ:
  Đăng ký → xác thực email → KYC → chọn dự án/gói tri ân → tạo cam kết.
  Cam kết chưa trừ tiền. Khi dự án thành công mới nhận thông báo thanh
  toán và trả tiền trong thời hạn.

Chủ dự án:
  KYC → tạo dự án 3 bước → chờ admin duyệt → quản lý gói tri ân, bản tin,
  cộng tác viên → khi đủ ngưỡng thành công thì đóng chiến dịch và nhận
  giải ngân theo quy trình.

Quản trị viên:
  Duyệt/từ chối dự án, xử lý báo cáo/gian lận, khóa/mở khóa người dùng,
  duyệt giải ngân, hoàn tiền cho các trường hợp ngoại lệ.

Ngưỡng thành công của chiến dịch là 150% mục tiêu (theo UI hiện tại).
Dự án thất bại: cam kết được hủy, không thu tiền.

======================================================================
11. LỖI THƯỜNG GẶP
======================================================================
1) password authentication failed
   - Kiểm tra mật khẩu trong DATABASE_URL.
   - Mật khẩu có ký tự đặc biệt phải URL-encode.
   - Có thể reset password role trong Neon Console.

2) ENOTFOUND / getaddrinfo
   - Copy lại đúng host Neon, không thừa khoảng trắng/xuống dòng.

3) ENETUNREACH hoặc lỗi IPv6
   - Dùng chuỗi pooler cho DATABASE_URL.
   - Để trống DIRECT_URL để script dùng DATABASE_URL.

4) Kết nối treo vài giây lần đầu
   - Neon cold start; thử lại sau 10–20 giây.

5) db:setup báo thiếu bảng hoặc từ chối chạy
   - Chạy đúng thư mục backend và đúng DATABASE_URL.
   - Lệnh setup/seed chặn database remote; chỉ thêm --force khi chắc chắn.

6) Cổng 4000 hoặc 5173 đang bận
   - Đổi PORT trong backend/.env, sau đó đặt VITE_PROXY_TARGET tương ứng.
   - Hoặc dừng tiến trình đang chiếm cổng.

7) Frontend gọi API bị CORS
   - Thêm origin frontend vào CORS_ORIGIN trong backend/.env.
   - Khởi động lại backend sau khi sửa.

8) Không nhận được email
   - Chưa cấu hình email: xem console backend để lấy OTP/link.
   - Trên Render free: dùng Brevo/Resend/SendGrid, không dùng SMTP.

9) VNPay không chạy
   - Kiểm tra VNPAY_TMN_CODE, VNPAY_HASH_SECRET, VNPAY_RETURN_URL.
   - Chưa cấu hình thì hệ thống chạy mô phỏng, không có giao dịch thật.

10) npm install lỗi do OneDrive khóa file
   - Tạm dừng sync OneDrive, xóa node_modules và cài lại.

======================================================================
12. BẢO MẬT VÀ LƯU Ý
======================================================================
  - Không commit backend/.env, mật khẩu Neon, JWT_SECRET, khóa VNPay,
    API key email.
  - JWT lưu ở localStorage với key gq_token; đặt lại mật khẩu sẽ tăng
    token_version và vô hiệu hóa các JWT cũ.
  - Chỉ tài khoản KYC đã xác thực mới được tạo dự án, tài trợ hoặc nhận
    lời mời cộng tác; kiểm tra cả frontend và backend.
  - Dữ liệu lịch sử là dữ liệu tổng hợp có kiểm soát, không phải người
    dùng thật. Mô hình AI chỉ dùng để minh họa quy trình.
  - Dự án chỉ dùng cho mục đích đồ án; không dùng dữ liệu thật của
    người khác khi chưa được phép.

======================================================================
13. TÀI LIỆU LIÊN QUAN
======================================================================
  README.md                    Tổng quan dự án, kiến trúc, AI, chức năng
  backend/README.md            Neon, biến môi trường, script, API, VNPay
  frontend/README.md           Chạy frontend, route, build, deploy
  frontend/README-UC-TRACE.md  Truy vết use case → màn hình → bảng dữ liệu
  backend/.env.example         Mẫu cấu hình đầy đủ

======================================================================
HẾT
======================================================================
