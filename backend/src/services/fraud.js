import { notify, notifyAdmins } from './notifications.js';
import { lockAccount } from './account.js';

/**
 * Ghi nhận một tài khoản có dấu hiệu gian lận.
 *
 * - Lần đầu: gắn cờ, lưu lý do, thông báo cho admin và người dùng.
 * - Tái phạm (từ lần thứ hai): khóa tài khoản để chặn các cam kết/thanh toán
 *   tiếp theo. Yêu cầu người dùng liên hệ quản trị viên để được xem xét.
 *
 * Hàm nên được gọi SAU khi transaction tạo cam kết đã commit để việc khóa
 * tài khoản không nằm trong cùng transaction với dữ liệu cam kết.
 */
export async function handleSuspiciousUser(
  db,
  { userId, reason, riskScore = 0, signals = [], entityType = 'user', entityId = null, modelVersion = 'fraud-pledge-v2.0' },
) {
  const current = await db.query(
    'select id, full_name, status, suspicious_count from users where id = $1',
    [userId],
  );
  const user = current.rows[0];
  if (!user) return { found: false, locked: false, count: 0 };

  const updated = await db.query(
    `update users
        set suspicious_flag = true,
            suspicious_reason = $2,
            suspicious_count = suspicious_count + 1,
            suspicious_flagged_at = now(),
            updated_at = now()
      where id = $1
      returning suspicious_count, status`,
    [userId, String(reason || 'Giao dịch có dấu hiệu bất thường.').slice(0, 1000)],
  );
  const count = Number(updated.rows[0]?.suspicious_count || 0);

  if (entityId) {
    const evidence = {
      signals,
      entity_type: entityType,
      entity_id: entityId,
      account_age_days: null,
    };
    await db.query(
      `insert into fraud_flags
         (entity_type, entity_id, risk_score, reason, evidence, model_version)
       values ($1, $2, $3, $4, $5::jsonb, $6)`,
      [
        entityType,
        entityId,
        Math.max(0, Math.min(100, Number(riskScore) || 0)),
        String(reason || 'Giao dịch có dấu hiệu bất thường.').slice(0, 1000),
        JSON.stringify(evidence),
        String(modelVersion || 'fraud-pledge-v2.0').slice(0, 30),
      ],
    );
  }

  await notifyAdmins(db, {
    type: 'fraud',
    content: `Tài khoản ${user.full_name} bị gắn cờ gian lận (lần ${count}): ${reason}`,
    link: '/admin/gian-lan',
  });

  await notify(db, userId, {
    type: 'fraud',
    content:
      count >= 2
        ? 'Tài khoản của bạn bị tạm khóa do có nhiều giao dịch đáng ngờ. Vui lòng liên hệ quản trị viên để được hỗ trợ.'
        : 'Giao dịch gần đây của bạn đang được quản trị viên xem xét. Cam kết vẫn được ghi nhận nhưng có thể bị tạm giữ để xác minh.',
    link: '/ca-nhan',
  });

  let locked = false;
  if (count >= 2 && user.status !== 'locked') {
    await lockAccount(userId, {
      reason: 'Tái phạm dấu hiệu gian lận trong giao dịch tài trợ.',
      shouldNotify: false,
    });
    locked = true;
  }

  return { found: true, locked, count };
}
