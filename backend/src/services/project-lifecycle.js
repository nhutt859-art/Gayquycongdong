import { pool, query, withTransaction } from '../db.js';
import { ApiError } from '../lib/errors.js';
import { notify } from './notifications.js';
import { createPendingPayout, notifyStakeholders } from './project-completion.js';
import { applyTrustEvent } from './trust.js';
import { lockAccount } from './account.js';
import {
  sendPaymentReminderEmail,
  sendPaymentRequestEmail,
  sendProjectFailedEmail,
} from './project-emails.js';

/**
 * Vòng đời giai đoạn sau gây quỹ:
 *
 *   active ──(hết hạn, cam kết ≥ 150%)──▶ payment_collection (5 ngày)
 *          └─(hết hạn, cam kết < 150%)──▶ failed
 *
 *   payment_collection ──(đã thu đủ / hết hạn)──▶ awaiting_disbursement
 *                      └─(không ai thanh toán)────▶ failed
 *
 *   awaiting_disbursement ──(admin duyệt)──▶ disbursed
 *
 * Mỗi cam kết chỉ được tạo một lần cho một dự án. Khi dự án thành công, nhà
 * tài trợ nhận email hướng dẫn thanh toán trong mục “Dự án của tôi”, được nhắc
 * sau 2 ngày và bị trừ 10 điểm tín nhiệm nếu quá hạn 5 ngày.
 */

export const PAYMENT_WINDOW_DAYS = Math.max(1, Number(process.env.PAYMENT_WINDOW_DAYS || 5));
export const PAYMENT_REMINDER_DAYS = Math.max(1, Number(process.env.PAYMENT_REMINDER_DAYS || 2));
export const LATE_PAYMENT_TRUST_PENALTY = 10;
export const LOCK_TRUST_THRESHOLD = 50;

const DAY_MS = 86_400_000;

export function successTargetAmount(project) {
  const goal = Number(project?.goal_amount || 0);
  const percent = Number(project?.success_threshold_percent || 150);
  return Math.ceil((goal * percent) / 100);
}

const money = (value) => `${Number(value || 0).toLocaleString('vi-VN')}đ`;
const thresholdPercent = (project) => Number(project?.success_threshold_percent || 150);

async function committedTotal(db, projectId) {
  const { rows } = await db.query(
    `select coalesce(sum(amount), 0)::numeric as total,
            count(*)::int as count
       from pledges
      where project_id = $1
        and status in ('committed', 'payment_due', 'paid', 'defaulted')`,
    [projectId],
  );
  return { total: Number(rows[0]?.total || 0), count: Number(rows[0]?.count || 0) };
}

async function paidTotal(db, projectId) {
  const { rows } = await db.query(
    `select coalesce(sum(amount), 0)::numeric as total
       from pledges
      where project_id = $1 and status = 'paid'`,
    [projectId],
  );
  return Number(rows[0]?.total || 0);
}

/** Gửi email hướng dẫn thanh toán trong “Dự án của tôi” cho mọi cam kết đang chờ trả tiền. */
export async function sendPaymentRequestEmails(project) {
  const { rows } = await query(
    `select pl.id, pl.amount, pl.payment_due_at,
            u.id as backer_id, u.full_name, u.email
       from pledges pl
       join users u on u.id = pl.backer_id
      where pl.project_id = $1 and pl.status = 'payment_due'`,
    [project.id],
  );
  const results = [];
  for (const pledge of rows) {
    results.push(
      await sendPaymentRequestEmail({
        project,
        pledge,
        backer: { full_name: pledge.full_name, email: pledge.email },
      }),
    );
  }
  return results;
}

async function sendProjectFailedEmails(project) {
  const { rows } = await query(
    `select pl.id, pl.amount, u.full_name, u.email
       from pledges pl
       join users u on u.id = pl.backer_id
      where pl.project_id = $1
        and pl.status in ('canceled', 'committed', 'payment_due')`,
    [project.id],
  );
  const results = [];
  for (const pledge of rows) {
    results.push(
      await sendProjectFailedEmail({
        project,
        pledge,
        backer: { full_name: pledge.full_name, email: pledge.email },
      }),
    );
  }
  return results;
}

/** Chốt cam kết cuối thời gian gây quỹ. `early = true` dùng cho chủ dự án đóng sớm. */
export async function settleProject(projectId, { early = false, actorId = null } = {}) {
  const result = await withTransaction(async (client) => {
    const projectResult = await client.query('select * from projects where id = $1 for update', [projectId]);
    if (!projectResult.rowCount) throw new ApiError(404, 'Không tìm thấy dự án.');
    const project = projectResult.rows[0];

    if (project.status !== 'active') {
      return { outcome: 'ignored', project };
    }

    const committed = await committedTotal(client, projectId);
    const target = successTargetAmount(project);

    if (committed.total < target) {
      if (early) {
        throw new ApiError(
          400,
          `Chỉ có thể đóng sớm khi tổng cam kết đạt ${money(target)} (${thresholdPercent(project)}% mục tiêu). Hiện có ${money(committed.total)}.`,
          {
            code: 'SUCCESS_THRESHOLD_NOT_REACHED',
            required: target,
            current: committed.total,
          },
        );
      }

      const failed = await client.query(
        `update projects
            set status = 'failed',
                completed_at = now(),
                settled_at = now(),
                updated_at = now()
          where id = $1
          returning *`,
        [projectId],
      );
      await client.query(
        `update pledges
            set status = 'canceled', updated_at = now()
          where project_id = $1 and status = 'committed'`,
        [projectId],
      );

      const failedProject = {
        ...failed.rows[0],
        success_target_amount: target,
        committed_total: committed.total,
      };
      await notifyStakeholders(client, failedProject, {
        type: 'project',
        content: `Chiến dịch “${failedProject.title}” đã kết thúc với ${money(committed.total)} cam kết, chưa đạt ngưỡng thành công ${money(target)} (${thresholdPercent(project)}% mục tiêu). Các cam kết được hủy và nhà tài trợ không cần thanh toán.`,
        ownerContent: `Dự án “${failedProject.title}” chưa đạt ngưỡng thành công ${money(target)}. Các cam kết đã được hủy, bạn không nhận được khoản thanh toán nào.`,
        adminContent: `Dự án “${failedProject.title}” thất bại: ${money(committed.total)}/${money(target)} cam kết.`,
        adminLink: '/admin/du-an',
        actorId,
      });
      return { outcome: 'failed', project: failedProject, committed: committed.total };
    }

    const deadline = new Date(Date.now() + PAYMENT_WINDOW_DAYS * DAY_MS);
    const updated = await client.query(
      `update projects
          set status = 'payment_collection',
              completed_at = coalesce(completed_at, now()),
              settled_at = now(),
              payment_deadline = $2,
              payment_notified_at = now(),
              updated_at = now()
        where id = $1
        returning *`,
      [projectId, deadline],
    );
    await client.query(
      `update pledges
          set status = 'payment_due',
              payment_due_at = $2,
              reminded_at = null,
              updated_at = now()
        where project_id = $1 and status = 'committed'`,
      [projectId, deadline],
    );

    const next = {
      ...updated.rows[0],
      success_target_amount: target,
      committed_total: committed.total,
    };
    await notifyStakeholders(client, next, {
      type: 'project',
      content: `Chiến dịch “${next.title}” đã thành công với ${money(committed.total)} cam kết (ngưỡng ${money(target)}). Nhà tài trợ có ${PAYMENT_WINDOW_DAYS} ngày để thanh toán trong mục “Dự án của tôi”; email hướng dẫn đã được gửi.`,
      ownerContent: `Dự án “${next.title}” đã thành công với ${money(committed.total)} cam kết. Hệ thống đang gửi email thanh toán cho nhà tài trợ trong ${PAYMENT_WINDOW_DAYS} ngày.`,
      adminContent: `Dự án “${next.title}” đã thành công với ${money(committed.total)} cam kết, đang nhận tiền trong ${PAYMENT_WINDOW_DAYS} ngày.`,
      adminLink: '/admin/du-an',
      actorId,
    });

    return { outcome: 'success', project: next, committed: committed.total, paymentDeadline: deadline };
  });

  if (result.outcome === 'success') {
    await sendPaymentRequestEmails(result.project);
  } else if (result.outcome === 'failed') {
    await sendProjectFailedEmails(result.project);
  }
  return result;
}

/**
 * Kết thúc sớm một chiến dịch đang gây quỹ với kết quả thất bại/đã dừng.
 * Cam kết đang hiệu lực bị hủy và nhà tài trợ nhận email (nếu thất bại).
 */
export async function failProject(projectId, { status = 'failed', actorId = null, reason = null } = {}) {
  if (!['failed', 'canceled'].includes(status)) {
    throw new ApiError(400, 'Trạng thái kết thúc không hợp lệ.');
  }

  const result = await withTransaction(async (client) => {
    const projectResult = await client.query('select * from projects where id = $1 for update', [projectId]);
    if (!projectResult.rowCount) throw new ApiError(404, 'Không tìm thấy dự án.');
    const project = projectResult.rows[0];
    if (project.status !== 'active') {
      throw new ApiError(400, 'Chỉ chiến dịch đang gây quỹ mới có thể kết thúc sớm.');
    }

    const committed = await committedTotal(client, projectId);
    const updated = await client.query(
      `update projects
          set status = $2::project_status,
              completed_at = now(),
              settled_at = now(),
              updated_at = now()
        where id = $1
        returning *`,
      [projectId, status],
    );
    await client.query(
      `update pledges
          set status = 'canceled', updated_at = now()
        where project_id = $1 and status = 'committed'`,
      [projectId],
    );

    const next = {
      ...updated.rows[0],
      success_target_amount: successTargetAmount(project),
      committed_total: committed.total,
    };
    const label = status === 'failed' ? 'thất bại' : 'đã dừng';
    const note = reason ? ` Lý do: ${reason}` : '';
    await notifyStakeholders(client, next, {
      type: 'project',
      content: `Chiến dịch “${next.title}” đã kết thúc sớm với trạng thái ${label}. Các cam kết đã được hủy và không cần thanh toán.${note}`,
      ownerContent: `Dự án “${next.title}” đã được chuyển sang trạng thái ${label}. Các cam kết đã được hủy.${note}`,
      adminContent: `Dự án “${next.title}” kết thúc sớm với trạng thái ${label}.${note}`,
      adminLink: '/admin/du-an',
      actorId,
    });
    return { outcome: status, project: next, committed: committed.total };
  });

  if (result.outcome === 'failed') {
    await sendProjectFailedEmails(result.project);
  }
  return result;
}

/**
 * Chốt giai đoạn nhận tiền khi mọi cam kết đã được thanh toán hoặc quá hạn.
 * Chỉ tạo yêu cầu giải ngân trên số tiền thực nhận.
 */
async function finalizeCollectionInTransaction(client, projectId) {
  const projectResult = await client.query('select * from projects where id = $1 for update', [projectId]);
  const project = projectResult.rows[0];
  if (!project || project.status !== 'payment_collection') return null;

  const stillDue = await client.query(
    `select count(*)::int as total
       from pledges
      where project_id = $1 and status = 'payment_due'`,
    [projectId],
  );
  if (Number(stillDue.rows[0]?.total || 0) > 0) return null;

  const paid = await paidTotal(client, projectId);
  const nextStatus = paid > 0 ? 'awaiting_disbursement' : 'failed';
  const updated = await client.query(
    `update projects
        set status = $2::project_status,
            settled_at = now(),
            completed_at = coalesce(completed_at, now()),
            updated_at = now()
      where id = $1
      returning *`,
    [projectId, nextStatus],
  );
  const next = updated.rows[0];
  let payout = null;
  if (nextStatus === 'awaiting_disbursement') {
    payout = await createPendingPayout(client, next);
    await notifyStakeholders(client, next, {
      type: 'payout',
      content: `Dự án “${next.title}” đã hoàn tất nhận tiền với ${money(paid)} thực nhận và đang chờ quản trị viên duyệt giải ngân.`,
      ownerContent: `Dự án “${next.title}” đã nhận được ${money(paid)}. Yêu cầu giải ngân${payout ? ` ${money(payout.amount)}` : ''} đang chờ quản trị viên duyệt.`,
      adminContent: `Dự án “${next.title}” đã nhận ${money(paid)} và đang chờ duyệt giải ngân.`,
      adminLink: '/admin/giai-ngan',
    });
  } else {
    await notifyStakeholders(client, next, {
      type: 'project',
      content: `Dự án “${next.title}” không nhận được khoản thanh toán nào sau thời hạn 5 ngày nên đã kết thúc thất bại.`,
      ownerContent: `Dự án “${next.title}” không có khoản thanh toán nào nên đã kết thúc thất bại.`,
      adminContent: `Dự án “${next.title}” thất bại vì không có khoản thanh toán nào.`,
      adminLink: '/admin/du-an',
    });
  }

  return { project: next, payout, paid };
}

/** Gọi sau khi một khoản thanh toán được xác nhận để chốt sớm nếu đã thu đủ. */
export async function finalizeCollectionIfResolved(projectId) {
  return withTransaction((client) => finalizeCollectionInTransaction(client, projectId));
}

/** Xét các chiến dịch đã hết thời gian gây quỹ. */
export async function settleExpiredCampaigns() {
  const { rows } = await query(
    `select id from projects
      where status = 'active' and end_date < current_date
      order by end_date`,
  );
  const results = [];
  for (const { id } of rows) {
    try {
      results.push(await settleProject(id));
    } catch (err) {
      console.error(`[lifecycle] Không chốt được dự án ${id}:`, err.message);
    }
  }
  return results;
}

/** Nhắc thanh toán sau 2 ngày, mỗi cam kết chỉ nhắc một lần. */
export async function processPaymentReminders() {
  const { rows: projects } = await query(
    `select * from projects
      where status = 'payment_collection'
        and payment_notified_at is not null
        and payment_notified_at + make_interval(days => $1) <= now()
        and payment_deadline > now()`,
    [PAYMENT_REMINDER_DAYS],
  );

  let sent = 0;
  for (const project of projects) {
    const { rows } = await query(
      `select pl.id, pl.amount, pl.payment_due_at,
              u.id as backer_id, u.full_name, u.email
         from pledges pl
         join users u on u.id = pl.backer_id
        where pl.project_id = $1
          and pl.status = 'payment_due'
          and pl.reminded_at is null`,
      [project.id],
    );
    for (const pledge of rows) {
      await sendPaymentReminderEmail({
        project,
        pledge,
        backer: { full_name: pledge.full_name, email: pledge.email },
      });
      await query('update pledges set reminded_at = now() where id = $1 and reminded_at is null', [
        pledge.id,
      ]);
      await notify(pool, pledge.backer_id, {
        type: 'payment',
        content: `Cam kết ${money(pledge.amount)} cho dự án “${project.title}” sắp đến hạn. Vào mục “Dự án của tôi” để thanh toán và tránh bị trừ 10 điểm tín nhiệm.`,
        link: `/du-an-cua-toi?payment=${pledge.id}`,
      });
      sent += 1;
    }
  }
  return sent;
}

/**
 * Quá hạn 5 ngày: đánh dấu cam kết quá hạn, trừ 10 điểm tín nhiệm, khóa tài
 * khoản nếu điểm dưới 50, sau đó chốt dự án sang “Chờ giải ngân”.
 */
export async function processOverduePayments() {
  const { rows: projects } = await query(
    `select id from projects
      where status = 'payment_collection' and payment_deadline <= now()`,
  );

  let defaulted = 0;
  let locked = 0;

  for (const { id: projectId } of projects) {
    let lockIds = [];
    let summary = null;
    try {
      summary = await withTransaction(async (client) => {
        const projectResult = await client.query('select * from projects where id = $1 for update', [
          projectId,
        ]);
        const project = projectResult.rows[0];
        if (!project || project.status !== 'payment_collection') return null;

        const due = await client.query(
          `select pl.id, pl.backer_id, pl.amount
             from pledges pl
            where pl.project_id = $1 and pl.status = 'payment_due'
            for update`,
          [projectId],
        );

        const toLock = [];
        for (const pledge of due.rows) {
          await client.query(
            `update pledges
                set status = 'defaulted', defaulted_at = now(), updated_at = now()
              where id = $1`,
            [pledge.id],
          );
          const trust = await applyTrustEvent(client, {
            userId: pledge.backer_id,
            reason: 'payment_late',
            referenceId: pledge.id,
            note: `Quá hạn thanh toán ${money(pledge.amount)} cho dự án “${project.title}”.`,
            source: 'system',
            createdAt: new Date(),
          });
          await notify(client, pledge.backer_id, {
            type: 'payment',
            content: `Bạn đã quá hạn thanh toán cam kết ${money(pledge.amount)} cho dự án “${project.title}” và bị trừ ${LATE_PAYMENT_TRUST_PENALTY} điểm tín nhiệm.`,
            link: `/du-an/${project.id}`,
          });
          if (Number(trust.score) < LOCK_TRUST_THRESHOLD) toLock.push(pledge.backer_id);
        }

        const finalized = await finalizeCollectionInTransaction(client, projectId);
        lockIds = [...new Set(toLock)];
        return { projectId, defaulted: due.rows.length, lockIds, finalized };
      });
    } catch (err) {
      console.error(`[lifecycle] Không xử lý quá hạn dự án ${projectId}:`, err.message);
      continue;
    }

    if (!summary) continue;
    defaulted += summary.defaulted;

    for (const userId of lockIds) {
      try {
        await lockAccount(userId, {
          reason: `Điểm tín nhiệm dưới ${LOCK_TRUST_THRESHOLD} do quá hạn thanh toán cam kết.`,
        });
        locked += 1;
      } catch (err) {
        console.error(`[lifecycle] Không khóa được tài khoản ${userId}:`, err.message);
      }
    }
  }

  return { defaulted, locked };
}

/** Chốt sớm các dự án đã thu đủ tiền trước hạn. */
export async function finalizePaidCollections() {
  const { rows } = await query(
    `select p.id
       from projects p
      where p.status = 'payment_collection'
        and not exists (
          select 1 from pledges pl
           where pl.project_id = p.id and pl.status = 'payment_due'
        )`,
  );
  let finalized = 0;
  for (const { id } of rows) {
    try {
      const result = await finalizeCollectionIfResolved(id);
      if (result) finalized += 1;
    } catch (err) {
      console.error(`[lifecycle] Không chốt được giai đoạn nhận tiền dự án ${id}:`, err.message);
    }
  }
  return finalized;
}

/** Một lượt xử lý đầy đủ, dùng cho scheduler và script thủ công. */
export async function runProjectLifecycle() {
  const settled = await settleExpiredCampaigns();
  const reminders = await processPaymentReminders();
  const overdue = await processOverduePayments();
  const finalized = await finalizePaidCollections();
  return { settled, reminders, overdue, finalized };
}

/**
 * Chạy nền mỗi 15 phút (đổi bằng LIFECYCLE_INTERVAL_MS). Lần đầu chạy sau 8
 * giây để không chặn khởi động API.
 */
export function startProjectLifecycleScheduler() {
  const interval = Math.max(60_000, Number(process.env.LIFECYCLE_INTERVAL_MS || 15 * 60_000));
  let running = false;

  const run = async () => {
    if (running) return;
    running = true;
    try {
      const result = await runProjectLifecycle();
      const success = result.settled.filter((item) => item.outcome === 'success').length;
      const failed = result.settled.filter((item) => item.outcome === 'failed').length;
      const defaulted = result.overdue.defaulted || 0;
      if (success || failed || defaulted || result.reminders || result.finalized) {
        console.log(
          `⏱️  Vòng đời dự án: ${success} thành công, ${failed} thất bại, ${defaulted} cam kết quá hạn, ${result.reminders} nhắc thanh toán, ${result.finalized} chốt nhận tiền.`,
        );
      }
    } catch (err) {
      if (err?.code === '42P01' || err?.code === '42703') {
        console.warn('⚠️  Schema chưa cập nhật mô hình cam kết — chạy npm run db:migrate-commitment.');
      } else {
        console.error('[lifecycle] Lỗi xử lý vòng đời dự án:', err.message);
      }
    } finally {
      running = false;
    }
  };

  const first = setTimeout(run, 8_000);
  first.unref?.();
  const timer = setInterval(run, interval);
  timer.unref?.();
  return { run, timer };
}
