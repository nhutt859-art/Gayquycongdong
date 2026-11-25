import { notify, notifyAdmins } from './notifications.js';

/** Gửi thông báo cho người theo dõi, nhà tài trợ đã cam kết và cộng tác viên. */
export async function notifyAudience(db, projectId, { type = 'update', content, link, excludeUserId = null }) {
  await db.query(
    `insert into notifications (user_id, type, content, link)
     select distinct x.user_id, $2, $3, $4
       from (
         select user_id from follows where project_id = $1
         union
         select backer_id from pledges
          where project_id = $1 and status in ('committed', 'payment_due', 'paid', 'defaulted')
         union
         select user_id from project_collaborators
          where project_id = $1 and accepted_at is not null
       ) x
      where ($5::uuid is null or x.user_id <> $5)`,
    [projectId, type, content, link, excludeUserId],
  );
}

/**
 * Thông báo cho toàn bộ các bên liên quan khi dự án đổi trạng thái:
 * chủ dự án, nhà tài trợ, người theo dõi, cộng tác viên và quản trị viên.
 */
export async function notifyStakeholders(
  db,
  project,
  {
    type = 'project',
    content,
    ownerContent = content,
    adminContent = content,
    audienceLink = `/du-an/${project.id}`,
    ownerLink = `/quan-ly/${project.id}`,
    adminLink = null,
    actorId = null,
  },
) {
  await notifyAudience(db, project.id, {
    type,
    content,
    link: audienceLink,
    excludeUserId: actorId,
  });
  if (project.owner_id !== actorId) {
    await notify(db, project.owner_id, { type, content: ownerContent, link: ownerLink });
  }
  await notifyAdmins(db, {
    type,
    content: adminContent,
    link: adminLink,
    excludeUserId: actorId,
  });
}

export function vnDate(value) {
  const raw = String(value || '').slice(0, 10);
  const [year, month, day] = raw.split('-');
  return year && month && day ? `${day}/${month}/${year}` : raw;
}

/**
 * Tạo yêu cầu giải ngân cho phần tiền **đã thanh toán** chưa được yêu cầu/giải ngân.
 * Cam kết chưa thanh toán không được tính vào số tiền giải ngân.
 * Trả về null nếu dự án đã được yêu cầu giải ngân toàn bộ.
 */
export async function createPendingPayout(db, project) {
  const paid = await db.query(
    `select coalesce(sum(amount), 0)::numeric as total
       from pledges
      where project_id = $1 and status = 'paid'`,
    [project.id],
  );
  const requested = await db.query(
    `select coalesce(sum(amount), 0)::numeric as total
       from transactions
      where project_id = $1 and type = 'payout' and status in ('pending', 'success')`,
    [project.id],
  );
  const remaining = Number(paid.rows[0]?.total || 0) - Number(requested.rows[0]?.total || 0);
  if (remaining < 1) return null;

  const ref = `PAYOUT-AUTO-${String(project.project_code || project.id).replace(/[^A-Za-z0-9]/g, '')}-${Date.now()}`;
  const { rows } = await db.query(
    `insert into transactions (project_id, type, amount, method, gateway_ref, status)
     values ($1, 'payout', $2, 'bank_transfer', $3, 'pending') returning *`,
    [project.id, remaining, ref.slice(0, 80)],
  );
  return rows[0];
}
