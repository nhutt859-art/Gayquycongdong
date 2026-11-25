-- ============================================================
--  MIGRATION: cam kết tài trợ một lần cho mỗi dự án
--             + thanh toán sau khi dự án thành công
--  Chạy: npm run db:migrate-commitment
--  An toàn để chạy nhiều lần (idempotent).
-- ============================================================

-- PostgreSQL không cho dùng giá trị enum mới trong cùng transaction vừa thêm.
BEGIN;
ALTER TYPE project_status ADD VALUE IF NOT EXISTS 'payment_collection';
COMMIT;

BEGIN;

-- ============================================================
-- 1. Dấu vết IP phục vụ phát hiện gian lận
-- ============================================================
ALTER TABLE users
  ADD COLUMN IF NOT EXISTS signup_ip     INET,
  ADD COLUMN IF NOT EXISTS last_login_ip INET;

CREATE INDEX IF NOT EXISTS users_signup_ip_idx
  ON users (signup_ip) WHERE signup_ip IS NOT NULL;
CREATE INDEX IF NOT EXISTS users_last_login_ip_idx
  ON users (last_login_ip) WHERE last_login_ip IS NOT NULL;

-- ============================================================
-- 2. Mã dự án ngắn in trong QR/nội dung thanh toán
-- ============================================================
CREATE SEQUENCE IF NOT EXISTS project_code_seq START 1;
CREATE OR REPLACE FUNCTION next_project_code() RETURNS text AS $$
  SELECT 'DA-' || to_char(now(), 'YYYY') || '-' || lpad(nextval('project_code_seq')::text, 4, '0');
$$ LANGUAGE sql;

ALTER TABLE projects ADD COLUMN IF NOT EXISTS project_code VARCHAR(24);
UPDATE projects SET project_code = next_project_code() WHERE project_code IS NULL;
ALTER TABLE projects ALTER COLUMN project_code SET DEFAULT next_project_code();
ALTER TABLE projects ALTER COLUMN project_code SET NOT NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
      FROM pg_index i
      JOIN pg_attribute a
        ON a.attrelid = i.indrelid
       AND a.attnum = ANY (i.indkey)
     WHERE i.indrelid = 'projects'::regclass
       AND i.indisunique
       AND i.indnatts = 1
       AND a.attname = 'project_code'
  ) THEN
    CREATE UNIQUE INDEX projects_project_code_uidx ON projects (project_code);
  END IF;
END $$;

-- ============================================================
-- 3. Cột tổng hợp cam kết / đã thanh toán của dự án
-- ============================================================
ALTER TABLE projects
  ADD COLUMN IF NOT EXISTS committed_amount NUMERIC(14,0) NOT NULL DEFAULT 0
    CHECK (committed_amount >= 0),
  ADD COLUMN IF NOT EXISTS paid_amount NUMERIC(14,0) NOT NULL DEFAULT 0
    CHECK (paid_amount >= 0),
  ADD COLUMN IF NOT EXISTS success_threshold_percent NUMERIC(5,2) NOT NULL DEFAULT 150
    CHECK (success_threshold_percent BETWEEN 100 AND 500),
  ADD COLUMN IF NOT EXISTS payment_deadline TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS payment_notified_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS settled_at TIMESTAMPTZ;

-- ============================================================
-- 4. Cột cam kết / thanh toán của pledge
-- ============================================================
ALTER TABLE pledges
  ADD COLUMN IF NOT EXISTS commitment_accepted_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS payment_due_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS reminded_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS paid_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS defaulted_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS ip_address INET;

-- ============================================================
-- 5. Gộp các pledge trùng (project_id, backer_id) trước khi tạo unique index.
--    Giữ lại pledge sớm nhất, cộng dồn số tiền và chuyển giao dịch sang pledge giữ lại.
-- ============================================================
CREATE TEMP TABLE _pledge_merge ON COMMIT DROP AS
WITH ranked AS (
  SELECT id, project_id, backer_id, amount, status, created_at,
         row_number() OVER w AS rn,
         first_value(id) OVER w AS keep_id,
         sum(amount) OVER (PARTITION BY project_id, backer_id) AS group_total
    FROM pledges
  WINDOW w AS (PARTITION BY project_id, backer_id ORDER BY created_at, id)
)
SELECT * FROM ranked;

UPDATE transactions t
   SET pledge_id = m.keep_id
  FROM _pledge_merge m
 WHERE t.pledge_id = m.id
   AND m.rn > 1;

UPDATE pledges p
   SET amount = g.group_total,
       status = g.merged_status,
       commitment_accepted_at = COALESCE(p.commitment_accepted_at, p.created_at)
  FROM (
    SELECT keep_id,
           max(group_total) AS group_total,
           CASE
             WHEN bool_or(status = 'paid')        THEN 'paid'::pledge_status
             WHEN bool_or(status = 'payment_due') THEN 'payment_due'::pledge_status
             WHEN bool_or(status = 'committed')   THEN 'committed'::pledge_status
             WHEN bool_or(status = 'defaulted')   THEN 'defaulted'::pledge_status
             WHEN bool_or(status = 'refunded')    THEN 'refunded'::pledge_status
             WHEN bool_or(status = 'canceled')    THEN 'canceled'::pledge_status
             ELSE 'failed'::pledge_status
           END AS merged_status
      FROM _pledge_merge
     GROUP BY keep_id
  ) g
 WHERE p.id = g.keep_id;

DELETE FROM pledges p
 USING _pledge_merge m
 WHERE p.id = m.id
   AND m.rn > 1;

CREATE UNIQUE INDEX IF NOT EXISTS pledges_project_backer_uidx
  ON pledges (project_id, backer_id);

-- ============================================================
-- 6. Chuẩn hoá trạng thái pledge cũ sang mô hình cam kết
-- ============================================================
UPDATE pledges
   SET commitment_accepted_at = COALESCE(commitment_accepted_at, created_at)
 WHERE commitment_accepted_at IS NULL;

-- Pledge đã thanh toán: lấy mốc từ giao dịch thành công.
UPDATE pledges pl
   SET paid_at = COALESCE(
         (SELECT max(COALESCE(t.processed_at, t.created_at))
            FROM transactions t
           WHERE t.pledge_id = pl.id
             AND t.type = 'payment'
             AND t.status = 'success'),
         pl.paid_at,
         pl.created_at
       )
 WHERE pl.status = 'paid'
   AND pl.paid_at IS NULL;

-- pending/failed cũ:
--   - dự án thất bại/đã dừng  -> canceled (không cần thanh toán)
--   - đã có giao dịch thành công -> paid
--   - dự án đã thành công/đang nhận tiền -> payment_due
--   - dự án còn gây quỹ -> committed
UPDATE pledges pl
   SET status = CASE
         WHEN p.status IN ('failed', 'canceled') THEN 'canceled'::pledge_status
         WHEN EXISTS (
           SELECT 1 FROM transactions t
            WHERE t.pledge_id = pl.id
              AND t.type = 'payment'
              AND t.status = 'success'
         ) THEN 'paid'::pledge_status
         WHEN p.status IN ('successful', 'payment_collection', 'awaiting_disbursement', 'disbursed')
           THEN 'payment_due'::pledge_status
         ELSE 'committed'::pledge_status
       END
  FROM projects p
 WHERE p.id = pl.project_id
   AND pl.status IN ('pending', 'failed');

UPDATE pledges pl
   SET paid_at = COALESCE(
         (SELECT max(COALESCE(t.processed_at, t.created_at))
            FROM transactions t
           WHERE t.pledge_id = pl.id
             AND t.type = 'payment'
             AND t.status = 'success'),
         pl.created_at
       )
 WHERE pl.status = 'paid'
   AND pl.paid_at IS NULL;

UPDATE pledges pl
   SET payment_due_at = COALESCE(pl.payment_due_at, p.payment_deadline, now() + interval '5 days')
  FROM projects p
 WHERE p.id = pl.project_id
   AND pl.status = 'payment_due'
   AND pl.payment_due_at IS NULL;

-- ============================================================
-- 7. Chuyển trạng thái dự án cũ sang mô hình mới
--    successful + đã có giải ngân thành công -> disbursed
--    successful còn lại                     -> awaiting_disbursement
-- ============================================================
UPDATE projects p
   SET status = 'disbursed',
       completed_at = COALESCE(p.completed_at, p.updated_at, now()),
       settled_at = COALESCE(p.settled_at, p.completed_at, p.updated_at, now()),
       updated_at = now()
 WHERE p.status = 'successful'
   AND EXISTS (
     SELECT 1 FROM transactions t
      WHERE t.project_id = p.id
        AND t.type = 'payout'
        AND t.status = 'success'
   );

UPDATE projects
   SET status = 'awaiting_disbursement',
       completed_at = COALESCE(completed_at, updated_at, now()),
       settled_at = COALESCE(settled_at, completed_at, updated_at, now()),
       updated_at = now()
 WHERE status = 'successful';

UPDATE projects
   SET completed_at = COALESCE(completed_at, updated_at, now()),
       settled_at = COALESCE(settled_at, completed_at, updated_at, now()),
       payment_deadline = COALESCE(payment_deadline, completed_at, updated_at, now()),
       payment_notified_at = COALESCE(payment_notified_at, completed_at, updated_at, now())
 WHERE status IN ('payment_collection', 'awaiting_disbursement', 'disbursed')
   AND (completed_at IS NULL OR settled_at IS NULL OR payment_deadline IS NULL);

UPDATE projects
   SET completed_at = COALESCE(completed_at, updated_at, now()),
       settled_at = COALESCE(settled_at, completed_at, updated_at, now())
 WHERE status IN ('failed', 'canceled')
   AND (completed_at IS NULL OR settled_at IS NULL);

-- ============================================================
-- 8. Tổng hợp lại tiền cam kết / đã trả cho từng dự án
-- ============================================================
UPDATE projects p
   SET committed_amount = COALESCE((
         SELECT sum(pl.amount) FROM pledges pl
          WHERE pl.project_id = p.id
            AND pl.status NOT IN ('failed', 'refunded')
       ), 0),
       current_amount = COALESCE((
         SELECT sum(pl.amount) FROM pledges pl
          WHERE pl.project_id = p.id
            AND pl.status NOT IN ('failed', 'refunded')
       ), 0),
       paid_amount = COALESCE((
         SELECT sum(pl.amount) FROM pledges pl
          WHERE pl.project_id = p.id
            AND pl.status = 'paid'
       ), 0);

-- ============================================================
-- 9. Bảo đảm dự án “Chờ giải ngân” có yêu cầu giải ngân theo tiền thực nhận
-- ============================================================
INSERT INTO transactions (project_id, type, amount, method, gateway_ref, status)
SELECT p.id, 'payout', p.paid_amount - COALESCE(req.total, 0),
       'bank_transfer', 'PAYOUT-MIG-' || replace(p.id::text, '-', ''), 'pending'
  FROM projects p
  LEFT JOIN (
    SELECT project_id, sum(amount) AS total
      FROM transactions
     WHERE type = 'payout'
       AND status IN ('pending', 'success')
     GROUP BY project_id
  ) req ON req.project_id = p.id
 WHERE p.status = 'awaiting_disbursement'
   AND p.paid_amount - COALESCE(req.total, 0) > 0;

-- ============================================================
-- 10. Dọn lý do tín nhiệm không còn thuộc mô hình mới
-- ============================================================
DELETE FROM trust_events
 WHERE reason NOT IN (
   'email_verified',
   'profile_completed',
   'kyc_verified',
   'pledge_paid',
   'payment_late',
   'report_violation',
   'fraud_confirmed',
   'admin_adjustment'
 );

CREATE INDEX IF NOT EXISTS projects_payment_deadline_idx
  ON projects (status, payment_deadline);
CREATE INDEX IF NOT EXISTS pledges_payment_due_idx
  ON pledges (status, payment_due_at);

COMMIT;
