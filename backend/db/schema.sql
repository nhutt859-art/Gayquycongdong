-- ============================================================
--  GÂY QUỸ CỘNG ĐỒNG + AI — SCHEMA POSTGRESQL
--  Bám theo file "Usecase Database.docx" (18 bảng, gồm trust_events)
--  Chạy bằng: npm run db:setup
--  LƯU Ý: file này DROP và tạo lại toàn bộ bảng trong schema public.
-- ============================================================

BEGIN;

-- ---------- Xoá theo thứ tự an toàn ----------
DROP TABLE IF EXISTS trust_events CASCADE;
DROP TABLE IF EXISTS follows CASCADE;
DROP TABLE IF EXISTS notifications CASCADE;
DROP TABLE IF EXISTS reports CASCADE;
DROP TABLE IF EXISTS fraud_flags CASCADE;
DROP TABLE IF EXISTS ai_predictions CASCADE;
DROP TABLE IF EXISTS ai_recommendations CASCADE;
DROP TABLE IF EXISTS ai_model_versions CASCADE;
DROP TABLE IF EXISTS user_interests CASCADE;
DROP TABLE IF EXISTS comments CASCADE;
DROP TABLE IF EXISTS project_updates CASCADE;
DROP TABLE IF EXISTS transactions CASCADE;
DROP TABLE IF EXISTS pledges CASCADE;
DROP TABLE IF EXISTS rewards CASCADE;
DROP TABLE IF EXISTS project_collaborators CASCADE;
DROP TABLE IF EXISTS projects CASCADE;
DROP TABLE IF EXISTS categories CASCADE;
DROP TABLE IF EXISTS users CASCADE;

DROP SEQUENCE IF EXISTS project_code_seq CASCADE;
DROP TYPE IF EXISTS user_role CASCADE;
DROP TYPE IF EXISTS kyc_status CASCADE;
DROP TYPE IF EXISTS user_status CASCADE;
DROP TYPE IF EXISTS project_status CASCADE;
DROP TYPE IF EXISTS collaborator_role CASCADE;
DROP TYPE IF EXISTS pledge_status CASCADE;
DROP TYPE IF EXISTS transaction_type CASCADE;
DROP TYPE IF EXISTS transaction_status CASCADE;
DROP TYPE IF EXISTS fraud_entity_type CASCADE;
DROP TYPE IF EXISTS review_status CASCADE;
DROP TYPE IF EXISTS report_status CASCADE;

-- ---------- ENUM ----------
CREATE TYPE user_role            AS ENUM ('backer', 'owner', 'admin');
CREATE TYPE kyc_status           AS ENUM ('none', 'pending', 'verified');
CREATE TYPE user_status          AS ENUM ('active', 'locked');
CREATE TYPE project_status       AS ENUM ('draft', 'pending_review', 'active', 'payment_collection', 'successful', 'awaiting_disbursement', 'disbursed', 'in_progress', 'failed', 'canceled', 'suspended');
CREATE TYPE collaborator_role    AS ENUM ('editor', 'moderator');
CREATE TYPE pledge_status        AS ENUM ('pending', 'committed', 'payment_due', 'paid', 'defaulted', 'canceled', 'refunded', 'failed');
CREATE TYPE transaction_type     AS ENUM ('payment', 'refund', 'payout');
CREATE TYPE transaction_status   AS ENUM ('pending', 'success', 'failed');
CREATE TYPE fraud_entity_type    AS ENUM ('user', 'project', 'pledge');
CREATE TYPE review_status        AS ENUM ('pending', 'confirmed', 'false_positive');
CREATE TYPE report_status        AS ENUM ('open', 'reviewed', 'closed');

-- Mã dự án ngắn, in trong nội dung/QR thanh toán để đối soát.
CREATE SEQUENCE project_code_seq START 1;
CREATE OR REPLACE FUNCTION next_project_code() RETURNS text AS $$
  SELECT 'DA-' || to_char(now(), 'YYYY') || '-' || lpad(nextval('project_code_seq')::text, 4, '0');
$$ LANGUAGE sql;

-- ============================================================
-- 1. users
-- ============================================================
CREATE TABLE users (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  full_name     VARCHAR(120) NOT NULL,
  email         VARCHAR(160) NOT NULL,
  password_hash VARCHAR(255) NOT NULL,
  phone         VARCHAR(30),
  avatar_url    TEXT,
  role          user_role NOT NULL DEFAULT 'backer',
  kyc_status    kyc_status NOT NULL DEFAULT 'none',
  trust_score   NUMERIC(5,2) NOT NULL DEFAULT 0 CHECK (trust_score BETWEEN 0 AND 100),
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  status        user_status NOT NULL DEFAULT 'active',
  -- Dấu vết IP phục vụ phát hiện nhiều tài khoản trên cùng một địa chỉ.
  signup_ip     INET,
  last_login_ip INET,
  -- Cờ tài khoản đáng nghi; tái phạm sẽ bị khóa.
  suspicious_flag        BOOLEAN NOT NULL DEFAULT false,
  suspicious_reason      TEXT,
  suspicious_count       INTEGER NOT NULL DEFAULT 0 CHECK (suspicious_count >= 0),
  suspicious_flagged_at  TIMESTAMPTZ,
  -- Xác thực email + đặt lại mật khẩu (token chỉ lưu dạng SHA-256)
  email_verified_at              TIMESTAMPTZ,
  verification_token_hash        CHAR(64),
  verification_token_expires_at  TIMESTAMPTZ,
  reset_token_hash               CHAR(64),
  reset_token_expires_at         TIMESTAMPTZ,
  token_version                  INTEGER NOT NULL DEFAULT 0,
  -- Hồ sơ định danh (CCCD/hộ chiếu) + thông tin người dùng nhập
  kyc_document_type              VARCHAR(12),
  kyc_document_number            VARCHAR(30),
  kyc_full_name                  VARCHAR(120),
  kyc_dob                        DATE,
  kyc_phone                      VARCHAR(30),
  kyc_contact_email              VARCHAR(160),
  kyc_address                    TEXT,
  kyc_document_front_url         TEXT,
  kyc_document_back_url          TEXT,
  kyc_submitted_at               TIMESTAMPTZ,
  kyc_verified_at                TIMESTAMPTZ,
  kyc_reject_reason              TEXT,
  kyc_token_hash                 CHAR(64),
  kyc_token_expires_at           TIMESTAMPTZ
);
CREATE UNIQUE INDEX users_email_lower_uidx ON users (lower(email));
CREATE INDEX users_verification_token_idx ON users (verification_token_hash)
  WHERE verification_token_hash IS NOT NULL;
CREATE INDEX users_reset_token_idx ON users (reset_token_hash)
  WHERE reset_token_hash IS NOT NULL;
CREATE INDEX users_kyc_token_idx ON users (kyc_token_hash)
  WHERE kyc_token_hash IS NOT NULL;
CREATE INDEX users_signup_ip_idx ON users (signup_ip)
  WHERE signup_ip IS NOT NULL;
CREATE INDEX users_last_login_ip_idx ON users (last_login_ip)
  WHERE last_login_ip IS NOT NULL;
-- Một giấy tờ chỉ được gắn với một tài khoản đang chờ hoặc đã xác thực.
CREATE UNIQUE INDEX users_kyc_document_uidx
  ON users (kyc_document_type, upper(kyc_document_number))
  WHERE kyc_document_number IS NOT NULL AND kyc_status IN ('pending', 'verified');

-- ============================================================
-- 2. categories
-- ============================================================
CREATE TABLE categories (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name        VARCHAR(80) NOT NULL UNIQUE,
  description TEXT,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ============================================================
-- 3. projects
-- ============================================================
CREATE TABLE projects (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_code     VARCHAR(24) NOT NULL UNIQUE DEFAULT next_project_code(),
  owner_id         UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  category_id      UUID NOT NULL REFERENCES categories(id) ON DELETE RESTRICT,
  title            VARCHAR(200) NOT NULL,
  description      TEXT NOT NULL,
  cover_image_url  TEXT,
  cover_emoji      VARCHAR(8) DEFAULT '🌱', -- cột bổ sung cho UI fallback
  goal_amount      NUMERIC(14,0) NOT NULL CHECK (goal_amount > 0),
  current_amount   NUMERIC(14,0) NOT NULL DEFAULT 0 CHECK (current_amount >= 0),
  committed_amount NUMERIC(14,0) NOT NULL DEFAULT 0 CHECK (committed_amount >= 0),
  paid_amount      NUMERIC(14,0) NOT NULL DEFAULT 0 CHECK (paid_amount >= 0),
  success_threshold_percent NUMERIC(5,2) NOT NULL DEFAULT 150
    CHECK (success_threshold_percent BETWEEN 100 AND 500),
  payment_deadline TIMESTAMPTZ,
  payment_notified_at TIMESTAMPTZ,
  settled_at       TIMESTAMPTZ,
  start_date       DATE NOT NULL,
  end_date         DATE NOT NULL,
  status           project_status NOT NULL DEFAULT 'draft',
  suspended_from_status project_status,
  completed_at     TIMESTAMPTZ,
  ai_success_score NUMERIC(5,2) NOT NULL DEFAULT 50 CHECK (ai_success_score BETWEEN 0 AND 100),
  fraud_risk_score NUMERIC(5,2) NOT NULL DEFAULT 0 CHECK (fraud_risk_score BETWEEN 0 AND 100),
  reject_reason    TEXT,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT projects_date_order CHECK (end_date > start_date)
);

-- ============================================================
-- 4. project_collaborators
-- ============================================================
CREATE TABLE project_collaborators (
  project_id  UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  user_id     UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role        collaborator_role NOT NULL DEFAULT 'editor',
  invited_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  accepted_at TIMESTAMPTZ,
  PRIMARY KEY (project_id, user_id)
);

-- ============================================================
-- 5. rewards
-- ============================================================
CREATE TABLE rewards (
  id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id         UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  title              VARCHAR(160) NOT NULL,
  description        TEXT,
  min_amount         NUMERIC(14,0) NOT NULL CHECK (min_amount > 0),
  quantity_available INT NOT NULL DEFAULT 0 CHECK (quantity_available >= 0),
  quantity_claimed   INT NOT NULL DEFAULT 0 CHECK (quantity_claimed >= 0),
  updated_at         TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ============================================================
-- 6. pledges
-- ============================================================
CREATE TABLE pledges (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id  UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  backer_id   UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  reward_id   UUID REFERENCES rewards(id) ON DELETE SET NULL,
  amount      NUMERIC(14,0) NOT NULL CHECK (amount > 0),
  is_anonymous BOOLEAN NOT NULL DEFAULT false,
  status      pledge_status NOT NULL DEFAULT 'pending',
  -- Cam kết (1) được xác nhận trước khi ghi nhận khoản tài trợ.
  commitment_accepted_at TIMESTAMPTZ,
  -- Mốc thanh toán sau khi dự án thành công.
  payment_due_at TIMESTAMPTZ,
  reminded_at    TIMESTAMPTZ,
  paid_at        TIMESTAMPTZ,
  defaulted_at   TIMESTAMPTZ,
  ip_address     INET,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- Mỗi nhà tài trợ chỉ có một cam kết cho mỗi dự án.
CREATE UNIQUE INDEX pledges_project_backer_uidx ON pledges (project_id, backer_id);

-- ============================================================
-- 7. transactions
-- ============================================================
CREATE TABLE transactions (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  pledge_id   UUID REFERENCES pledges(id) ON DELETE SET NULL,
  project_id  UUID REFERENCES projects(id) ON DELETE SET NULL,
  type        transaction_type NOT NULL,
  amount      NUMERIC(14,0) NOT NULL CHECK (amount > 0),
  method      VARCHAR(30),
  gateway_ref VARCHAR(80),
  gateway_payload JSONB,
  status      transaction_status NOT NULL DEFAULT 'pending',
  processed_by UUID REFERENCES users(id) ON DELETE SET NULL,
  processed_at TIMESTAMPTZ,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ============================================================
-- 8. project_updates
-- ============================================================
CREATE TABLE project_updates (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  author_id  UUID REFERENCES users(id) ON DELETE SET NULL, -- cột bổ sung: người đăng
  title      VARCHAR(180) NOT NULL,
  content    TEXT NOT NULL,
  image_urls JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ============================================================
-- 9. comments
-- ============================================================
CREATE TABLE comments (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id        UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  user_id           UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  parent_comment_id UUID REFERENCES comments(id) ON DELETE CASCADE,
  content           TEXT NOT NULL CHECK (length(trim(content)) > 0),
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ============================================================
-- 10. user_interests
-- ============================================================
CREATE TABLE user_interests (
  user_id     UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  category_id UUID NOT NULL REFERENCES categories(id) ON DELETE CASCADE,
  weight      NUMERIC(4,3) NOT NULL DEFAULT 0.5 CHECK (weight BETWEEN 0 AND 1),
  PRIMARY KEY (user_id, category_id)
);

-- ============================================================
-- 11. ai_recommendations
-- ============================================================
CREATE TABLE ai_recommendations (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id         UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  project_id      UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  score           NUMERIC(4,3) NOT NULL CHECK (score BETWEEN 0 AND 1),
  reason          TEXT,
  score_breakdown JSONB NOT NULL DEFAULT '{}'::jsonb,
  generated_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (user_id, project_id)
);

-- ============================================================
-- 12. ai_predictions
-- ============================================================
CREATE TABLE ai_predictions (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id          UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  success_probability NUMERIC(5,2) NOT NULL CHECK (success_probability BETWEEN 0 AND 100),
  label               VARCHAR(20),
  confidence          NUMERIC(5,2),
  model_version       VARCHAR(20) NOT NULL DEFAULT 'success-model-v4.0',
  features_snapshot   JSONB NOT NULL DEFAULT '{}'::jsonb,
  contributions       JSONB NOT NULL DEFAULT '[]'::jsonb,
  model_metrics       JSONB NOT NULL DEFAULT '{}'::jsonb,
  predicted_at        TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ============================================================
-- 12b. ai_model_versions — lưu mô hình đã huấn luyện + chỉ số kiểm định
-- ============================================================
CREATE TABLE ai_model_versions (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  model_key     VARCHAR(40) NOT NULL,
  version       VARCHAR(40) NOT NULL,
  algorithm     VARCHAR(120) NOT NULL,
  trained_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  sample_size   INTEGER NOT NULL DEFAULT 0,
  positive_count INTEGER NOT NULL DEFAULT 0,
  metrics       JSONB NOT NULL DEFAULT '{}'::jsonb,
  coefficients  JSONB NOT NULL DEFAULT '{}'::jsonb,
  feature_stats JSONB NOT NULL DEFAULT '{}'::jsonb,
  is_active     BOOLEAN NOT NULL DEFAULT true,
  UNIQUE (model_key, version)
);

-- ============================================================
-- 13. fraud_flags
-- ============================================================
CREATE TABLE fraud_flags (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  entity_type   fraud_entity_type NOT NULL,
  entity_id     UUID NOT NULL,
  risk_score    NUMERIC(5,2) NOT NULL CHECK (risk_score BETWEEN 0 AND 100),
  reason        TEXT NOT NULL,
  evidence      JSONB NOT NULL DEFAULT '{}'::jsonb,
  model_version VARCHAR(30) NOT NULL DEFAULT 'fraud-v2.0',
  flagged_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  review_status review_status NOT NULL DEFAULT 'pending',
  reviewed_by   UUID REFERENCES users(id) ON DELETE SET NULL,
  reviewed_at   TIMESTAMPTZ
);

-- ============================================================
-- 14. reports
-- ============================================================
CREATE TABLE reports (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id  UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  reporter_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  reason      TEXT NOT NULL,
  status      report_status NOT NULL DEFAULT 'open',
  penalty_points INTEGER CHECK (penalty_points IS NULL OR penalty_points IN (0, 10, 20, 30)),
  reviewed_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  reviewed_at TIMESTAMPTZ
);

-- ============================================================
-- 15. notifications
-- ============================================================
CREATE TABLE notifications (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id    UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  type       VARCHAR(30) NOT NULL DEFAULT 'info',
  content    TEXT NOT NULL,
  link       TEXT, -- cột bổ sung: điều hướng nhanh trên UI
  is_read    BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ============================================================
-- 16. follows
-- ============================================================
CREATE TABLE follows (
  user_id    UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, project_id)
);

-- ============================================================
-- 17. trust_events — nhật ký bằng chứng điểm tín nhiệm
-- ============================================================
CREATE TABLE trust_events (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id      UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  category     VARCHAR(20) NOT NULL,
  delta        NUMERIC(5,2) NOT NULL CHECK (delta BETWEEN -100 AND 100 AND delta <> 0),
  reason       VARCHAR(40) NOT NULL,
  reference_id VARCHAR(100) NOT NULL DEFAULT 'once',
  note         TEXT,
  source       VARCHAR(20) NOT NULL DEFAULT 'system',
  created_by   UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  -- Mỗi bằng chứng chỉ được cộng/trừ một lần cho một người dùng.
  UNIQUE (user_id, reason, reference_id)
);

-- ============================================================
--  INDEX
-- ============================================================
CREATE INDEX projects_status_idx        ON projects (status);
CREATE INDEX projects_category_idx      ON projects (category_id);
CREATE INDEX projects_owner_idx         ON projects (owner_id);
CREATE INDEX projects_end_date_idx      ON projects (end_date);
CREATE INDEX pledges_project_idx        ON pledges (project_id);
CREATE INDEX pledges_backer_idx         ON pledges (backer_id);
CREATE INDEX pledges_status_idx         ON pledges (status);
CREATE INDEX transactions_project_idx   ON transactions (project_id);
CREATE INDEX transactions_type_status_idx ON transactions (type, status);
CREATE UNIQUE INDEX transactions_gateway_ref_payment_uidx
  ON transactions (gateway_ref)
  WHERE type = 'payment' AND gateway_ref IS NOT NULL;
CREATE INDEX comments_project_idx       ON comments (project_id);
CREATE INDEX comments_parent_idx        ON comments (parent_comment_id);
CREATE INDEX notifications_user_idx     ON notifications (user_id, is_read);
CREATE INDEX follows_project_idx        ON follows (project_id);
CREATE INDEX reports_status_idx         ON reports (status);
CREATE INDEX fraud_flags_status_idx     ON fraud_flags (review_status);
CREATE INDEX trust_events_user_idx      ON trust_events (user_id, created_at DESC);
CREATE INDEX trust_events_reason_idx    ON trust_events (reason);
CREATE INDEX trust_events_month_idx     ON trust_events (user_id, reason, created_at DESC);
CREATE INDEX project_collaborators_user_idx ON project_collaborators (user_id);
CREATE INDEX ai_predictions_project_idx ON ai_predictions (project_id);
CREATE INDEX ai_model_versions_active_idx ON ai_model_versions (model_key, is_active);
CREATE INDEX ai_recommendations_user_idx ON ai_recommendations (user_id, score DESC);

-- ============================================================
--  TRIGGER: cập nhật updated_at
-- ============================================================
CREATE OR REPLACE FUNCTION set_updated_at() RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER users_set_updated_at      BEFORE UPDATE ON users      FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER categories_set_updated_at BEFORE UPDATE ON categories FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER projects_set_updated_at   BEFORE UPDATE ON projects   FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER rewards_set_updated_at    BEFORE UPDATE ON rewards    FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER pledges_set_updated_at    BEFORE UPDATE ON pledges    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ============================================================
--  TRIGGER: đồng bộ tiền cam kết, tiền đã trả + số suất reward đã nhận
--  Chạy sau mỗi INSERT/UPDATE/DELETE trên pledges.
--  - committed_amount/current_amount: tổng cam kết (gồm cả cam kết đã hủy
--    của dự án thất bại để giữ lịch sử).
--  - paid_amount: tổng cam kết đã thanh toán thành công.
--  - quantity_claimed: chỉ giữ chỗ cho cam kết còn hiệu lực.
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

CREATE TRIGGER pledges_refresh_aggregates
AFTER INSERT OR UPDATE OR DELETE ON pledges
FOR EACH STATEMENT EXECUTE FUNCTION refresh_pledge_aggregates();

COMMIT;
