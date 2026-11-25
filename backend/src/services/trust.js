import { pool, withTransaction } from '../db.js';

/**
 * Điểm tín nhiệm được tính hoàn toàn từ bằng chứng đã xác minh trong
 * `trust_events`. `users.trust_score` chỉ là bản tổng hợp được cập nhật lại
 * sau mỗi sự kiện để các truy vấn danh sách/AI không phải join bảng sự kiện.
 *
 * Quy tắc mới:
 *   - Nền 0 điểm.
 *   - Xác thực email: +60.
 *   - Hoàn thiện hồ sơ (ảnh đại diện + số điện thoại): +15.
 *   - Xác thực KYC: +25.
 *   - Tài trợ đã thanh toán: +0,5 mỗi dự án, tối đa 5 điểm/tháng.
 *   - Trả tiền muộn: -10.
 *   - Vi phạm do admin xác nhận: -10…-30 mỗi báo cáo.
 *   - Gian lận được xác nhận: -30 (kèm khóa tài khoản nếu là người dùng).
 *   - Điều chỉnh thủ công của admin: không giới hạn.
 *
 * Điểm cuối cùng luôn được kẹp trong khoảng 0…100. Mốc 100 là điều kiện tạo
 * dự án; mốc 90 là điều kiện được mời làm cộng tác viên.
 */

export const TRUST_BASE_SCORE = 0;

export const TRUST_CATEGORIES = {
  identity: {
    label: 'Xác thực & hồ sơ',
    cap: 100,
    description: 'Email (+60), hồ sơ (+15) và KYC (+25).',
  },
  backing: {
    label: 'Tài trợ',
    cap: null,
    monthlyCap: 5,
    description: 'Mỗi dự án đã thanh toán cộng 0,5 điểm, tối đa 5 điểm/tháng.',
  },
  penalty: {
    label: 'Vi phạm',
    cap: null,
    description: 'Thanh toán muộn, báo cáo vi phạm hoặc gian lận đã được xác nhận.',
  },
  admin: {
    label: 'Điều chỉnh của quản trị viên',
    cap: null,
    description: 'Điều chỉnh thủ công kèm lý do và nhật ký kiểm toán.',
  },
};

export const TRUST_REASONS = {
  email_verified: {
    category: 'identity',
    delta: 60,
    label: 'Xác thực email',
    description: 'Email đã được xác thực thành công.',
  },
  profile_completed: {
    category: 'identity',
    delta: 15,
    label: 'Hoàn thiện hồ sơ',
    description: 'Đã có ảnh đại diện và số điện thoại hợp lệ.',
  },
  kyc_verified: {
    category: 'identity',
    delta: 25,
    label: 'Xác thực danh tính (KYC)',
    description: 'Hồ sơ CCCD/hộ chiếu đã được xác thực.',
  },
  pledge_paid: {
    category: 'backing',
    delta: 0.5,
    label: 'Tài trợ đã thanh toán',
    description: 'Một khoản cam kết đã được thanh toán thành công.',
  },
  payment_late: {
    category: 'penalty',
    delta: -10,
    label: 'Thanh toán quá hạn',
    description: 'Không thanh toán cam kết trong thời hạn 5 ngày.',
  },
  report_violation: {
    category: 'penalty',
    delta: -10,
    label: 'Vi phạm bị xác nhận',
    description: 'Báo cáo vi phạm đã được quản trị viên xác nhận.',
  },
  fraud_confirmed: {
    category: 'penalty',
    delta: -30,
    label: 'Gian lận được xác nhận',
    description: 'Cảnh báo gian lận đã được quản trị viên xác nhận.',
  },
  admin_adjustment: {
    category: 'admin',
    delta: 0,
    label: 'Điều chỉnh của quản trị viên',
    description: 'Quản trị viên điều chỉnh điểm kèm lý do.',
  },
};

const CATEGORY_KEYS = Object.keys(TRUST_CATEGORIES);
const REASON_KEYS = Object.keys(TRUST_REASONS);

/** Số sự kiện tài trợ tối đa được cộng điểm trong một tháng. */
export const PLEDGE_EVENTS_PER_MONTH = 10;
export const PLEDGE_POINTS_PER_MONTH = 5;

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function num(value) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

/** Chuẩn hoá một dòng tổng hợp theo danh mục thành breakdown hiển thị cho UI. */
function buildBreakdown(rows) {
  const totals = new Map(rows.map((row) => [row.category, row]));
  return CATEGORY_KEYS.map((key) => {
    const meta = TRUST_CATEGORIES[key];
    const row = totals.get(key);
    const raw = num(row?.total);
    const applied = meta.cap === null ? raw : Math.min(raw, meta.cap);
    return {
      key,
      label: meta.label,
      description: meta.description,
      cap: meta.cap,
      monthly_cap: meta.monthlyCap ?? null,
      raw,
      applied,
      count: Number(row?.events || 0),
      capped: meta.cap !== null && raw >= meta.cap,
      remaining: meta.cap === null ? null : Math.max(0, meta.cap - applied),
    };
  });
}

function scoreFromRows(rows) {
  const breakdown = buildBreakdown(rows);
  const bonus = breakdown.reduce((sum, item) => sum + item.applied, 0);
  return {
    score: clamp(Math.round((TRUST_BASE_SCORE + bonus) * 100) / 100, 0, 100),
    breakdown,
  };
}

export function trustLevel(score) {
  const value = num(score);
  if (value >= 100) {
    return {
      key: 'excellent',
      label: 'Rất cao',
      tone: 'emerald',
      description: 'Đủ điều kiện tạo dự án và mời cộng tác viên.',
    };
  }
  if (value >= 90) {
    return {
      key: 'high',
      label: 'Cao',
      tone: 'emerald',
      description: 'Đủ điều kiện làm cộng tác viên; cần thêm điểm để tạo dự án.',
    };
  }
  if (value >= 75) {
    return {
      key: 'good',
      label: 'Khá',
      tone: 'blue',
      description: 'Hồ sơ đáng tin cậy nhưng chưa đủ 90 điểm để cộng tác.',
    };
  }
  if (value >= 50) {
    return {
      key: 'medium',
      label: 'Trung bình',
      tone: 'amber',
      description: 'Cần bổ sung xác thực hoặc tài trợ để tăng điểm.',
    };
  }
  return {
    key: 'low',
    label: 'Thấp',
    tone: 'red',
    description: 'Điểm thấp do vi phạm hoặc thiếu bằng chứng xác thực.',
  };
}

async function writeScore(db, userId, rows) {
  const { score, breakdown } = scoreFromRows(rows);
  await db.query('update users set trust_score = $1 where id = $2', [score, userId]);
  return { score, breakdown };
}

/**
 * Tính lại điểm của một người dùng từ toàn bộ sự kiện.
 * Hàm nhận `db` là pool hoặc client trong transaction.
 */
export async function recomputeUserTrustScore(db, userId) {
  const { rows } = await db.query(
    `select category,
            coalesce(sum(delta), 0) as total,
            count(*)::int as events
       from trust_events
      where user_id = $1
      group by category`,
    [userId],
  );
  return writeScore(db, userId, rows);
}

/**
 * Ghi một sự kiện tín nhiệm. Idempotent nhờ UNIQUE
 * (user_id, reason, reference_id). Nếu `db` là pool, cả việc ghi sự kiện và
 * cập nhật điểm diễn ra trong cùng một transaction.
 *
 * `upsert: true` dùng cho các sự kiện admin có thể sửa (ví dụ mức phạt báo
 * cáo); khi đó sự kiện cũ được cập nhật thay vì bỏ qua.
 *
 * Riêng `pledge_paid` bị giới hạn 10 sự kiện/tháng (tương đương 5 điểm).
 */
export async function applyTrustEvent(db, input) {
  if (!db || db === pool) {
    return withTransaction((client) => applyTrustEvent(client, input));
  }

  const reason = String(input.reason || '').trim();
  const meta = TRUST_REASONS[reason];
  if (!meta) throw new Error(`Lý do tín nhiệm không hợp lệ: ${reason}`);

  const userId = input.userId;
  if (!userId) throw new Error('applyTrustEvent cần userId.');

  // Email xác thực cộng 60 điểm nên không được kẹp ở ±50. Giới hạn ±100 đủ
  // chặn dữ liệu bất thường mà vẫn giữ nguyên các mốc nghiệp vụ (+60/+25/-30).
  const delta = clamp(num(input.delta === undefined ? meta.delta : input.delta), -100, 100);
  if (delta === 0) throw new Error('Mức thay đổi điểm tín nhiệm phải khác 0.');

  const category = input.category || meta.category;
  if (!TRUST_CATEGORIES[category]) throw new Error(`Danh mục tín nhiệm không hợp lệ: ${category}`);

  const referenceId = String(input.referenceId ?? 'once');
  const note = input.note ? String(input.note).slice(0, 1000) : null;
  const source = String(input.source || 'system').slice(0, 20);
  const createdBy = input.createdBy || null;
  const createdAt = input.createdAt ? new Date(input.createdAt) : null;

  // Nếu sự kiện đã tồn tại thì trả về nguyên trạng, không kiểm tra hạn mức.
  const existed = await db.query(
    `select * from trust_events
      where user_id = $1 and reason = $2 and reference_id = $3`,
    [userId, reason, referenceId],
  );
  if (existed.rowCount && !input.upsert) {
    const state = await recomputeUserTrustScore(db, userId);
    return { applied: false, event: existed.rows[0], ...state };
  }

  if (reason === 'pledge_paid' && !input.upsert) {
    const month = createdAt || new Date();
    const count = await db.query(
      `select count(*)::int as total
         from trust_events
        where user_id = $1 and reason = 'pledge_paid'
          and created_at >= date_trunc('month', $2::timestamptz)
          and created_at < date_trunc('month', $2::timestamptz) + interval '1 month'`,
      [userId, month.toISOString()],
    );
    if (Number(count.rows[0]?.total || 0) >= PLEDGE_EVENTS_PER_MONTH) {
      const state = await recomputeUserTrustScore(db, userId);
      return { applied: false, event: null, skipped: 'monthly_cap', ...state };
    }
  }

  const insert = await db.query(
    `insert into trust_events
       (user_id, category, delta, reason, reference_id, note, source, created_by, created_at)
     values ($1, $2, $3, $4, $5, $6, $7, $8, coalesce($9::timestamptz, now()))
     on conflict (user_id, reason, reference_id) do ${
       input.upsert
         ? `update set delta = excluded.delta,
                       category = excluded.category,
                       note = excluded.note,
                       source = excluded.source,
                       created_by = excluded.created_by,
                       created_at = excluded.created_at`
         : 'nothing'
     }
     returning *`,
    [userId, category, delta, reason, referenceId, note, source, createdBy, createdAt],
  );

  const applied = insert.rowCount > 0;
  const state = await recomputeUserTrustScore(db, userId);
  return { applied, event: insert.rows[0] || null, ...state };
}

/**
 * Đồng bộ định kỳ: tính lại điểm tổng hợp từ sự kiện. Mô hình mới không còn
 * điểm thâm niên nên hàm chỉ còn nhiệm vụ tổng hợp lại `users.trust_score`.
 */
export async function syncTrustMetrics(db = pool) {
  const run = async (client) => {
    const users = await recomputeTrustScores(client);
    return { tenure_events: 0, users };
  };
  return !db || db === pool ? withTransaction(run) : run(db);
}

/** SQL tổng hợp dùng chung cho tính lại toàn bộ người dùng. */
function aggregateSql() {
  const sums = CATEGORY_KEYS.map(
    (key) => `coalesce(sum(case when e.category = '${key}' then e.delta else 0 end), 0) as ${key}`,
  ).join(',\n         ');
  const capped = [
    `least(${TRUST_CATEGORIES.identity.cap}, identity)`,
    'backing',
    'penalty',
    'admin',
  ].join(' + ');
  return {
    grouped: `
      select u.id,
             ${sums}
        from users u
        left join trust_events e on e.user_id = u.id
       group by u.id`,
    scoreExpr: `greatest(0, least(100, ${TRUST_BASE_SCORE} + ${capped}))`,
  };
}

/**
 * Tính lại `users.trust_score` cho toàn bộ người dùng từ sự kiện hiện có.
 * Trả về số tài khoản đã cập nhật.
 */
export async function recomputeTrustScores(db) {
  const { grouped, scoreExpr } = aggregateSql();
  const { rows } = await db.query(
    `with grouped as (${grouped})
     update users u
        set trust_score = ${scoreExpr}
       from grouped g
      where g.id = u.id
      returning u.id`,
  );
  return rows.length;
}

/**
 * Sinh sự kiện từ bằng chứng sẵn có trong database: email, KYC, hồ sơ,
 * tài trợ đã thanh toán, thanh toán muộn, vi phạm và gian lận.
 * Idempotent — có thể chạy nhiều lần.
 */
export async function backfillTrustEvents(db) {
  const result = {};

  const statements = [
    [
      'email_verified',
      `insert into trust_events
         (user_id, category, delta, reason, reference_id, note, source, created_at)
       select id, 'identity', 60, 'email_verified', 'once', 'Xác thực email', 'migration',
              email_verified_at
         from users
        where email_verified_at is not null
       on conflict (user_id, reason, reference_id) do update
         set delta = excluded.delta, category = excluded.category, note = excluded.note`,
    ],
    [
      'profile_completed',
      `insert into trust_events
         (user_id, category, delta, reason, reference_id, note, source, created_at)
       select id, 'identity', 15, 'profile_completed', 'once',
              'Hoàn thiện hồ sơ (ảnh đại diện + số điện thoại)', 'migration',
              coalesce(updated_at, created_at)
         from users
        where phone is not null and btrim(phone) <> ''
          and avatar_url is not null and btrim(avatar_url) <> ''
       on conflict (user_id, reason, reference_id) do update
         set delta = excluded.delta, category = excluded.category, note = excluded.note`,
    ],
    [
      'kyc_verified',
      `insert into trust_events
         (user_id, category, delta, reason, reference_id, note, source, created_at)
       select id, 'identity', 25, 'kyc_verified', 'once', 'Xác thực danh tính (KYC)', 'migration',
              coalesce(kyc_verified_at, updated_at)
         from users
        where kyc_status = 'verified'
       on conflict (user_id, reason, reference_id) do update
         set delta = excluded.delta, category = excluded.category, note = excluded.note`,
    ],
    [
      'pledge_paid',
      `with candidates as (
         select pl.backer_id,
                pl.id,
                p.title,
                coalesce(pl.paid_at, pl.updated_at, pl.created_at) as paid_at,
                row_number() over (
                  partition by pl.backer_id, date_trunc('month', coalesce(pl.paid_at, pl.updated_at, pl.created_at))
                  order by coalesce(pl.paid_at, pl.updated_at, pl.created_at), pl.id
                ) as month_rank
           from pledges pl
           join projects p on p.id = pl.project_id
          where pl.status = 'paid'
       )
       insert into trust_events
         (user_id, category, delta, reason, reference_id, note, source, created_at)
       select backer_id, 'backing', 0.5, 'pledge_paid', id::text,
              'Tài trợ cho dự án “' || title || '”', 'migration', paid_at
         from candidates
        where month_rank <= ${PLEDGE_EVENTS_PER_MONTH}
       on conflict (user_id, reason, reference_id) do update
         set delta = excluded.delta, category = excluded.category, note = excluded.note`,
    ],
    [
      'payment_late',
      `insert into trust_events
         (user_id, category, delta, reason, reference_id, note, source, created_at)
       select pl.backer_id, 'penalty', -10, 'payment_late', 'late-' || pl.id,
              'Thanh toán muộn cho dự án “' || p.title || '”', 'migration',
              coalesce(pl.defaulted_at, pl.updated_at)
         from pledges pl
         join projects p on p.id = pl.project_id
        where pl.status = 'defaulted'
       on conflict (user_id, reason, reference_id) do nothing`,
    ],
    [
      'report_violation',
      `insert into trust_events
         (user_id, category, delta, reason, reference_id, note, source, created_at)
       select p.owner_id, 'penalty', -r.penalty_points, 'report_violation', r.id::text,
              r.reason, 'migration', coalesce(r.reviewed_at, r.created_at)
         from reports r
         join projects p on p.id = r.project_id
        where r.penalty_points > 0 and r.status = 'closed'
       on conflict (user_id, reason, reference_id) do nothing`,
    ],
    [
      'fraud_user',
      `insert into trust_events
         (user_id, category, delta, reason, reference_id, note, source, created_at)
       select f.entity_id, 'penalty', -30, 'fraud_confirmed', 'fraud-' || f.id,
              'Gian lận được xác nhận: ' || f.reason, 'migration',
              coalesce(f.reviewed_at, f.flagged_at)
         from fraud_flags f
        where f.review_status = 'confirmed' and f.entity_type = 'user'
       on conflict (user_id, reason, reference_id) do nothing`,
    ],
    [
      'fraud_project',
      `insert into trust_events
         (user_id, category, delta, reason, reference_id, note, source, created_at)
       select p.owner_id, 'penalty', -30, 'fraud_confirmed', 'fraud-' || f.id,
              'Gian lận được xác nhận: ' || f.reason, 'migration',
              coalesce(f.reviewed_at, f.flagged_at)
         from fraud_flags f
         join projects p on p.id = f.entity_id
        where f.review_status = 'confirmed' and f.entity_type = 'project'
       on conflict (user_id, reason, reference_id) do nothing`,
    ],
    [
      'fraud_pledge',
      `insert into trust_events
         (user_id, category, delta, reason, reference_id, note, source, created_at)
       select pl.backer_id, 'penalty', -30, 'fraud_confirmed', 'fraud-' || f.id,
              'Gian lận được xác nhận: ' || f.reason, 'migration',
              coalesce(f.reviewed_at, f.flagged_at)
         from fraud_flags f
         join pledges pl on pl.id = f.entity_id
        where f.review_status = 'confirmed' and f.entity_type = 'pledge'
       on conflict (user_id, reason, reference_id) do nothing`,
    ],
  ];

  for (const [key, sql] of statements) {
    const { rowCount } = await db.query(sql);
    result[key] = rowCount;
  }
  return result;
}

function buildActions(user, breakdown, reasonCounts, monthlyPledgePoints = 0) {
  const byCategory = Object.fromEntries(breakdown.map((item) => [item.key, item]));
  const byReason = Object.fromEntries(reasonCounts.map((row) => [row.reason, row]));
  const done = (reason) => Number(byReason[reason]?.total || 0) > 0;

  const identityPoints = byCategory.identity?.applied || 0;
  const monthlyPoints = num(monthlyPledgePoints);

  return [
    {
      key: 'email_verified',
      label: 'Xác thực email',
      description: 'Cộng ngay 60 điểm khi email được xác thực.',
      points: 60,
      category: 'identity',
      done: Boolean(user.email_verified_at) || done('email_verified'),
      available: !user.email_verified_at,
      automatic: false,
    },
    {
      key: 'profile_completed',
      label: 'Hoàn thiện hồ sơ',
      description: 'Thêm ảnh đại diện và số điện thoại để cộng 15 điểm.',
      points: 15,
      category: 'identity',
      done: Boolean(user.phone && user.avatar_url) || done('profile_completed'),
      available: !(user.phone && user.avatar_url),
      automatic: false,
    },
    {
      key: 'kyc_verified',
      label: 'Xác thực danh tính (KYC)',
      description: 'Gửi hồ sơ CCCD/hộ chiếu và xác thực email KYC để cộng 25 điểm.',
      points: 25,
      category: 'identity',
      done: user.kyc_status === 'verified' || done('kyc_verified'),
      available: user.kyc_status !== 'verified',
      automatic: false,
    },
    {
      key: 'pledge_paid',
      label: 'Tài trợ đã thanh toán',
      description: 'Mỗi dự án đã thanh toán cộng 0,5 điểm, tối đa 5 điểm/tháng.',
      points: 0.5,
      category: 'backing',
      current: monthlyPoints,
      cap: PLEDGE_POINTS_PER_MONTH,
      done: monthlyPoints >= PLEDGE_POINTS_PER_MONTH,
      available: monthlyPoints < PLEDGE_POINTS_PER_MONTH,
      automatic: false,
    },
  ].filter((action) => {
    // Khi đã đủ 100 điểm xác thực, không cần hiển thị lại các mục đã hoàn thành.
    if (action.category === 'identity' && identityPoints >= TRUST_CATEGORIES.identity.cap) return false;
    return true;
  });
}

/**
 * Trả về điểm, phân rã theo danh mục, lịch sử gần đây và các việc có thể làm
 * để tăng điểm. Được dùng cho cả trang cá nhân và trang quản trị.
 */
export async function getTrustDetail(db, userId, { eventLimit = 30, includeActor = false } = {}) {
  const userResult = await db.query(
    `select id, full_name, email, phone, avatar_url, role, kyc_status, status,
            trust_score, email_verified_at, created_at
       from users where id = $1`,
    [userId],
  );
  const user = userResult.rows[0];
  if (!user) return null;

  const state = await recomputeUserTrustScore(db, userId);
  const events = await db.query(
    `select e.id, e.category, e.delta, e.reason, e.reference_id, e.note, e.source,
            e.created_by, e.created_at,
            u.full_name as created_by_name, u.email as created_by_email
       from trust_events e
       left join users u on u.id = e.created_by
      where e.user_id = $1
      order by e.created_at desc, e.id desc
      limit $2`,
    [userId, Math.max(1, Math.min(200, Number(eventLimit) || 30))],
  );
  const reasonCounts = await db.query(
    `select reason, count(*)::int as total, coalesce(sum(delta), 0) as delta
       from trust_events
      where user_id = $1
      group by reason`,
    [userId],
  );
  const totals = await db.query(
    `select coalesce(sum(delta), 0) as total, count(*)::int as total_events
       from trust_events where user_id = $1`,
    [userId],
  );
  const monthly = await db.query(
    `select coalesce(sum(delta), 0) as total
       from trust_events
      where user_id = $1 and reason = 'pledge_paid'
        and created_at >= date_trunc('month', now())
        and created_at < date_trunc('month', now()) + interval '1 month'`,
    [userId],
  );

  const level = trustLevel(state.score);
  return {
    user: {
      id: user.id,
      full_name: user.full_name,
      email: user.email,
      role: user.role,
      kyc_status: user.kyc_status,
      status: user.status,
      trust_score: state.score,
      email_verified: Boolean(user.email_verified_at),
      created_at: user.created_at,
      account_days: Math.max(
        0,
        Math.floor((Date.now() - new Date(user.created_at).getTime()) / 86_400_000),
      ),
    },
    score: state.score,
    base_score: TRUST_BASE_SCORE,
    level,
    breakdown: state.breakdown,
    actions: buildActions(user, state.breakdown, reasonCounts.rows, monthly.rows[0]?.total),
    events: events.rows.map((event) => ({
      ...event,
      delta: num(event.delta),
      label: TRUST_REASONS[event.reason]?.label || event.reason,
      category_label: TRUST_CATEGORIES[event.category]?.label || event.category,
      created_by_name: includeActor ? event.created_by_name : undefined,
      created_by_email: includeActor ? event.created_by_email : undefined,
    })),
    totals: {
      events: Number(totals.rows[0]?.total_events || 0),
      delta: num(totals.rows[0]?.total),
    },
    monthly: {
      pledge_points: num(monthly.rows[0]?.total),
      pledge_cap: PLEDGE_POINTS_PER_MONTH,
    },
  };
}

/** Danh sách lý do để route kiểm tra đầu vào. */
export const TRUST_REASON_LIST = REASON_KEYS;
