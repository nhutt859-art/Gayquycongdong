-- ============================================================
--  DỮ LIỆU MẪU — 10 DỰ ÁN CỘNG ĐỒNG
--  Tài khoản demo (mật khẩu chung: 12345678)
--    admin@demo.vn   / owner@demo.vn  / collab@demo.vn
--    backer@demo.vn  / lan@demo.vn    / hung@demo.vn
--  Ngày tháng dùng CURRENT_DATE để demo luôn còn dự án đang chạy.
-- ============================================================

BEGIN;

-- ============================================================
-- USERS
-- ============================================================
-- Điểm tín nhiệm nền 0: email +60, hồ sơ (avatar + điện thoại) +15, KYC +25.
-- Tài khoản verified có đủ 100 điểm để tạo dự án; backer chưa KYC có 75 điểm.
INSERT INTO users (id, full_name, email, password_hash, phone, avatar_url, role, kyc_status, trust_score, status, created_at) VALUES
('00000000-0000-4000-8000-000000000001', 'Quản trị viên', 'admin@demo.vn', '$2b$10$SGBsGHYZFIZUYuvBfr1h2.d40mMVI0GuWAV6K316qUDeL1ajDTKDa', '0900000001', 'https://api.dicebear.com/9.x/notionists/svg?seed=admin', 'admin', 'verified', 100, 'active', now() - interval '300 days'),
('00000000-0000-4000-8000-000000000002', 'Minh Anh', 'backer@demo.vn', '$2b$10$SGBsGHYZFIZUYuvBfr1h2.d40mMVI0GuWAV6K316qUDeL1ajDTKDa', '0900000002', 'https://api.dicebear.com/9.x/notionists/svg?seed=minhanh', 'backer', 'none', 75, 'active', now() - interval '180 days'),
('00000000-0000-4000-8000-000000000003', 'Ngọc Lan', 'lan@demo.vn', '$2b$10$SGBsGHYZFIZUYuvBfr1h2.d40mMVI0GuWAV6K316qUDeL1ajDTKDa', '0900000003', 'https://api.dicebear.com/9.x/notionists/svg?seed=ngoclan', 'backer', 'verified', 100, 'active', now() - interval '170 days'),
('00000000-0000-4000-8000-000000000004', 'Quốc Hùng', 'hung@demo.vn', '$2b$10$SGBsGHYZFIZUYuvBfr1h2.d40mMVI0GuWAV6K316qUDeL1ajDTKDa', '0900000004', 'https://api.dicebear.com/9.x/notionists/svg?seed=quochung', 'backer', 'none', 75, 'active', now() - interval '120 days'),
('00000000-0000-4000-8000-000000000005', 'Thu Thảo', 'thao@demo.vn', '$2b$10$SGBsGHYZFIZUYuvBfr1h2.d40mMVI0GuWAV6K316qUDeL1ajDTKDa', '0900000005', 'https://api.dicebear.com/9.x/notionists/svg?seed=thuthao', 'backer', 'verified', 100, 'active', now() - interval '100 days'),
('00000000-0000-4000-8000-000000000006', 'Nhóm Sông Sạch', 'owner@demo.vn', '$2b$10$SGBsGHYZFIZUYuvBfr1h2.d40mMVI0GuWAV6K316qUDeL1ajDTKDa', '0900000006', 'https://api.dicebear.com/9.x/notionists/svg?seed=songsach', 'owner', 'verified', 100, 'active', now() - interval '250 days'),
('00000000-0000-4000-8000-000000000007', 'Quỹ Học Bổng Vùng Cao', 'quy@demo.vn', '$2b$10$SGBsGHYZFIZUYuvBfr1h2.d40mMVI0GuWAV6K316qUDeL1ajDTKDa', '0900000007', 'https://api.dicebear.com/9.x/notionists/svg?seed=hocbong', 'owner', 'verified', 100, 'active', now() - interval '240 days'),
('00000000-0000-4000-8000-000000000008', 'Mái Ấm Y Tế', 'yte@demo.vn', '$2b$10$SGBsGHYZFIZUYuvBfr1h2.d40mMVI0GuWAV6K316qUDeL1ajDTKDa', '0900000008', 'https://api.dicebear.com/9.x/notionists/svg?seed=maism', 'owner', 'verified', 100, 'active', now() - interval '220 days'),
-- Tài khoản này có 75 điểm nền, bị trừ 30 do gian lận đã xác nhận => 45 điểm (<50) và bị khóa.
('00000000-0000-4000-8000-000000000009', 'Tài khoản nghi vấn', 'xau@demo.vn', '$2b$10$SGBsGHYZFIZUYuvBfr1h2.d40mMVI0GuWAV6K316qUDeL1ajDTKDa', '0900000009', 'https://api.dicebear.com/9.x/notionists/svg?seed=xau', 'owner', 'none', 45, 'locked', now() - interval '20 days'),
('00000000-0000-4000-8000-000000000010', 'Lan Phương', 'collab@demo.vn', '$2b$10$SGBsGHYZFIZUYuvBfr1h2.d40mMVI0GuWAV6K316qUDeL1ajDTKDa', '0900000010', 'https://api.dicebear.com/9.x/notionists/svg?seed=lanphuong', 'backer', 'verified', 100, 'active', now() - interval '160 days');

-- Tài khoản demo đã được xác thực email từ trước.
UPDATE users SET email_verified_at = created_at;

-- ============================================================
-- CATEGORIES
-- ============================================================
INSERT INTO categories (id, name, description) VALUES
('10000000-0000-4000-8000-000000000001', 'Giáo dục', 'Học bổng, trường học, thư viện vùng cao'),
('10000000-0000-4000-8000-000000000002', 'Môi trường', 'Trồng rừng, sông sạch, chống biến đổi khí hậu'),
('10000000-0000-4000-8000-000000000003', 'Y tế', 'Viện phí, thiết bị y tế, trạm y tế cộng đồng'),
('10000000-0000-4000-8000-000000000004', 'Khởi nghiệp', 'Startup xã hội, sinh kế bền vững'),
('10000000-0000-4000-8000-000000000005', 'Văn hoá', 'Di sản, nghệ thuật, làng nghề truyền thống');

-- ============================================================
-- PROJECTS (10 dự án)
-- ============================================================
INSERT INTO projects
(id, project_code, owner_id, category_id, title, description, cover_image_url, cover_emoji,
 goal_amount, start_date, end_date, status, ai_success_score, fraud_risk_score, created_at)
VALUES
('20000000-0000-4000-8000-000000000001', 'DA-2026-0001', '00000000-0000-4000-8000-000000000006', '10000000-0000-4000-8000-000000000002',
 'Hồi sinh sông quê — 10km không rác',
 'Thu gom rác, lắp lưới chắn rác và tập huấn phân loại cho 2.000 hộ dân ven sông. Mục tiêu 10km sông không còn rác thải sinh hoạt.',
 'https://picsum.photos/seed/song-que/900/500', '🌊',
 500000000, CURRENT_DATE - 60, CURRENT_DATE + 30, 'active', 78, 12, now() - interval '60 days'),

('20000000-0000-4000-8000-000000000002', 'DA-2026-0002', '00000000-0000-4000-8000-000000000007', '10000000-0000-4000-8000-000000000001',
 'Học bổng vùng cao 2026 — 200 suất',
 'Học bổng, xe đạp và sách cho 200 học sinh dân tộc thiểu số ở 5 huyện vùng cao. Mỗi suất trị giá 1,5 triệu đồng.',
 'https://picsum.photos/seed/hoc-bong/900/500', '🎒',
 300000000, CURRENT_DATE - 80, CURRENT_DATE + 10, 'active', 91, 5, now() - interval '80 days'),

-- Đã đạt 150% (225/150 triệu) và đang trong 5 ngày nhận tiền.
('20000000-0000-4000-8000-000000000003', 'DA-2026-0003', '00000000-0000-4000-8000-000000000008', '10000000-0000-4000-8000-000000000003',
 'Máy lọc nước cho trạm y tế xã',
 'Lắp 10 máy lọc nước và trang bị tủ thuốc thiết yếu cho các trạm y tế xã vùng lũ.',
 'https://picsum.photos/seed/nuoc-sach/900/500', '💧',
 150000000, CURRENT_DATE - 150, CURRENT_DATE - 20, 'payment_collection', 88, 8, now() - interval '150 days'),

('20000000-0000-4000-8000-000000000004', 'DA-2026-0004', '00000000-0000-4000-8000-000000000006', '10000000-0000-4000-8000-000000000005',
 'Lễ hội làng nghề truyền thống',
 'Khôi phục lễ hội làng nghề với các gian hàng thủ công, biểu diễn dân gian và tour trải nghiệm. Chiến dịch đã hết hạn nhưng chưa đạt 150% mục tiêu.',
 'https://picsum.photos/seed/le-hoi/900/500', '🏮',
 200000000, CURRENT_DATE - 180, CURRENT_DATE - 45, 'failed', 34, 10, now() - interval '180 days'),

('20000000-0000-4000-8000-000000000005', 'DA-2026-0005', '00000000-0000-4000-8000-000000000009', '10000000-0000-4000-8000-000000000004',
 'App gọi vốn siêu lợi nhuận (nghi vấn)',
 'Ứng dụng gọi vốn cam kết lợi nhuận 50%/tháng, hồ sơ pháp lý chưa đầy đủ. Đang chờ admin xác minh.',
 'https://picsum.photos/seed/goi-von/900/500', '⚠️',
 1000000000, CURRENT_DATE - 3, CURRENT_DATE + 57, 'pending_review', 18, 93, now() - interval '3 days'),

('20000000-0000-4000-8000-000000000006', 'DA-2026-0006', '00000000-0000-4000-8000-000000000007', '10000000-0000-4000-8000-000000000001',
 'Thư viện sách cho trẻ em miền núi',
 '<p>Xây <strong>3 thư viện cộng đồng</strong> và tặng <em>5.000 đầu sách</em> cho trẻ em miền núi.</p>',
 'https://picsum.photos/seed/thu-vien/900/500', '📚',
 250000000, CURRENT_DATE - 40, CURRENT_DATE + 50, 'active', 84, 6, now() - interval '40 days'),

('20000000-0000-4000-8000-000000000007', 'DA-2026-0007', '00000000-0000-4000-8000-000000000006', '10000000-0000-4000-8000-000000000002',
 'Trồng 10.000 cây bản địa ven biển',
 'Trồng 10.000 cây bản địa ven biển để chống xói lở, kết hợp tập huấn cho thanh niên địa phương.',
 'https://picsum.photos/seed/cay-xanh/900/500', '🌱',
 400000000, CURRENT_DATE - 35, CURRENT_DATE + 60, 'active', 80, 7, now() - interval '35 days'),

('20000000-0000-4000-8000-000000000008', 'DA-2026-0008', '00000000-0000-4000-8000-000000000008', '10000000-0000-4000-8000-000000000003',
 'Xe cứu thương cho trạm y tế đảo',
 'Mua xe cứu thương và trang bị thiết bị cấp cứu cho trạm y tế trên đảo, rút ngắn thời gian chuyển bệnh.',
 'https://picsum.photos/seed/cuu-thuong/900/500', '🚑',
 800000000, CURRENT_DATE - 25, CURRENT_DATE + 70, 'active', 73, 9, now() - interval '25 days'),

-- Đã thu đủ 150% (180/120 triệu) và được admin duyệt giải ngân.
('20000000-0000-4000-8000-000000000009', 'DA-2026-0009', '00000000-0000-4000-8000-000000000007', '10000000-0000-4000-8000-000000000005',
 'Bảo tồn nghề dệt thổ cẩm',
 'Hỗ trợ 30 hộ dệt thổ cẩm khôi phục khung dệt, mở lớp truyền nghề và tìm đầu ra ổn định.',
 'https://picsum.photos/seed/det-them/900/500', '🧵',
 120000000, CURRENT_DATE - 120, CURRENT_DATE - 15, 'disbursed', 89, 4, now() - interval '120 days'),

('20000000-0000-4000-8000-000000000010', 'DA-2026-0010', '00000000-0000-4000-8000-000000000006', '10000000-0000-4000-8000-000000000004',
 'Nông nghiệp sạch cho phụ nữ nông thôn',
 'Xây mô hình nông nghiệp sạch do phụ nữ nông thôn làm chủ, cung cấp giống và bao tiêu đầu ra.',
 'https://picsum.photos/seed/nong-nghiep/900/500', '🌾',
 350000000, CURRENT_DATE - 100, CURRENT_DATE - 10, 'canceled', 55, 11, now() - interval '100 days');

-- Mã dự án mẫu đã dùng tới 0010; tránh trùng khi tạo dự án mới.
SELECT setval('project_code_seq', 10, true);

-- Ngày hoàn thành cho các chiến dịch đã kết thúc gây quỹ.
UPDATE projects
   SET completed_at = end_date::timestamptz,
       settled_at = end_date::timestamptz
 WHERE status IN ('payment_collection', 'awaiting_disbursement', 'disbursed', 'failed', 'canceled');

-- Dự án 3 đang nhận tiền: còn 4 ngày thanh toán, đã gửi email cam kết (2) 1 ngày trước.
UPDATE projects
   SET payment_deadline = now() + interval '4 days',
       payment_notified_at = now() - interval '1 day'
 WHERE id = '20000000-0000-4000-8000-000000000003';

-- Dự án 9 đã thu đủ tiền trước khi chuyển sang giải ngân.
UPDATE projects
   SET payment_deadline = end_date::timestamptz + interval '5 days',
       payment_notified_at = end_date::timestamptz
 WHERE id = '20000000-0000-4000-8000-000000000009';

-- ============================================================
-- PROJECT COLLABORATORS
-- ============================================================
INSERT INTO project_collaborators (project_id, user_id, role, invited_at, accepted_at) VALUES
('20000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000010', 'moderator', now() - interval '55 days', now() - interval '54 days'),
('20000000-0000-4000-8000-000000000007', '00000000-0000-4000-8000-000000000010', 'editor', now() - interval '21 days', now() - interval '20 days'),
('20000000-0000-4000-8000-000000000006', '00000000-0000-4000-8000-000000000010', 'editor', now() - interval '2 days', NULL);

-- ============================================================
-- REWARDS
-- ============================================================
INSERT INTO rewards (id, project_id, title, description, min_amount, quantity_available) VALUES
('30000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000001', 'Thư cảm ơn + tên trên bảng vàng', 'Thư cảm ơn điện tử và tên trên bảng tri ân của chiến dịch.', 100000, 1000),
('30000000-0000-4000-8000-000000000002', '20000000-0000-4000-8000-000000000001', 'Áo “Sông sạch” + ngày dọn sông', 'Áo chiến dịch và suất tham gia ngày dọn sông cùng cộng đồng.', 500000, 300),
('30000000-0000-4000-8000-000000000003', '20000000-0000-4000-8000-000000000001', 'Cây mang tên bạn tại bờ sông', 'Một cây bản địa được trồng và gắn bảng tên nhà tài trợ.', 2000000, 100),
('30000000-0000-4000-8000-000000000004', '20000000-0000-4000-8000-000000000002', 'Thư tay từ học sinh', 'Thư cảm ơn viết tay từ một em học sinh nhận học bổng.', 200000, 500),
('30000000-0000-4000-8000-000000000005', '20000000-0000-4000-8000-000000000002', 'Học bổng 1 tháng cho 1 em', 'Tài trợ một tháng học bổng, sách và xe đạp cho một học sinh.', 1000000, 100),
('30000000-0000-4000-8000-000000000006', '20000000-0000-4000-8000-000000000002', 'Tài trợ 1 suất học bổng trọn năm', 'Đồng hành cùng một em học sinh trong cả năm học.', 5000000, 20),
('30000000-0000-4000-8000-000000000007', '20000000-0000-4000-8000-000000000003', 'Thư cảm ơn', 'Thư cảm ơn và báo cáo kết quả lắp đặt máy lọc nước.', 200000, 500),
('30000000-0000-4000-8000-000000000008', '20000000-0000-4000-8000-000000000003', 'Tên trên bảng tri ân tại trạm y tế', 'Tên nhà tài trợ được ghi tại trạm y tế thụ hưởng.', 2000000, 50),
('30000000-0000-4000-8000-000000000009', '20000000-0000-4000-8000-000000000004', 'Vé tham quan lễ hội', 'Vé tham quan và trải nghiệm các gian hàng làng nghề.', 200000, 300),
('30000000-0000-4000-8000-000000000010', '20000000-0000-4000-8000-000000000004', 'Gói quà thủ công', 'Gói quà lưu niệm do các nghệ nhân làng nghề làm.', 1000000, 100),
('30000000-0000-4000-8000-000000000011', '20000000-0000-4000-8000-000000000005', 'Ưu đãi 20% gói dịch vụ', 'Ưu đãi dịch vụ khi ứng dụng ra mắt. Chưa được xác minh.', 500000, 1000),
('30000000-0000-4000-8000-000000000012', '20000000-0000-4000-8000-000000000006', 'Thư cảm ơn + bookmark', 'Bộ bookmark thủ công và thư cảm ơn từ thư viện.', 150000, 800),
('30000000-0000-4000-8000-000000000013', '20000000-0000-4000-8000-000000000006', 'Tặng 5 đầu sách cho thư viện', 'Năm đầu sách mới được bổ sung và ghi tên nhà tài trợ.', 1000000, 100),
('30000000-0000-4000-8000-000000000014', '20000000-0000-4000-8000-000000000007', 'Thư cảm ơn + ảnh cây', 'Ảnh cây được trồng và thư cảm ơn từ đội dự án.', 200000, 500),
('30000000-0000-4000-8000-000000000015', '20000000-0000-4000-8000-000000000007', 'Trồng 10 cây mang tên bạn', 'Mười cây bản địa gắn bảng tên nhà tài trợ tại ven biển.', 2000000, 200),
('30000000-0000-4000-8000-000000000016', '20000000-0000-4000-8000-000000000008', 'Thư cảm ơn', 'Thư cảm ơn và báo cáo hành trình xe cứu thương.', 500000, 300),
('30000000-0000-4000-8000-000000000017', '20000000-0000-4000-8000-000000000008', 'Tên trên xe cứu thương', 'Tên nhà tài trợ được in trên thân xe cứu thương.', 5000000, 30),
('30000000-0000-4000-8000-000000000018', '20000000-0000-4000-8000-000000000009', 'Postcard thổ cẩm', 'Bộ postcard in hoa văn thổ cẩm do các hộ dệt làm.', 200000, 500),
('30000000-0000-4000-8000-000000000019', '20000000-0000-4000-8000-000000000009', 'Khăn thổ cẩm', 'Khăn thủ công từ hợp tác xã dệt thổ cẩm.', 1500000, 100),
('30000000-0000-4000-8000-000000000020', '20000000-0000-4000-8000-000000000010', 'Giỏ nông sản sạch', 'Giỏ nông sản từ mô hình do phụ nữ nông thôn sản xuất.', 300000, 200),
('30000000-0000-4000-8000-000000000021', '20000000-0000-4000-8000-000000000010', 'Gói nông sản 3 tháng', 'Nông sản sạch giao tận nhà trong 3 tháng.', 2000000, 50);

-- ============================================================
-- PLEDGES (34 cam kết — mỗi cặp dự án/nhà tài trợ là duy nhất)
--  - Dự án đang gây quỹ: committed (chưa thanh toán).
--  - Dự án đang nhận tiền: paid hoặc payment_due.
--  - Dự án thất bại/đã dừng: canceled, nhà tài trợ không cần thanh toán.
-- ============================================================
INSERT INTO pledges
(id, project_id, backer_id, reward_id, amount, is_anonymous, status,
 commitment_accepted_at, payment_due_at, paid_at, created_at)
VALUES
-- Dự án 1 — đang gây quỹ (342,5/500 triệu)
('40000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000004', NULL, 200000000, true, 'committed', now() - interval '45 days', NULL, NULL, now() - interval '45 days'),
('40000000-0000-4000-8000-000000000002', '20000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000003', '30000000-0000-4000-8000-000000000003', 100000000, false, 'committed', now() - interval '38 days', NULL, NULL, now() - interval '38 days'),
('40000000-0000-4000-8000-000000000003', '20000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000005', '30000000-0000-4000-8000-000000000002', 30000000, false, 'committed', now() - interval '20 days', NULL, NULL, now() - interval '20 days'),
('40000000-0000-4000-8000-000000000004', '20000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000002', '30000000-0000-4000-8000-000000000001', 10000000, false, 'committed', now() - interval '3 days', NULL, NULL, now() - interval '3 days'),
('40000000-0000-4000-8000-000000000005', '20000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000010', '30000000-0000-4000-8000-000000000001', 2500000, false, 'committed', now() - interval '1 day', NULL, NULL, now() - interval '1 day'),

-- Dự án 2 — đang gây quỹ (291/300 triệu)
('40000000-0000-4000-8000-000000000006', '20000000-0000-4000-8000-000000000002', '00000000-0000-4000-8000-000000000003', '30000000-0000-4000-8000-000000000006', 150000000, false, 'committed', now() - interval '70 days', NULL, NULL, now() - interval '70 days'),
('40000000-0000-4000-8000-000000000007', '20000000-0000-4000-8000-000000000002', '00000000-0000-4000-8000-000000000004', '30000000-0000-4000-8000-000000000006', 100000000, true, 'committed', now() - interval '55 days', NULL, NULL, now() - interval '55 days'),
('40000000-0000-4000-8000-000000000008', '20000000-0000-4000-8000-000000000002', '00000000-0000-4000-8000-000000000005', '30000000-0000-4000-8000-000000000005', 20000000, false, 'committed', now() - interval '30 days', NULL, NULL, now() - interval '30 days'),
-- Gộp hai cam kết cũ của cùng một nhà tài trợ (15 + 1 triệu) thành một cam kết 16 triệu.
('40000000-0000-4000-8000-000000000009', '20000000-0000-4000-8000-000000000002', '00000000-0000-4000-8000-000000000002', '30000000-0000-4000-8000-000000000004', 16000000, false, 'committed', now() - interval '12 days', NULL, NULL, now() - interval '12 days'),
('40000000-0000-4000-8000-000000000010', '20000000-0000-4000-8000-000000000002', '00000000-0000-4000-8000-000000000010', '30000000-0000-4000-8000-000000000004', 5000000, false, 'committed', now() - interval '8 days', NULL, NULL, now() - interval '8 days'),

-- Dự án 3 — đang nhận tiền (225/150 triệu = 150%)
('40000000-0000-4000-8000-000000000012', '20000000-0000-4000-8000-000000000003', '00000000-0000-4000-8000-000000000003', '30000000-0000-4000-8000-000000000008', 120000000, false, 'paid', now() - interval '120 days', CURRENT_DATE - 20, now() - interval '18 days', now() - interval '120 days'),
('40000000-0000-4000-8000-000000000013', '20000000-0000-4000-8000-000000000003', '00000000-0000-4000-8000-000000000004', '30000000-0000-4000-8000-000000000008', 60000000, false, 'payment_due', now() - interval '100 days', now() + interval '4 days', NULL, now() - interval '100 days'),
('40000000-0000-4000-8000-000000000014', '20000000-0000-4000-8000-000000000003', '00000000-0000-4000-8000-000000000005', '30000000-0000-4000-8000-000000000007', 30000000, false, 'payment_due', now() - interval '60 days', now() + interval '4 days', NULL, now() - interval '60 days'),
('40000000-0000-4000-8000-000000000015', '20000000-0000-4000-8000-000000000003', '00000000-0000-4000-8000-000000000002', '30000000-0000-4000-8000-000000000007', 15000000, false, 'paid', now() - interval '45 days', CURRENT_DATE - 20, now() - interval '17 days', now() - interval '45 days'),

-- Dự án 4 — thất bại: cam kết bị hủy, không cần thanh toán (70/200 triệu < 150%)
('40000000-0000-4000-8000-000000000016', '20000000-0000-4000-8000-000000000004', '00000000-0000-4000-8000-000000000002', '30000000-0000-4000-8000-000000000010', 30000000, false, 'canceled', now() - interval '150 days', NULL, NULL, now() - interval '150 days'),
('40000000-0000-4000-8000-000000000017', '20000000-0000-4000-8000-000000000004', '00000000-0000-4000-8000-000000000003', '30000000-0000-4000-8000-000000000010', 20000000, false, 'canceled', now() - interval '130 days', NULL, NULL, now() - interval '130 days'),
('40000000-0000-4000-8000-000000000018', '20000000-0000-4000-8000-000000000004', '00000000-0000-4000-8000-000000000005', '30000000-0000-4000-8000-000000000009', 10000000, false, 'canceled', now() - interval '110 days', NULL, NULL, now() - interval '110 days'),
('40000000-0000-4000-8000-000000000019', '20000000-0000-4000-8000-000000000004', '00000000-0000-4000-8000-000000000004', '30000000-0000-4000-8000-000000000009', 10000000, false, 'canceled', now() - interval '90 days', NULL, NULL, now() - interval '90 days'),

-- Dự án 6 — đang gây quỹ (120/250 triệu)
('40000000-0000-4000-8000-000000000020', '20000000-0000-4000-8000-000000000006', '00000000-0000-4000-8000-000000000002', '30000000-0000-4000-8000-000000000013', 60000000, false, 'committed', now() - interval '32 days', NULL, NULL, now() - interval '32 days'),
('40000000-0000-4000-8000-000000000021', '20000000-0000-4000-8000-000000000006', '00000000-0000-4000-8000-000000000004', '30000000-0000-4000-8000-000000000013', 40000000, false, 'committed', now() - interval '25 days', NULL, NULL, now() - interval '25 days'),
('40000000-0000-4000-8000-000000000022', '20000000-0000-4000-8000-000000000006', '00000000-0000-4000-8000-000000000003', '30000000-0000-4000-8000-000000000012', 15000000, false, 'committed', now() - interval '14 days', NULL, NULL, now() - interval '14 days'),
('40000000-0000-4000-8000-000000000023', '20000000-0000-4000-8000-000000000006', '00000000-0000-4000-8000-000000000005', '30000000-0000-4000-8000-000000000012', 5000000, false, 'committed', now() - interval '6 days', NULL, NULL, now() - interval '6 days'),

-- Dự án 7 — đang gây quỹ (210/400 triệu)
('40000000-0000-4000-8000-000000000024', '20000000-0000-4000-8000-000000000007', '00000000-0000-4000-8000-000000000005', '30000000-0000-4000-8000-000000000015', 100000000, false, 'committed', now() - interval '20 days', NULL, NULL, now() - interval '20 days'),
('40000000-0000-4000-8000-000000000025', '20000000-0000-4000-8000-000000000007', '00000000-0000-4000-8000-000000000002', '30000000-0000-4000-8000-000000000015', 60000000, false, 'committed', now() - interval '18 days', NULL, NULL, now() - interval '18 days'),
('40000000-0000-4000-8000-000000000026', '20000000-0000-4000-8000-000000000007', '00000000-0000-4000-8000-000000000003', '30000000-0000-4000-8000-000000000014', 30000000, false, 'committed', now() - interval '12 days', NULL, NULL, now() - interval '12 days'),
('40000000-0000-4000-8000-000000000027', '20000000-0000-4000-8000-000000000007', '00000000-0000-4000-8000-000000000004', '30000000-0000-4000-8000-000000000014', 20000000, false, 'committed', now() - interval '7 days', NULL, NULL, now() - interval '7 days'),

-- Dự án 8 — đang gây quỹ (350/800 triệu)
('40000000-0000-4000-8000-000000000028', '20000000-0000-4000-8000-000000000008', '00000000-0000-4000-8000-000000000003', NULL, 200000000, true, 'committed', now() - interval '5 days', NULL, NULL, now() - interval '5 days'),
('40000000-0000-4000-8000-000000000029', '20000000-0000-4000-8000-000000000008', '00000000-0000-4000-8000-000000000004', '30000000-0000-4000-8000-000000000017', 100000000, false, 'committed', now() - interval '15 days', NULL, NULL, now() - interval '15 days'),
('40000000-0000-4000-8000-000000000030', '20000000-0000-4000-8000-000000000008', '00000000-0000-4000-8000-000000000002', '30000000-0000-4000-8000-000000000016', 50000000, false, 'committed', now() - interval '9 days', NULL, NULL, now() - interval '9 days'),

-- Dự án 9 — đã giải ngân (180/120 triệu = 150%)
('40000000-0000-4000-8000-000000000031', '20000000-0000-4000-8000-000000000009', '00000000-0000-4000-8000-000000000003', '30000000-0000-4000-8000-000000000019', 100000000, false, 'paid', now() - interval '90 days', CURRENT_DATE - 15, now() - interval '13 days', now() - interval '90 days'),
('40000000-0000-4000-8000-000000000032', '20000000-0000-4000-8000-000000000009', '00000000-0000-4000-8000-000000000005', '30000000-0000-4000-8000-000000000019', 60000000, false, 'paid', now() - interval '70 days', CURRENT_DATE - 15, now() - interval '12 days', now() - interval '70 days'),
('40000000-0000-4000-8000-000000000033', '20000000-0000-4000-8000-000000000009', '00000000-0000-4000-8000-000000000002', '30000000-0000-4000-8000-000000000018', 20000000, false, 'paid', now() - interval '30 days', CURRENT_DATE - 15, now() - interval '12 days', now() - interval '30 days'),

-- Dự án 10 — đã dừng: cam kết bị hủy (45/350 triệu)
('40000000-0000-4000-8000-000000000034', '20000000-0000-4000-8000-000000000010', '00000000-0000-4000-8000-000000000002', '30000000-0000-4000-8000-000000000021', 25000000, false, 'canceled', now() - interval '95 days', NULL, NULL, now() - interval '95 days'),
('40000000-0000-4000-8000-000000000035', '20000000-0000-4000-8000-000000000010', '00000000-0000-4000-8000-000000000004', '30000000-0000-4000-8000-000000000020', 20000000, false, 'canceled', now() - interval '90 days', NULL, NULL, now() - interval '90 days');

-- ============================================================
-- TRANSACTIONS
--  Chỉ cam kết đã thanh toán mới sinh giao dịch payment.
-- ============================================================
INSERT INTO transactions
(pledge_id, project_id, type, amount, method, gateway_ref, status, created_at, processed_at)
SELECT p.id, p.project_id, 'payment', p.amount, 'VNPay',
       'VNP-' || replace(upper(p.id::text), '-', ''), 'success',
       coalesce(p.paid_at, p.created_at), coalesce(p.paid_at, p.created_at)
  FROM pledges p
 WHERE p.status = 'paid';

-- Giải ngân dự án 9 (đã thu đủ 180 triệu và được admin duyệt).
INSERT INTO transactions (id, pledge_id, project_id, type, amount, method, gateway_ref, status, created_at) VALUES
('50000000-0000-4000-8000-000000000101', NULL, '20000000-0000-4000-8000-000000000009', 'payout', 180000000, 'bank_transfer', 'PAYOUT-P9-01', 'success', now() - interval '10 days');

-- Người duyệt + thời điểm giải ngân của giao dịch mẫu.
UPDATE transactions
   SET processed_by = '00000000-0000-4000-8000-000000000001',
       processed_at = created_at
 WHERE type = 'payout' AND status = 'success';

-- ============================================================
-- PROJECT UPDATES
-- ============================================================
INSERT INTO project_updates (id, project_id, author_id, title, content, created_at) VALUES
('60000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000006', 'Đã dọn 3km đầu tiên', '120 tình nguyện viên đã thu gom 4 tấn rác. Cảm ơn các nhà tài trợ!', now() - interval '20 days'),
('60000000-0000-4000-8000-000000000002', '20000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000010', 'Lắp 5 lưới chắn rác', 'Hoàn thành lắp đặt tại 5 cửa kênh, giảm 60% rác trôi.', now() - interval '6 days'),
('60000000-0000-4000-8000-000000000003', '20000000-0000-4000-8000-000000000002', '00000000-0000-4000-8000-000000000007', 'Đã trao 120 suất học bổng đầu tiên', 'Danh sách 120 em đã được xác nhận tại 3 huyện. 80 suất còn lại sẽ trao trong tháng tới.', now() - interval '10 days'),
('60000000-0000-4000-8000-000000000004', '20000000-0000-4000-8000-000000000003', '00000000-0000-4000-8000-000000000008', 'Hoàn tất lắp 10 máy lọc nước', 'Tất cả 10 trạm y tế đã có nước sạch. Báo cáo nghiệm thu đã được công khai.', now() - interval '30 days'),
('60000000-0000-4000-8000-000000000005', '20000000-0000-4000-8000-000000000006', '00000000-0000-4000-8000-000000000007', 'Khởi công thư viện đầu tiên', 'Thư viện tại xã Mường Lát đã khởi công, dự kiến hoàn thành trong 6 tuần.', now() - interval '8 days'),
('60000000-0000-4000-8000-000000000006', '20000000-0000-4000-8000-000000000007', '00000000-0000-4000-8000-000000000006', 'Ươm 4.000 cây giống', 'Vườn ươm đã nhận 4.000 cây bản địa, chuẩn bị trồng đợt đầu vào cuối tháng.', now() - interval '12 days'),
('60000000-0000-4000-8000-000000000007', '20000000-0000-4000-8000-000000000008', '00000000-0000-4000-8000-000000000008', 'Đã đặt cọc xe cứu thương', 'Hợp đồng đặt cọc xe đã ký, dự kiến bàn giao sau 45 ngày.', now() - interval '5 days'),
('60000000-0000-4000-8000-000000000008', '20000000-0000-4000-8000-000000000009', '00000000-0000-4000-8000-000000000007', 'Bàn giao 30 khung dệt mới', '30 hộ dệt đã nhận khung dệt mới và tham gia lớp truyền nghề đầu tiên.', now() - interval '25 days');

-- ============================================================
-- COMMENTS
-- ============================================================
INSERT INTO comments (id, project_id, user_id, parent_comment_id, content, created_at) VALUES
('70000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000002', NULL, 'Dự án có báo cáo tài chính công khai không?', now() - interval '9 days'),
('70000000-0000-4000-8000-000000000002', '20000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000010', '70000000-0000-4000-8000-000000000001', 'Có bạn nhé, sao kê cập nhật mỗi tuần ở tab Cập nhật ạ.', now() - interval '9 days'),
('70000000-0000-4000-8000-000000000003', '20000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000003', NULL, 'Mình muốn tham gia ngày dọn sông, đăng ký ở đâu?', now() - interval '4 days'),
('70000000-0000-4000-8000-000000000004', '20000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000006', '70000000-0000-4000-8000-000000000003', 'Bạn để lại email, ban tổ chức sẽ liên hệ ạ.', now() - interval '3 days'),
('70000000-0000-4000-8000-000000000005', '20000000-0000-4000-8000-000000000002', '00000000-0000-4000-8000-000000000004', NULL, 'Học bổng có ưu tiên nữ sinh không?', now() - interval '6 days'),
('70000000-0000-4000-8000-000000000006', '20000000-0000-4000-8000-000000000002', '00000000-0000-4000-8000-000000000007', '70000000-0000-4000-8000-000000000005', 'Có, 60% suất dành cho nữ sinh dân tộc thiểu số.', now() - interval '5 days'),
('70000000-0000-4000-8000-000000000007', '20000000-0000-4000-8000-000000000006', '00000000-0000-4000-8000-000000000005', NULL, 'Thư viện đã có sách tiếng Anh chưa?', now() - interval '2 days'),
('70000000-0000-4000-8000-000000000008', '20000000-0000-4000-8000-000000000008', '00000000-0000-4000-8000-000000000003', NULL, 'Xe cứu thương đã về đảo chưa?', now() - interval '1 day');

-- ============================================================
-- FOLLOWS
-- ============================================================
INSERT INTO follows (user_id, project_id, created_at) VALUES
('00000000-0000-4000-8000-000000000002', '20000000-0000-4000-8000-000000000001', now() - interval '50 days'),
('00000000-0000-4000-8000-000000000002', '20000000-0000-4000-8000-000000000002', now() - interval '40 days'),
('00000000-0000-4000-8000-000000000002', '20000000-0000-4000-8000-000000000006', now() - interval '20 days'),
('00000000-0000-4000-8000-000000000003', '20000000-0000-4000-8000-000000000003', now() - interval '80 days'),
('00000000-0000-4000-8000-000000000003', '20000000-0000-4000-8000-000000000009', now() - interval '60 days'),
('00000000-0000-4000-8000-000000000004', '20000000-0000-4000-8000-000000000001', now() - interval '30 days'),
('00000000-0000-4000-8000-000000000005', '20000000-0000-4000-8000-000000000007', now() - interval '10 days'),
('00000000-0000-4000-8000-000000000010', '20000000-0000-4000-8000-000000000001', now() - interval '45 days');

-- ============================================================
-- USER INTERESTS
-- ============================================================
INSERT INTO user_interests (user_id, category_id, weight) VALUES
('00000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000002', 0.900),
('00000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000001', 0.700),
('00000000-0000-4000-8000-000000000003', '10000000-0000-4000-8000-000000000003', 0.850),
('00000000-0000-4000-8000-000000000003', '10000000-0000-4000-8000-000000000005', 0.600),
('00000000-0000-4000-8000-000000000004', '10000000-0000-4000-8000-000000000001', 0.900),
('00000000-0000-4000-8000-000000000004', '10000000-0000-4000-8000-000000000002', 0.700),
('00000000-0000-4000-8000-000000000005', '10000000-0000-4000-8000-000000000002', 0.800),
('00000000-0000-4000-8000-000000000005', '10000000-0000-4000-8000-000000000003', 0.500),
('00000000-0000-4000-8000-000000000010', '10000000-0000-4000-8000-000000000002', 0.750),
('00000000-0000-4000-8000-000000000006', '10000000-0000-4000-8000-000000000002', 1.000),
('00000000-0000-4000-8000-000000000007', '10000000-0000-4000-8000-000000000001', 1.000),
('00000000-0000-4000-8000-000000000008', '10000000-0000-4000-8000-000000000003', 1.000);

-- ============================================================
-- AI RECOMMENDATIONS
-- ============================================================
INSERT INTO ai_recommendations (user_id, project_id, score, generated_at) VALUES
('00000000-0000-4000-8000-000000000002', '20000000-0000-4000-8000-000000000001', 0.940, now()),
('00000000-0000-4000-8000-000000000002', '20000000-0000-4000-8000-000000000002', 0.880, now()),
('00000000-0000-4000-8000-000000000002', '20000000-0000-4000-8000-000000000006', 0.810, now()),
('00000000-0000-4000-8000-000000000003', '20000000-0000-4000-8000-000000000003', 0.900, now()),
('00000000-0000-4000-8000-000000000003', '20000000-0000-4000-8000-000000000009', 0.860, now()),
('00000000-0000-4000-8000-000000000004', '20000000-0000-4000-8000-000000000002', 0.920, now()),
('00000000-0000-4000-8000-000000000004', '20000000-0000-4000-8000-000000000006', 0.840, now()),
('00000000-0000-4000-8000-000000000005', '20000000-0000-4000-8000-000000000007', 0.890, now()),
('00000000-0000-4000-8000-000000000005', '20000000-0000-4000-8000-000000000001', 0.800, now()),
('00000000-0000-4000-8000-000000000010', '20000000-0000-4000-8000-000000000001', 0.900, now());

-- ============================================================
-- AI PREDICTIONS
-- ============================================================
INSERT INTO ai_predictions (project_id, success_probability, model_version, features_snapshot, predicted_at) VALUES
('20000000-0000-4000-8000-000000000001', 78, 'v2.3', '{"category":"Môi trường","goal":500000000,"rewards":3,"backers":5}', now() - interval '1 day'),
('20000000-0000-4000-8000-000000000002', 91, 'v2.3', '{"category":"Giáo dục","goal":300000000,"rewards":3,"backers":6}', now() - interval '1 day'),
('20000000-0000-4000-8000-000000000003', 88, 'v2.3', '{"category":"Y tế","goal":150000000,"rewards":2,"backers":4}', now() - interval '2 days'),
('20000000-0000-4000-8000-000000000004', 34, 'v2.3', '{"category":"Văn hoá","goal":200000000,"rewards":2,"backers":4}', now() - interval '2 days'),
('20000000-0000-4000-8000-000000000005', 18, 'v2.3', '{"category":"Khởi nghiệp","goal":1000000000,"rewards":1,"backers":0}', now() - interval '1 day'),
('20000000-0000-4000-8000-000000000006', 84, 'v2.3', '{"category":"Giáo dục","goal":250000000,"rewards":2,"backers":4}', now() - interval '1 day'),
('20000000-0000-4000-8000-000000000007', 80, 'v2.3', '{"category":"Môi trường","goal":400000000,"rewards":2,"backers":4}', now() - interval '1 day'),
('20000000-0000-4000-8000-000000000008', 73, 'v2.3', '{"category":"Y tế","goal":800000000,"rewards":2,"backers":3}', now() - interval '1 day'),
('20000000-0000-4000-8000-000000000009', 89, 'v2.3', '{"category":"Văn hoá","goal":120000000,"rewards":2,"backers":3}', now() - interval '2 days'),
('20000000-0000-4000-8000-000000000010', 55, 'v2.3', '{"category":"Khởi nghiệp","goal":350000000,"rewards":2,"backers":2}', now() - interval '2 days');

-- ============================================================
-- FRAUD FLAGS
-- ============================================================
INSERT INTO fraud_flags
(id, entity_type, entity_id, risk_score, reason, flagged_at, review_status, reviewed_by, reviewed_at)
VALUES
('80000000-0000-4000-8000-000000000001', 'project', '20000000-0000-4000-8000-000000000005', 93, 'Mô tả cam kết lợi nhuận 50%/tháng bất thường, thiếu giấy tờ pháp lý, chủ dự án có điểm tín nhiệm 45 (dưới ngưỡng an toàn).', now() - interval '2 days', 'pending', NULL, NULL),
('80000000-0000-4000-8000-000000000002', 'pledge', '40000000-0000-4000-8000-000000000028', 81, 'Cam kết 200 triệu đồng ẩn danh, cao bất thường so với lịch sử tài trợ và trùng IP với tài khoản khác.', now() - interval '1 day', 'pending', NULL, NULL),
('80000000-0000-4000-8000-000000000003', 'user', '00000000-0000-4000-8000-000000000009', 88, 'Tạo nhiều dự án trong 24 giờ, nhiều tài khoản dùng chung IP. Gian lận đã được xác nhận, tài khoản bị khóa.', now() - interval '3 days', 'confirmed', '00000000-0000-4000-8000-000000000001', now() - interval '2 days');

-- ============================================================
-- REPORTS
-- ============================================================
INSERT INTO reports (id, project_id, reporter_id, reason, status, created_at) VALUES
('90000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000005', '00000000-0000-4000-8000-000000000002', 'Nội dung cam kết lợi nhuận bất thường, nghi lừa đảo.', 'open', now() - interval '2 days'),
('90000000-0000-4000-8000-000000000002', '20000000-0000-4000-8000-000000000010', '00000000-0000-4000-8000-000000000003', 'Dự án đã dừng nhưng chưa thấy thông báo hủy cam kết cho nhà tài trợ.', 'reviewed', now() - interval '5 days');

-- ============================================================
-- NOTIFICATIONS
-- ============================================================
INSERT INTO notifications (id, user_id, type, content, link, is_read, created_at) VALUES
('a0000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000002', 'pledge', 'Đã ghi nhận cam kết 10.000.000đ cho “Hồi sinh sông quê”. Bạn chỉ thanh toán sau khi dự án thành công.', '/du-an/20000000-0000-4000-8000-000000000001', false, now() - interval '3 days'),
('a0000000-0000-4000-8000-000000000002', '00000000-0000-4000-8000-000000000002', 'ai', 'AI gợi ý: “Học bổng vùng cao 2026” phù hợp 88% với bạn.', '/du-an/20000000-0000-4000-8000-000000000002', false, now() - interval '2 days'),
('a0000000-0000-4000-8000-000000000003', '00000000-0000-4000-8000-000000000002', 'project', 'Dự án “Lễ hội làng nghề” chưa đạt 150% mục tiêu. Cam kết 30.000.000đ đã được hủy, bạn không cần thanh toán.', '/du-an/20000000-0000-4000-8000-000000000004', true, now() - interval '40 days'),
('a0000000-0000-4000-8000-000000000004', '00000000-0000-4000-8000-000000000002', 'comment', 'Chủ dự án đã trả lời bình luận của bạn tại “Hồi sinh sông quê”.', '/du-an/20000000-0000-4000-8000-000000000001', false, now() - interval '3 days'),
('a0000000-0000-4000-8000-000000000005', '00000000-0000-4000-8000-000000000008', 'project', 'Dự án “Máy lọc nước cho trạm y tế xã” đã thành công với 225.000.000đ cam kết và đang nhận tiền trong 5 ngày.', '/quan-ly/20000000-0000-4000-8000-000000000003', false, now() - interval '1 day'),
('a0000000-0000-4000-8000-000000000006', '00000000-0000-4000-8000-000000000006', 'comment', 'Có bình luận mới trong dự án “Hồi sinh sông quê”.', '/du-an/20000000-0000-4000-8000-000000000001', false, now() - interval '4 days'),
('a0000000-0000-4000-8000-000000000007', '00000000-0000-4000-8000-000000000001', 'fraud', 'AI phát hiện dự án có rủi ro gian lận 93% cần xác minh.', '/admin/gian-lan', false, now() - interval '2 days'),
('a0000000-0000-4000-8000-000000000008', '00000000-0000-4000-8000-000000000001', 'project', 'Dự án “App gọi vốn siêu lợi nhuận” đang chờ duyệt.', '/admin/duyet-du-an', false, now() - interval '3 days'),
('a0000000-0000-4000-8000-000000000009', '00000000-0000-4000-8000-000000000001', 'report', 'Có báo cáo vi phạm mới từ người dùng.', '/admin/gian-lan', false, now() - interval '2 days'),
('a0000000-0000-4000-8000-000000000010', '00000000-0000-4000-8000-000000000010', 'invite', 'Bạn được mời làm cộng tác viên cho dự án “Thư viện sách cho trẻ em miền núi”.', '/du-an-cua-toi', false, now() - interval '2 days'),
('a0000000-0000-4000-8000-000000000011', '00000000-0000-4000-8000-000000000007', 'ai', 'AI dự đoán “Học bổng vùng cao 2026” có 91% khả năng thành công.', '/quan-ly/20000000-0000-4000-8000-000000000002', true, now() - interval '6 days');

COMMIT;
