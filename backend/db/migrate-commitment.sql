-- ============================================================
--  MIGRATION: cam kết tài trợ một lần cho mỗi dự án
--             + thanh toán sau khi dự án thành công
--  Chạy: npm run db:migrate-commitment
--  An toàn để chạy nhiều lần (idempotent).
-- ============================================================

-- PostgreSQL không cho dùng giá trị enum mới trong cùng transaction vừa thêm.
BEGIN;
ALTER TYPE project_status ADD VALUE IF NOT EXISTS 'payment_collection';
ALTER TYPE pledge_status  ADD VALUE IF NOT EXISTS 'committed';
ALTER TYPE pledge_status  ADD VALUE IF NOT EXISTS 'payment_due';
ALTER TYPE pledge_status  ADD VALUE IF NOT EXISTS 'defaulted';
ALTER TYPE pledge_status  ADD VALUE IF NOT EXISTS 'canceled';
COMMIT;

BEGIN;

-- ============================================================
-- 1. Dấu vết IP phục vụ phát hiện gian lận
-- ============================================================
ALTER TABLE users
  ADD COLUMN IF NOT EXISTS signup_ip     INET,
  ADD COLUMN IF NOT EXISTS last_login_ip INET,
  ADD COLUMN IF NOT EXISTS suspicious_flag       BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS suspicious_reason     TEXT,
  ADD COLUMN IF NOT EXISTS suspicious_count      INTEGER NOT NULL DEFAULT 0
    CHECK (suspicious_count >= 0),
  ADD COLUMN IF NOT EXISTS suspicious_flagged_at TIMESTAMPTZ;

-- Điểm tín nhiệm nền của mô hình mới là 0, không còn mặc định 60.
ALTER TABLE users ALTER COLUMN trust_score SET DEFAULT 0;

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
--    Giữ lại pledge sớm nhất; chỉ cộng tiền thực sự đã trả (hoặc cam kết còn
--    hiệu lực) để không thổi phồng paid_amount bằng các pledge failed/refunded.
-- ============================================================
CREATE TEMP TABLE _pledge_merge ON COMMIT DROP AS
WITH ranked AS (
  SELECT id, project_id, backer_id, amount, status, created_at,
         row_number() OVER w AS rn,
         first_value(id) OVER w AS keep_id
    FROM pledges
  WINDOW w AS (PARTITION BY project_id, backer_id ORDER BY created_at, id)
), totals AS (
  SELECT project_id, backer_id,
         SUM(amount) FILTER (WHERE status = 'paid')     AS paid_total,
         SUM(amount) FILTER (WHERE status = 'pending')  AS pending_total,
         SUM(amount) FILTER (WHERE status = 'refunded') AS refunded_total,
         SUM(amount) FILTER (WHERE status = 'failed')   AS failed_total,
         COUNT(*)                                       AS pledge_count
    FROM ranked
   GROUP BY project_id, backer_id
)
SELECT r.*, t.paid_total, t.pending_total, t.refunded_total, t.failed_total,
       t.pledge_count
  FROM ranked r
  JOIN totals t USING (project_id, backer_id);

-- Chuyển mọi giao dịch sang pledge giữ lại trước khi xóa bản ghi trùng.
UPDATE transactions t
   SET pledge_id = m.keep_id
  FROM _pledge_merge m
 WHERE t.pledge_id = m.id
   AND m.rn > 1;

UPDATE pledges p
   SET amount = g.merged_amount,
       status = g.merged_status,
       commitment_accepted_at = COALESCE(p.commitment_accepted_at, p.created_at),
       updated_at = now()
  FROM (
    SELECT keep_id,
           CASE
             WHEN MAX(paid_total) > 0     THEN MAX(paid_total)
             WHEN MAX(pending_total) > 0  THEN MAX(pending_total)
             WHEN MAX(refunded_total) > 0 THEN MAX(refunded_total)
             ELSE MAX(failed_total)
           END AS merged_amount,
           CASE
             WHEN MAX(paid_total) > 0     THEN 'paid'::pledge_status
             WHEN MAX(pending_total) > 0  THEN 'pending'::pledge_status
             WHEN MAX(refunded_total) > 0 THEN 'refunded'::pledge_status
             ELSE 'failed'::pledge_status
           END AS merged_status
      FROM _pledge_merge
     WHERE rn = 1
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
--   - đã có giao dịch thành công -> paid
--   - dự án thất bại/đã dừng  -> canceled (không cần thanh toán)
--   - payment cũ thất bại     -> failed (không biến thành cam kết mới)
--   - dự án đã thành công/đang nhận tiền -> payment_due
--   - dự án còn gây quỹ -> committed
UPDATE pledges pl
   SET status = CASE
         WHEN EXISTS (
           SELECT 1 FROM transactions t
            WHERE t.pledge_id = pl.id
              AND t.type = 'payment'
              AND t.status = 'success'
         ) THEN 'paid'::pledge_status
         WHEN p.status IN ('failed', 'canceled') THEN 'canceled'::pledge_status
         WHEN pl.status = 'failed' THEN 'failed'::pledge_status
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
-- 8b. Không để yêu cầu giải ngân vượt quá tiền thực nhận
--     Dữ liệu cũ có thể đã tạo payout lớn hơn paid_amount; cắt phần vượt
--     và đánh dấu failed thay vì để admin duyệt một khoản không có tiền.
-- ============================================================
WITH totals AS (
  SELECT p.id AS project_id,
         p.paid_amount,
         COALESCE(SUM(t.amount) FILTER (WHERE t.status = 'success'), 0) AS success_total
    FROM projects p
    LEFT JOIN transactions t
      ON t.project_id = p.id AND t.type = 'payout'
   GROUP BY p.id
), pending AS (
  SELECT t.id, t.amount,
         totals.paid_amount - totals.success_total AS remaining,
         COALESCE(SUM(t.amount) OVER (
           PARTITION BY t.project_id
           ORDER BY t.created_at, t.id
           ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING
         ), 0) AS prior_pending
    FROM transactions t
    JOIN totals ON totals.project_id = t.project_id
   WHERE t.type = 'payout' AND t.status = 'pending'
)
UPDATE transactions t
   SET status = CASE
         WHEN p.prior_pending >= p.remaining THEN 'failed'::transaction_status
         ELSE t.status
       END,
       amount = CASE
         WHEN p.prior_pending >= p.remaining THEN t.amount
         WHEN p.prior_pending + t.amount > p.remaining THEN p.remaining - p.prior_pending
         ELSE t.amount
       END
  FROM pending p
 WHERE t.id = p.id
   AND (p.prior_pending >= p.remaining OR p.prior_pending + t.amount > p.remaining);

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
-- Email xác thực cộng 60 điểm nên biên độ cũ ±50 phải được nới thành ±100.
ALTER TABLE trust_events DROP CONSTRAINT IF EXISTS trust_events_delta_check;
ALTER TABLE trust_events ADD CONSTRAINT trust_events_delta_check
  CHECK (delta BETWEEN -100 AND 100 AND delta <> 0);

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

-- Các pledge bị gộp/xóa không còn tồn tại: dọn sự kiện pledge_paid mồ côi.
DELETE FROM trust_events e
 WHERE e.reason = 'pledge_paid'
   AND NOT EXISTS (
     SELECT 1 FROM pledges pl
      WHERE pl.id::text = e.reference_id
        AND pl.status = 'paid'
   );

-- Mô hình mới chỉ cộng 0,5 điểm cho mỗi khoản đã thanh toán (tối đa 10/tháng).
UPDATE trust_events
   SET delta = 0.5
 WHERE reason = 'pledge_paid'
   AND delta <> 0.5;

CREATE INDEX IF NOT EXISTS projects_payment_deadline_idx
  ON projects (status, payment_deadline);
CREATE INDEX IF NOT EXISTS pledges_payment_due_idx
  ON pledges (status, payment_due_at);
CREATE INDEX IF NOT EXISTS trust_events_month_idx
  ON trust_events (user_id, reason, created_at DESC);

-- ============================================================
-- 11. Trigger duy trì tổng cam kết/đã trả theo mô hình mới
-- ============================================================
CREATE OR REPLACE FUNCTION refresh_pledge_aggregates() RETURNS TRIGGER AS $$
BEGIN
  UPDATE projects p
     SET committed_amount = COALESCE((
           SELECT SUM(pl.amount)
             FROM pledges pl
            WHERE pl.project_id = p.id
              AND pl.status NOT IN ('failed', 'refunded')
         ), 0),
         current_amount = COALESCE((
           SELECT SUM(pl.amount)
             FROM pledges pl
            WHERE pl.project_id = p.id
              AND pl.status NOT IN ('failed', 'refunded')
         ), 0),
         paid_amount = COALESCE((
           SELECT SUM(pl.amount)
             FROM pledges pl
            WHERE pl.project_id = p.id
              AND pl.status = 'paid'
         ), 0);

  UPDATE rewards r
     SET quantity_claimed = COALESCE((
           SELECT COUNT(*)
             FROM pledges pl
            WHERE pl.reward_id = r.id
              AND pl.status IN ('committed', 'payment_due', 'paid')
         ), 0);

  RETURN NULL;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS pledges_refresh_aggregates ON pledges;
CREATE TRIGGER pledges_refresh_aggregates
AFTER INSERT OR UPDATE OR DELETE ON pledges
FOR EACH STATEMENT EXECUTE FUNCTION refresh_pledge_aggregates();

COMMIT;
