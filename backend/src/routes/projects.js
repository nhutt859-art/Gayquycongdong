import { Router } from 'express';
import { z } from 'zod';
import { pool, query, withTransaction } from '../db.js';
import { ApiError, asyncHandler } from '../lib/errors.js';
import { parse } from '../lib/validate.js';
import { normalizeContentImage } from '../lib/images.js';
import { mapProject, mapReward } from '../lib/mappers.js';
import { sanitizeRichText, stripHtml } from '../lib/html.js';
import { clientIp } from '../lib/ip.js';
import { optionalAuth, requireAuth } from '../middleware/auth.js';
import { assertCanManage, assertOwner, getProjectAccess } from '../services/permissions.js';
import { notify, notifyAdmins } from '../services/notifications.js';
import {
  notifyAudience,
  notifyStakeholders,
} from '../services/project-completion.js';
import { failProject, settleProject } from '../services/project-lifecycle.js';
import { paymentLink, paymentQrUrl } from '../services/payment-links.js';
import {
  PAYOUT_READY_STATUSES,
  SUCCESS_STATUS_SQL,
} from '../lib/project-status.js';
import { handleSuspiciousUser } from '../services/fraud.js';
import {
  fraudScoreForPledge,
  fraudScoreForProject,
  predictSuccess,
  savePrediction,
} from '../services/ai.js';

const router = Router();
const today = () => new Date().toISOString().slice(0, 10);

const dateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Ngày phải có dạng YYYY-MM-DD.');
const uuidSchema = z.string().uuid('ID không hợp lệ.');

const rewardSchema = z.object({
  title: z.string().trim().min(3, 'Tên gói tối thiểu 3 ký tự.').max(160),
  description: z.string().trim().max(1000).optional().nullable(),
  min_amount: z.coerce.number().int().positive('Mức tối thiểu phải lớn hơn 0.'),
  quantity_available: z.coerce.number().int().min(0).max(100000),
});

const createProjectSchema = z.object({
  title: z.string().trim().min(10, 'Tên chiến dịch tối thiểu 10 ký tự.').max(200),
  description: z.string().trim().min(30, 'Mô tả tối thiểu 30 ký tự.').max(20000),
  category_id: uuidSchema,
  goal_amount: z.coerce.number().int().min(100000, 'Mục tiêu tối thiểu 100.000đ.').max(100_000_000_000),
  start_date: dateSchema.optional(),
  end_date: dateSchema,
  cover_image_url: z.string().trim().max(500).optional().nullable(),
  cover_emoji: z.string().trim().max(8).optional().nullable(),
  rewards: z.array(rewardSchema).max(10).optional().default([]),
});

const updateProjectSchema = z.object({
  title: z.string().trim().min(10).max(200).optional(),
  description: z.string().trim().min(30).max(20000).optional(),
  category_id: uuidSchema.optional(),
  goal_amount: z.coerce.number().int().min(100000).max(100_000_000_000).optional(),
  start_date: dateSchema.optional(),
  end_date: dateSchema.optional(),
  cover_image_url: z.string().trim().max(500).nullable().optional(),
  cover_emoji: z.string().trim().max(8).nullable().optional(),
});

const closeSchema = z.object({
  outcome: z.enum(['successful', 'failed', 'canceled'], { message: 'Trạng thái kết thúc không hợp lệ.' }),
});

const updatePostSchema = z.object({
  title: z.string().trim().min(3, 'Tiêu đề tối thiểu 3 ký tự.').max(180),
  content: z.string().trim().min(10, 'Nội dung tối thiểu 10 ký tự.').max(20000),
  image_urls: z.array(z.string().trim().min(10)).max(6, 'Tối đa 6 ảnh cho mỗi bản tin.').optional().default([]),
});

const commentSchema = z.object({
  content: z.string().trim().min(1, 'Nội dung bình luận không được để trống.').max(2000),
  parent_comment_id: z.string().uuid().nullable().optional(),
});

const reportSchema = z.object({
  reason: z.string().trim().min(10, 'Lý do tối thiểu 10 ký tự.').max(1000),
});

const pledgeSchema = z.object({
  amount: z.coerce.number().int().min(10000, 'Số tiền tối thiểu là 10.000đ.').max(10_000_000_000),
  reward_id: z.string().uuid().nullable().optional(),
  is_anonymous: z.boolean().optional().default(false),
  commitment_accepted: z.literal(true, {
    message: 'Bạn cần đọc và xác nhận bản cam kết tài trợ.',
  }),
});

const collaboratorSchema = z.object({
  email: z.string().trim().email('Email không hợp lệ.'),
  role: z.enum(['editor', 'moderator']).optional().default('editor'),
});

const rewardPatchSchema = rewardSchema.partial();

const payoutSchema = z.object({
  amount: z.coerce.number().int().min(100000, 'Số tiền giải ngân tối thiểu 100.000đ.').max(100_000_000_000),
  note: z.string().trim().max(500).optional().nullable(),
});

async function notifyBackers(db, projectId, { type = 'collab', content, link, excludeUserId = null }) {
  await db.query(
    `insert into notifications (user_id, type, content, link)
     select distinct x.user_id, $2, $3, $4
       from (
         select backer_id as user_id from pledges
          where project_id = $1 and status in ('committed', 'payment_due', 'paid')
       ) x
      where ($5::uuid is null or x.user_id <> $5)`,
    [projectId, type, content, link, excludeUserId],
  );
}

/** Thông báo cho các cộng tác viên còn lại (trừ người vừa thay đổi). */
async function notifyOtherCollaborators(db, projectId, { type = 'collab', content, link, excludeUserId = null }) {
  await db.query(
    `insert into notifications (user_id, type, content, link)
     select distinct x.user_id, $2, $3, $4
       from (
         select user_id from project_collaborators
          where project_id = $1 and accepted_at is not null
       ) x
      where ($5::uuid is null or x.user_id <> $5)`,
    [projectId, type, content, link, excludeUserId],
  );
}

const STATUS_LABELS = {
  active: 'Đang gây quỹ',
  payment_collection: 'Đang nhận tiền',
  awaiting_disbursement: 'Chờ giải ngân',
  disbursed: 'Đã giải ngân',
  in_progress: 'Đang triển khai',
  successful: 'Thành công',
  failed: 'Thất bại',
  canceled: 'Đã dừng',
  suspended: 'Tạm ngưng',
};

// ============================================================
// GET /api/projects — danh sách + lọc + phân trang
// ============================================================
router.get(
  '/',
  optionalAuth,
  asyncHandler(async (req, res) => {
    const params = [];
    const add = (value) => {
      params.push(value);
      return `$${params.length}`;
    };
    const where = [];

    const isAdmin = req.user?.role === 'admin';
    const status = String(req.query.status || '').trim();
    const category = String(req.query.category || '').trim();
    const q = String(req.query.q || '').trim();
    const sort = String(req.query.sort || 'newest');

    if (status) {
      if (['draft', 'pending_review'].includes(status) && !isAdmin) {
        throw new ApiError(403, 'Bạn không có quyền xem dự án ở trạng thái này.');
      }
      if (status === 'successful') {
        where.push(`p.status in (${SUCCESS_STATUS_SQL})`);
      } else {
        where.push(`p.status = ${add(status)}`);
      }
      if (status === 'active') where.push('p.end_date >= current_date');
    } else if (!isAdmin) {
      where.push(`p.status not in ('draft', 'pending_review')`);
    }

    if (category) where.push(`p.category_id = ${add(category)}`);
    if (q) {
      const p = add(`%${q}%`);
      where.push(`(p.title ilike ${p} or p.description ilike ${p})`);
    }

    const whereSql = where.length ? `where ${where.join(' and ')}` : '';

    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(50, Math.max(1, Number(req.query.limit) || 6));

    const countResult = await query(`select count(*)::int as total from projects p ${whereSql}`, params);
    const total = countResult.rows[0].total;

    let followSql = 'false as is_following';
    if (req.user) {
      followSql = `exists(select 1 from follows f where f.project_id = p.id and f.user_id = ${add(req.user.id)}) as is_following`;
    }

    const sortMap = {
      newest: 'p.created_at desc',
      ending: 'p.end_date asc',
      progress: '(p.current_amount::numeric / p.goal_amount) desc',
      ai: 'p.ai_success_score desc',
      popular: 'backer_count desc',
    };
    const orderBy = sortMap[sort] || sortMap.newest;

    const limitParam = add(limit);
    const offsetParam = add((page - 1) * limit);

    const { rows } = await query(
      `select p.*, c.name as category_name, u.full_name as owner_name,
              (select count(*) from rewards r where r.project_id = p.id)::int as reward_count,
              (select count(*) from pledges pl
                where pl.project_id = p.id
                  and pl.status in ('committed', 'payment_due', 'paid'))::int as backer_count,
              ${followSql}
         from projects p
         join categories c on c.id = p.category_id
         join users u on u.id = p.owner_id
         ${whereSql}
        order by ${orderBy}
        limit ${limitParam} offset ${offsetParam}`,
      params,
    );

    let collabIds = new Set();
    if (req.user) {
      const collab = await query(
        'select project_id from project_collaborators where user_id = $1 and accepted_at is not null',
        [req.user.id],
      );
      collabIds = new Set(collab.rows.map((r) => r.project_id));
    }

    const items = rows.map((row) => {
      const role = req.user
        ? row.owner_id === req.user.id
          ? 'owner'
          : collabIds.has(row.id)
            ? 'collaborator'
            : null
        : null;
      return {
        ...mapProject(row),
        my_role: role,
        can_manage: role === 'owner' || role === 'collaborator',
        can_pledge:
          !!req.user &&
          row.status === 'active' &&
          row.owner_id !== req.user.id &&
          req.user.role !== 'admin' &&
          row.end_date >= today(),
      };
    });

    res.json({
      items,
      total,
      page,
      pages: Math.max(1, Math.ceil(total / limit)),
      limit,
    });
  }),
);

// ============================================================
// GET /api/projects/stats — số liệu tổng hợp công khai cho trang chủ
// ============================================================
router.get(
  '/stats',
  asyncHandler(async (_req, res) => {
    const result = await query(`
      select
        (select count(*) from projects
          where status = 'active' and end_date >= current_date)::int as active_projects,
        (select coalesce(sum(current_amount), 0) from projects
          where status in ('active', ${SUCCESS_STATUS_SQL}, 'suspended'))::numeric as total_raised,
        (select count(distinct backer_id) from pledges where status = 'paid')::int as total_backers,
        (select count(*) from projects where status in (${SUCCESS_STATUS_SQL}))::int as successful_projects,
        (select count(*) from projects)::int as total_projects
    `);
    res.json(result.rows[0]);
  }),
);

// ============================================================
// GET /api/projects/:id — chi tiết đầy đủ cho trang Detail/Manage
// ============================================================
router.get(
  '/:id',
  optionalAuth,
  asyncHandler(async (req, res) => {
    const access = await getProjectAccess(pool, req.params.id, req.user);
    if (!access) throw new ApiError(404, 'Không tìm thấy dự án.');

    const projectResult = await query(
      `select p.*, c.name as category_name,
              u.full_name as owner_name, u.avatar_url as owner_avatar, u.trust_score as owner_trust_score
         from projects p
         join categories c on c.id = p.category_id
         join users u on u.id = p.owner_id
        where p.id = $1`,
      [req.params.id],
    );
    const project = projectResult.rows[0];

    const canSeeHidden = access.canManage || access.isAdmin;
    if (['draft', 'pending_review'].includes(project.status) && !canSeeHidden) {
      throw new ApiError(404, 'Không tìm thấy dự án.');
    }

    const [rewards, updates, comments, collaborators, followers, backers, pledgesSum, prediction, payouts, fraudFlags] = await Promise.all([
      query('select * from rewards where project_id = $1 order by min_amount asc', [req.params.id]),
      query(
        `select pu.*, u.full_name as author_name
           from project_updates pu left join users u on u.id = pu.author_id
          where pu.project_id = $1 order by pu.created_at desc`,
        [req.params.id],
      ),
      query(
        `select c.*, u.full_name as user_name, u.avatar_url as user_avatar,
                case
                  when c.user_id = p.owner_id then 'owner'
                  when exists (
                    select 1 from project_collaborators pc
                     where pc.project_id = c.project_id
                       and pc.user_id = c.user_id
                       and pc.accepted_at is not null
                  ) then 'collaborator'
                  else 'backer'
                end as user_role
           from comments c
           join users u on u.id = c.user_id
           join projects p on p.id = c.project_id
          where c.project_id = $1 order by c.created_at asc`,
        [req.params.id],
      ),
      query(
        `select pc.user_id, pc.role, pc.invited_at, pc.accepted_at, u.full_name, u.email, u.avatar_url
           from project_collaborators pc join users u on u.id = pc.user_id
          where pc.project_id = $1 ${canSeeHidden ? '' : 'and pc.accepted_at is not null'}
          order by pc.accepted_at nulls last, pc.invited_at`,
        [req.params.id],
      ),
      query('select count(*)::int as total from follows where project_id = $1', [req.params.id]),
      query(
        `select count(*)::int as total from pledges
          where project_id = $1 and status in ('committed', 'payment_due', 'paid')`,
        [req.params.id],
      ),
      query(
        `select coalesce(sum(amount), 0)::numeric as total
           from pledges where project_id = $1
            and status in ('committed', 'payment_due', 'paid')`,
        [req.params.id],
      ),
      query(
        `select * from ai_predictions where project_id = $1 order by predicted_at desc limit 1`,
        [req.params.id],
      ),
      query(
        `select t.id, t.amount, t.status, t.method, t.gateway_ref, t.created_at,
                t.processed_by, t.processed_at, u.full_name as processed_by_name
           from transactions t
           left join users u on u.id = t.processed_by
          where t.project_id = $1 and t.type = 'payout'
          order by t.created_at desc`,
        [req.params.id],
      ),
      canSeeHidden
        ? query(
            `select id, entity_type, entity_id, risk_score, reason, evidence, model_version, flagged_at, review_status
               from fraud_flags
              where entity_type = 'project' and entity_id = $1
              order by flagged_at desc limit 10`,
            [req.params.id],
          )
        : Promise.resolve({ rows: [] }),
    ]);

    let isFollowing = false;
    let myPledgeTotal = 0;
    let myPledge = null;
    if (req.user) {
      const f = await query('select 1 from follows where user_id = $1 and project_id = $2', [req.user.id, req.params.id]);
      isFollowing = f.rowCount > 0;
      const mp = await query(
        `select id, amount, status, is_anonymous, created_at,
                commitment_accepted_at, payment_due_at, paid_at, defaulted_at
           from pledges
          where project_id = $1 and backer_id = $2
          limit 1`,
        [req.params.id, req.user.id],
      );
      if (mp.rowCount) {
        myPledge = { ...mp.rows[0], amount: Number(mp.rows[0].amount) };
        myPledgeTotal = myPledge.amount;
        if (myPledge.status === 'payment_due' && project.status === 'payment_collection') {
          myPledge.payment_url = paymentLink(myPledge.id);
          myPledge.qr_url = paymentQrUrl(myPledge.id);
        }
      }
    }

    const payoutRows = payouts.rows.map((p) => ({ ...p, amount: Number(p.amount) }));
    const disbursedRows = payoutRows
      .filter((t) => t.status === 'success')
      .sort((a, b) => new Date(b.processed_at || b.created_at) - new Date(a.processed_at || a.created_at));
    const latestDisbursement = disbursedRows[0] || null;
    const disbursedTotal = disbursedRows.reduce((sum, t) => sum + Number(t.amount), 0);
    const pendingPayoutTotal = payoutRows
      .filter((t) => t.status === 'pending')
      .reduce((sum, t) => sum + Number(t.amount), 0);
    const payoutTotal = disbursedTotal + pendingPayoutTotal;
    const availableForPayout = Math.max(0, Number(project.paid_amount || 0) - payoutTotal);
    const isPayoutReady = PAYOUT_READY_STATUSES.includes(project.status);
    const payoutExceedsPaid = payoutTotal > Number(project.paid_amount || 0);
    const dueReached = project.end_date <= today();

    let payoutBlockReason = null;
    if (!isPayoutReady) {
      payoutBlockReason =
        project.status === 'payment_collection'
          ? 'Dự án đang nhận tiền, chưa thể giải ngân. Vui lòng chờ hết hạn thanh toán 5 ngày.'
          : 'Dự án chưa hoàn thành nên chưa thể giải ngân.';
    } else if (payoutExceedsPaid) {
      payoutBlockReason = 'Tổng yêu cầu giải ngân vượt quá số tiền đã thu. Vui lòng kiểm tra lại.';
    } else if (pendingPayoutTotal <= 0 && availableForPayout > 0) {
      payoutBlockReason = 'Dự án chưa có yêu cầu giải ngân nào đang chờ duyệt.';
    } else if (pendingPayoutTotal <= 0 && availableForPayout <= 0) {
      payoutBlockReason = 'Dự án đã giải ngân toàn bộ số tiền đã huy động.';
    }

    const disbursement = {
      status: latestDisbursement ? 'disbursed' : pendingPayoutTotal > 0 ? 'pending' : 'not_requested',
      is_disbursed: Boolean(latestDisbursement),
      amount: disbursedTotal,
      latest_amount: latestDisbursement ? Number(latestDisbursement.amount) : 0,
      disbursed_at: latestDisbursement?.processed_at || latestDisbursement?.created_at || null,
      disbursed_by_name: latestDisbursement?.processed_by_name || null,
      pending_amount: pendingPayoutTotal,
      due_date: project.end_date,
      due_reached: dueReached,
      can_disburse: isPayoutReady && pendingPayoutTotal > 0 && !payoutExceedsPaid,
      block_reason: payoutBlockReason,
    };

    const payment = {
      deadline: project.payment_deadline,
      notified_at: project.payment_notified_at,
      committed_amount: Number(project.committed_amount || 0),
      paid_amount: Number(project.paid_amount || 0),
      outstanding_amount: Math.max(
        0,
        Number(project.committed_amount || 0) - Number(project.paid_amount || 0),
      ),
      is_open: project.status === 'payment_collection',
    };

    const myRole = access.isOwner ? 'owner' : access.isCollaborator ? 'collaborator' : null;
    const canPledge =
      !!req.user &&
      project.status === 'active' &&
      project.owner_id !== req.user.id &&
      req.user.role !== 'admin' &&
      project.end_date >= today() &&
      !myPledge;

    res.json({
      ...mapProject({
        ...project,
        is_following: isFollowing,
        my_role: myRole,
        can_manage: access.canManage,
        can_pledge: canPledge,
      }),
      rewards: rewards.rows.map(mapReward),
      updates: updates.rows.map((update) => ({ ...update, content: sanitizeRichText(update.content) })),
      comments: comments.rows,
      collaborators: collaborators.rows,
      follower_count: followers.rows[0].total,
      backer_count: backers.rows[0].total,
      raised_from_pledges: Number(pledgesSum.rows[0].total),
      my_pledge_total: myPledgeTotal,
      my_pledge: myPledge,
      payment,
      prediction: prediction.rows[0] || null,
      fraud_flags: fraudFlags.rows.map((f) => ({ ...f, risk_score: Number(f.risk_score) })),
      payouts: access.canManage || access.isAdmin ? payoutRows : [],
      disbursement,
      available_for_payout: access.canManage || access.isAdmin ? availableForPayout : 0,
      can_request_payout:
        access.isOwner && isPayoutReady && availableForPayout > 0,
    });
  }),
);

// ============================================================
// GET /api/projects/:id/pledges — chủ dự án/cộng tác viên xem nhà tài trợ
// ============================================================
router.get(
  '/:id/pledges',
  requireAuth,
  asyncHandler(async (req, res) => {
    await assertCanManage(pool, req.params.id, req.user);
    const { rows } = await query(
      `select pl.id, pl.amount, pl.is_anonymous, pl.status, pl.created_at,
              pl.commitment_accepted_at, pl.payment_due_at, pl.paid_at, pl.defaulted_at,
              case when pl.is_anonymous then 'Nhà tài trợ ẩn danh' else u.full_name end as backer_name,
              case when pl.is_anonymous then null else u.email end as backer_email,
              r.title as reward_title
         from pledges pl
         join users u on u.id = pl.backer_id
         left join rewards r on r.id = pl.reward_id
        where pl.project_id = $1
        order by pl.created_at desc`,
      [req.params.id],
    );
    res.json({ items: rows.map((r) => ({ ...r, amount: Number(r.amount) })) });
  }),
);

// ============================================================
// POST /api/projects — tạo dự án (chờ duyệt)
// ============================================================
router.post(
  '/',
  requireAuth,
  asyncHandler(async (req, res) => {
    if (req.user.role === 'admin') throw new ApiError(403, 'Quản trị viên không tạo dự án bằng tài khoản admin.');
    if (Number(req.user.trust_score) < 100) {
      throw new ApiError(
        403,
        `Bạn cần đủ 100 điểm tín nhiệm để tạo dự án (hiện có ${Number(req.user.trust_score)} điểm). Hãy xác thực email, hoàn thiện hồ sơ và KYC.`,
        { code: 'TRUST_REQUIRED', required: 100, current: Number(req.user.trust_score) },
      );
    }

    const body = parse(createProjectSchema, req.body);
    const descriptionHtml = sanitizeRichText(body.description);
    const descriptionText = stripHtml(descriptionHtml);
    if (descriptionText.length < 30) {
      throw new ApiError(400, 'Mô tả dự án tối thiểu 30 ký tự.');
    }
    const category = await query('select id, name from categories where id = $1', [body.category_id]);
    if (!category.rowCount) throw new ApiError(400, 'Danh mục không tồn tại.');

    const start = body.start_date || today();
    if (start < today()) throw new ApiError(400, 'Ngày bắt đầu không được ở quá khứ.');
    if (body.end_date <= start) throw new ApiError(400, 'Ngày kết thúc phải sau ngày bắt đầu.');
    if (body.end_date < today()) throw new ApiError(400, 'Ngày kết thúc không được ở quá khứ.');

    const durationDays = Math.max(1, Math.ceil((Date.parse(body.end_date) - Date.parse(start)) / 86_400_000));
    const prediction = await predictSuccess({
      categoryId: body.category_id,
      goalAmount: body.goal_amount,
      rewardsCount: body.rewards.length,
      description: descriptionText,
      durationDays,
      ownerId: req.user.id,
      ownerTrust: req.user.trust_score,
      ownerKyc: req.user.kyc_status,
    });
    const fraud = await fraudScoreForProject({
      ownerId: req.user.id,
      categoryId: body.category_id,
      title: body.title,
      description: descriptionText,
      goalAmount: body.goal_amount,
      rewardsCount: body.rewards.length,
      durationDays,
      ownerTrust: req.user.trust_score,
      ownerKyc: req.user.kyc_status,
      ownerCreatedAt: req.user.created_at,
      startDate: start,
    });
    const aiScore = prediction.score;
    const fraudScore = fraud.score;

    const project = await withTransaction(async (client) => {
      const inserted = await client.query(
        `insert into projects
          (owner_id, category_id, title, description, cover_image_url, cover_emoji,
           goal_amount, start_date, end_date, status, ai_success_score, fraud_risk_score)
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'pending_review', $10, $11)
         returning *`,
        [
          req.user.id, body.category_id, body.title, descriptionHtml,
          body.cover_image_url || null, body.cover_emoji || '🌱',
          body.goal_amount, start, body.end_date, aiScore, fraudScore,
        ],
      );
      const row = inserted.rows[0];

      for (const reward of body.rewards) {
        await client.query(
          `insert into rewards (project_id, title, description, min_amount, quantity_available)
           values ($1, $2, $3, $4, $5)`,
          [row.id, reward.title, reward.description || null, reward.min_amount, reward.quantity_available],
        );
      }

      await savePrediction(client, row.id, prediction);

      if (fraudScore >= 60) {
        await client.query(
          `insert into fraud_flags (entity_type, entity_id, risk_score, reason, evidence, model_version)
           values ('project', $1, $2, $3, $4::jsonb, $5)`,
          [row.id, fraudScore, fraud.summary, JSON.stringify(fraud), fraud.model_version],
        );
        await notifyAdmins(client, {
          type: 'fraud',
          content: `AI gắn cờ dự án “${row.title}” với rủi ro ${fraudScore}%: ${fraud.summary}`,
          link: '/admin/gian-lan',
        });
      }

      await client.query(`update users set role = 'owner' where id = $1 and role = 'backer'`, [req.user.id]);

      await notifyAdmins(client, {
        type: 'project',
        content: `Dự án “${row.title}” đang chờ duyệt.`,
        link: '/admin/duyet-du-an',
      });

      return row;
    });

    res.status(201).json({
      project: mapProject({ ...project, category_name: category.rows[0].name, owner_name: req.user.full_name }),
      prediction,
      fraud,
      message: 'Đã gửi dự án, chờ admin duyệt.',
    });
  }),
);

// ============================================================
// PATCH /api/projects/:id — chủ dự án hoặc cộng tác viên
// ============================================================
router.patch(
  '/:id',
  requireAuth,
  asyncHandler(async (req, res) => {
    const access = await assertCanManage(pool, req.params.id, req.user);
    const body = parse(updateProjectSchema, req.body);
    if (body.description !== undefined) {
      body.description = sanitizeRichText(body.description);
      if (stripHtml(body.description).length < 30) {
        throw new ApiError(400, 'Mô tả dự án tối thiểu 30 ký tự.');
      }
    }

    const hidden = ['category_id', 'goal_amount', 'start_date', 'end_date'];
    if (!access.canEditCore && hidden.some((key) => body[key] !== undefined)) {
      throw new ApiError(403, 'Cộng tác viên không được đổi danh mục, mục tiêu hoặc thời gian chiến dịch.');
    }

    const current = await query(
      `select p.*, c.name as category_name from projects p
        join categories c on c.id = p.category_id where p.id = $1`,
      [req.params.id],
    );
    const project = current.rows[0];

    const start = body.start_date ?? project.start_date;
    const end = body.end_date ?? project.end_date;
    if (body.start_date !== undefined && body.start_date < today()) {
      throw new ApiError(400, 'Ngày bắt đầu không được ở quá khứ.');
    }
    if (body.end_date !== undefined && body.end_date < today()) {
      throw new ApiError(400, 'Ngày kết thúc không được ở quá khứ.');
    }
    if (end <= start) throw new ApiError(400, 'Ngày kết thúc phải sau ngày bắt đầu.');

    let categoryName = project.category_name;
    if (body.category_id) {
      const cat = await query('select name from categories where id = $1', [body.category_id]);
      if (!cat.rowCount) throw new ApiError(400, 'Danh mục không tồn tại.');
      categoryName = cat.rows[0].name;
    }

    const params = [];
    const add = (value) => {
      params.push(value);
      return `$${params.length}`;
    };
    const sets = [];
    for (const key of ['title', 'description', 'category_id', 'goal_amount', 'start_date', 'end_date', 'cover_image_url', 'cover_emoji']) {
      if (body[key] !== undefined) sets.push(`${key} = ${add(body[key])}`);
    }
    if (!sets.length) throw new ApiError(400, 'Không có trường nào cần cập nhật.');

    let prediction = null;
    let fraud = null;
    if (sets.length) {
      const durationDays = Math.max(1, Math.ceil((Date.parse(end) - Date.parse(start)) / 86_400_000));
      const rewardsCount = await query('select count(*)::int as total from rewards where project_id = $1', [req.params.id]);
      const owner = await query('select trust_score, kyc_status, created_at from users where id = $1', [project.owner_id]);
      const ownerRow = owner.rows[0] || {};
      prediction = await predictSuccess({
        categoryId: body.category_id ?? project.category_id,
        goalAmount: Number(body.goal_amount ?? project.goal_amount),
        rewardsCount: rewardsCount.rows[0].total,
        description: stripHtml(body.description ?? project.description),
        durationDays,
        ownerId: project.owner_id,
        ownerTrust: ownerRow.trust_score,
        ownerKyc: ownerRow.kyc_status,
      });
      fraud = await fraudScoreForProject({
        projectId: project.id,
        ownerId: project.owner_id,
        categoryId: body.category_id ?? project.category_id,
        title: body.title ?? project.title,
        description: stripHtml(body.description ?? project.description),
        goalAmount: Number(body.goal_amount ?? project.goal_amount),
        rewardsCount: rewardsCount.rows[0].total,
        durationDays,
        ownerTrust: ownerRow.trust_score,
        ownerKyc: ownerRow.kyc_status,
        ownerCreatedAt: ownerRow.created_at,
        startDate: start,
      });
      sets.push(`ai_success_score = ${add(prediction.score)}`);
      sets.push(`fraud_risk_score = ${add(fraud.score)}`);
    }

    const idParam = add(req.params.id);
    const { rows } = await query(
      `update projects set ${sets.join(', ')} where id = ${idParam} returning *`,
      params,
    );

    const updatedProject = rows[0];

    if (prediction) {
      await savePrediction(pool, rows[0].id, prediction);
      if (fraud.score >= 60) {
        const existing = await query(
          `select 1 from fraud_flags
            where entity_type = 'project' and entity_id = $1 and review_status = 'pending'`,
          [rows[0].id],
        );
        if (!existing.rowCount) {
          await query(
            `insert into fraud_flags (entity_type, entity_id, risk_score, reason, evidence, model_version)
             values ('project', $1, $2, $3, $4::jsonb, $5)`,
            [rows[0].id, fraud.score, fraud.summary, JSON.stringify(fraud), fraud.model_version],
          );
          await notifyAdmins(pool, {
            type: 'fraud',
            content: `AI cập nhật cảnh báo cho dự án “${rows[0].title}” với rủi ro ${fraud.score}%: ${fraud.summary}`,
            link: '/admin/gian-lan',
          });
        }
      }
    }

    res.json({
      project: mapProject({ ...updatedProject, category_name: categoryName }),
      prediction,
      fraud,
    });
  }),
);

// ============================================================
// POST /api/projects/:id/close
// ============================================================
router.post(
  '/:id/close',
  requireAuth,
  asyncHandler(async (req, res) => {
    await assertOwner(pool, req.params.id, req.user);
    const { outcome } = parse(closeSchema, req.body);

    const currentResult = await query('select * from projects where id = $1', [req.params.id]);
    const current = currentResult.rows[0];
    if (!['draft', 'pending_review', 'active'].includes(current.status)) {
      throw new ApiError(400, 'Chiến dịch đã kết thúc nên không thể đổi trạng thái.');
    }

    const labels = {
      successful: 'Thành công',
      failed: 'Thất bại',
      canceled: 'Đã dừng',
    };

    if (outcome === 'successful') {
      if (current.status !== 'active') {
        throw new ApiError(
          400,
          'Chỉ có thể đánh dấu thành công khi chiến dịch đang gây quỹ và đã đạt ngưỡng 150% mục tiêu.',
        );
      }
      // Chỉ chốt sớm khi tổng cam kết đã đạt ngưỡng thành công (mặc định 150%).
      const result = await settleProject(req.params.id, {
        early: true,
        actorId: req.user.id,
      });
      return res.json({
        project: mapProject(result.project),
        message:
          'Chiến dịch đã đạt ngưỡng thành công và chuyển sang giai đoạn nhận tiền. Email thanh toán kèm mã QR đã được gửi cho nhà tài trợ.',
      });
    }

    if (current.status === 'active') {
      const result = await failProject(req.params.id, {
        status: outcome,
        actorId: req.user.id,
        reason: 'Chủ dự án kết thúc chiến dịch sớm.',
      });
      return res.json({
        project: mapProject(result.project),
        message: `Đã kết thúc chiến dịch với trạng thái ${labels[outcome]}. Các cam kết đã được hủy.`,
      });
    }

    // Bản nháp / chờ duyệt: chỉ đổi trạng thái, chưa phát sinh cam kết.
    const { rows } = await query(
      `update projects
          set status = $1::project_status, completed_at = now(), updated_at = now()
        where id = $2
        returning *`,
      [outcome, req.params.id],
    );
    await notify(pool, rows[0].owner_id, {
      type: 'project',
      content: `Dự án “${rows[0].title}” đã được chuyển sang trạng thái ${labels[outcome]}.`,
      link: `/quan-ly/${rows[0].id}`,
    });
    res.json({
      project: mapProject(rows[0]),
      message: `Đã cập nhật trạng thái: ${labels[outcome]}.`,
    });
  }),
);

// ============================================================
// POST /api/projects/:id/start-implementation
// Chuyển “Đã giải ngân” → “Đang triển khai” và thông báo các bên liên quan.
// ============================================================
router.post(
  '/:id/start-implementation',
  requireAuth,
  asyncHandler(async (req, res) => {
    await assertOwner(pool, req.params.id, req.user);

    const project = await withTransaction(async (client) => {
      const current = await client.query('select * from projects where id = $1 for update', [req.params.id]);
      if (!current.rowCount) throw new ApiError(404, 'Không tìm thấy dự án.');
      const row = current.rows[0];

      if (row.status === 'in_progress') {
        throw new ApiError(400, 'Dự án đã ở trạng thái “Đang triển khai”.');
      }
      if (row.status !== 'disbursed') {
        throw new ApiError(400, 'Chỉ dự án đã giải ngân mới có thể bắt đầu triển khai.');
      }

      const updated = await client.query(
        `update projects
            set status = 'in_progress', updated_at = now()
          where id = $1
          returning *`,
        [req.params.id],
      );

      const next = updated.rows[0];
      await notifyStakeholders(client, next, {
        type: 'project',
        content: `Dự án “${next.title}” đã chuyển sang trạng thái “Đang triển khai”. Chủ dự án sẽ cập nhật tiến độ và kết quả thực hiện.`,
        ownerContent: `Dự án “${next.title}” đã chuyển sang trạng thái “Đang triển khai”.`,
        adminContent: `Dự án “${next.title}” đã chuyển sang trạng thái “Đang triển khai”.`,
        adminLink: '/admin/du-an',
        actorId: req.user.id,
      });

      return next;
    });

    res.json({
      project: mapProject(project),
      message: 'Dự án đã chuyển sang trạng thái “Đang triển khai”.',
    });
  }),
);

// ============================================================
// POST /api/projects/:id/updates
// ============================================================
router.post(
  '/:id/updates',
  requireAuth,
  asyncHandler(async (req, res) => {
    await assertCanManage(pool, req.params.id, req.user);
    const body = parse(updatePostSchema, req.body);
    body.content = sanitizeRichText(body.content);
    if (stripHtml(body.content).length < 10) {
      throw new ApiError(400, 'Nội dung bản tin tối thiểu 10 ký tự.');
    }
    const imageUrls = body.image_urls.map((value) => normalizeContentImage(value));

    const { rows } = await query(
      `insert into project_updates (project_id, author_id, title, content, image_urls)
       values ($1, $2, $3, $4, $5::jsonb) returning *`,
      [req.params.id, req.user.id, body.title, body.content, JSON.stringify(imageUrls)],
    );

    const project = await query(
      `select title, owner_id, status from projects where id = $1`,
      [req.params.id],
    );
    const projectRow = project.rows[0];
    await notifyAudience(pool, req.params.id, {
      type: 'update',
      content: `Dự án “${projectRow.title}” vừa có bản tin mới: ${body.title}.`,
      link: `/du-an/${req.params.id}`,
      excludeUserId: req.user.id,
    });

    res.status(201).json({ update: { ...rows[0], author_name: req.user.full_name } });
  }),
);

// ============================================================
// POST /api/projects/:id/comments
// ============================================================
router.post(
  '/:id/comments',
  requireAuth,
  asyncHandler(async (req, res) => {
    const body = parse(commentSchema, req.body);
    const project = await query('select id, title, owner_id from projects where id = $1', [req.params.id]);
    if (!project.rowCount) throw new ApiError(404, 'Không tìm thấy dự án.');

    const collab = await query(
      `select 1 from project_collaborators
        where project_id = $1 and user_id = $2 and accepted_at is not null`,
      [req.params.id, req.user.id],
    );
    const userRole =
      project.rows[0].owner_id === req.user.id
        ? 'owner'
        : collab.rowCount > 0
          ? 'collaborator'
          : 'backer';

    let parent = null;
    if (body.parent_comment_id) {
      const p = await query('select id, user_id from comments where id = $1 and project_id = $2', [
        body.parent_comment_id,
        req.params.id,
      ]);
      if (!p.rowCount) throw new ApiError(400, 'Bình luận được trả lời không hợp lệ.');
      parent = p.rows[0];
    }

    const { rows } = await query(
      `insert into comments (project_id, user_id, parent_comment_id, content)
       values ($1, $2, $3, $4) returning *`,
      [req.params.id, req.user.id, body.parent_comment_id || null, body.content],
    );

    const link = `/du-an/${req.params.id}`;
    if (project.rows[0].owner_id !== req.user.id) {
      await notify(pool, project.rows[0].owner_id, {
        type: 'comment',
        content: `${req.user.full_name} vừa bình luận trong dự án “${project.rows[0].title}”.`,
        link,
      });
    }
    if (parent && parent.user_id !== req.user.id) {
      await notify(pool, parent.user_id, {
        type: 'comment',
        content: `${req.user.full_name} đã trả lời bình luận của bạn trong dự án “${project.rows[0].title}”.`,
        link,
      });
    }

    res.status(201).json({
      comment: {
        ...rows[0],
        user_name: req.user.full_name,
        user_avatar: req.user.avatar_url,
        user_role: userRole,
      },
    });
  }),
);

// ============================================================
// FOLLOW / UNFOLLOW
// ============================================================
router.post(
  '/:id/follow',
  requireAuth,
  asyncHandler(async (req, res) => {
    const project = await query('select id, status from projects where id = $1', [req.params.id]);
    if (!project.rowCount) throw new ApiError(404, 'Không tìm thấy dự án.');
    await query(
      `insert into follows (user_id, project_id) values ($1, $2)
       on conflict (user_id, project_id) do nothing`,
      [req.user.id, req.params.id],
    );
    res.json({ following: true, message: 'Đã theo dõi dự án.' });
  }),
);

router.delete(
  '/:id/follow',
  requireAuth,
  asyncHandler(async (req, res) => {
    await query('delete from follows where user_id = $1 and project_id = $2', [req.user.id, req.params.id]);
    res.json({ following: false, message: 'Đã bỏ theo dõi dự án.' });
  }),
);

// ============================================================
// REPORT
// ============================================================
router.post(
  '/:id/reports',
  requireAuth,
  asyncHandler(async (req, res) => {
    const body = parse(reportSchema, req.body);
    const project = await query('select id, title, owner_id from projects where id = $1', [req.params.id]);
    if (!project.rowCount) throw new ApiError(404, 'Không tìm thấy dự án.');
    if (project.rows[0].owner_id === req.user.id) throw new ApiError(400, 'Bạn không thể báo cáo dự án của mình.');

    const existed = await query(
      `select 1 from reports where project_id = $1 and reporter_id = $2 and status = 'open'`,
      [req.params.id, req.user.id],
    );
    if (existed.rowCount) throw new ApiError(409, 'Bạn đã báo cáo dự án này và đang chờ xử lý.');

    const { rows } = await query(
      `insert into reports (project_id, reporter_id, reason) values ($1, $2, $3) returning *`,
      [req.params.id, req.user.id, body.reason],
    );

    await notifyAdmins(pool, {
      type: 'report',
      content: `Báo cáo mới cho dự án “${project.rows[0].title}” từ ${req.user.full_name}.`,
      link: '/admin/gian-lan',
    });

    res.status(201).json({ report: rows[0], message: 'Đã gửi báo cáo, admin sẽ xem xét sớm.' });
  }),
);

// ============================================================
// POST /api/projects/:id/pledges — ghi nhận cam kết tài trợ
// Nhà tài trợ chỉ cần đăng nhập; chưa thanh toán ở bước này.
// ============================================================
router.post(
  '/:id/pledges',
  requireAuth,
  asyncHandler(async (req, res) => {
    const body = parse(pledgeSchema, req.body);
    if (req.user.role === 'admin') throw new ApiError(403, 'Quản trị viên không thực hiện tài trợ.');
    const ipAddress = clientIp(req);

    const result = await withTransaction(async (client) => {
      const projectResult = await client.query('select * from projects where id = $1 for update', [req.params.id]);
      if (!projectResult.rowCount) throw new ApiError(404, 'Không tìm thấy dự án.');
      const project = projectResult.rows[0];

      if (project.owner_id === req.user.id) throw new ApiError(400, 'Bạn không thể tài trợ chính dự án của mình.');
      if (project.status === 'suspended') {
        throw new ApiError(400, 'Dự án đang tạm ngưng vì chủ dự án bị khóa tài khoản. Vui lòng quay lại sau.', {
          code: 'PROJECT_SUSPENDED',
        });
      }
      if (project.status !== 'active') throw new ApiError(400, 'Dự án không ở trạng thái đang gây quỹ.');
      if (project.end_date < today()) throw new ApiError(400, 'Chiến dịch đã hết hạn.');

      const existed = await client.query(
        'select id from pledges where project_id = $1 and backer_id = $2',
        [req.params.id, req.user.id],
      );
      if (existed.rowCount) {
        throw new ApiError(409, 'Bạn đã cam kết tài trợ cho dự án này. Mỗi nhà tài trợ chỉ được cam kết một lần cho mỗi dự án.', {
          code: 'ALREADY_PLEDGED',
        });
      }

      let reward = null;
      if (body.reward_id) {
        const rewardResult = await client.query(
          'select * from rewards where id = $1 and project_id = $2 for update',
          [body.reward_id, req.params.id],
        );
        if (!rewardResult.rowCount) throw new ApiError(400, 'Gói tài trợ không hợp lệ.');
        reward = rewardResult.rows[0];
        if (body.amount < Number(reward.min_amount)) {
          throw new ApiError(400, `Gói “${reward.title}” yêu cầu tối thiểu ${Number(reward.min_amount).toLocaleString('vi-VN')}đ.`);
        }
        if (Number(reward.quantity_available) - Number(reward.quantity_claimed) <= 0) {
          throw new ApiError(400, 'Gói tài trợ đã hết suất.');
        }
      }

      const fraud = await fraudScoreForPledge({
        backerId: req.user.id,
        projectId: req.params.id,
        amount: body.amount,
        isAnonymous: body.is_anonymous,
        trustScore: req.user.trust_score,
        kycStatus: req.user.kyc_status,
        backerCreatedAt: req.user.created_at,
        method: 'VNPay',
        ipAddress,
      });
      const risk = Number(fraud.score) || 0;

      let pledge;
      try {
        const pledgeResult = await client.query(
          `insert into pledges
             (project_id, backer_id, reward_id, amount, is_anonymous, status,
              commitment_accepted_at, ip_address)
           values ($1, $2, $3, $4, $5, 'committed', now(), $6::inet)
           returning *`,
          [req.params.id, req.user.id, body.reward_id || null, body.amount, body.is_anonymous, ipAddress],
        );
        pledge = pledgeResult.rows[0];
      } catch (err) {
        if (err?.code === '23505') {
          throw new ApiError(409, 'Bạn đã cam kết tài trợ cho dự án này. Mỗi nhà tài trợ chỉ được cam kết một lần cho mỗi dự án.', {
            code: 'ALREADY_PLEDGED',
          });
        }
        throw err;
      }

      const updated = await client.query('select * from projects where id = $1', [req.params.id]);
      return { pledge, project: updated.rows[0], risk, fraud };
    });

    // Gọi sau khi transaction đã commit: việc khóa tài khoản (nếu tái phạm)
    // không nằm trong cùng transaction với cam kết.
    if (result.risk >= 60) {
      try {
        await handleSuspiciousUser(pool, {
          userId: req.user.id,
          reason: result.fraud.summary,
          riskScore: result.risk,
          signals: result.fraud.signals,
          entityType: 'pledge',
          entityId: result.pledge.id,
          modelVersion: result.fraud.model_version,
        });
      } catch (err) {
        console.error('[fraud] Không gắn cờ được cam kết:', err.message);
      }
    }

    res.status(201).json({
      pledge: { ...result.pledge, amount: Number(result.pledge.amount) },
      project: mapProject(result.project),
      risk: result.risk,
      fraud: result.fraud,
      message:
        'Đã ghi nhận cam kết tài trợ. Bạn chưa cần thanh toán ngay — khi dự án đạt ngưỡng thành công và kết thúc gây quỹ, GâyQuỹ+ sẽ gửi email kèm mã QR thanh toán trong 5 ngày.',
    });
  }),
);

// ============================================================
// REWARDS
// ============================================================
router.post(
  '/:id/rewards',
  requireAuth,
  asyncHandler(async (req, res) => {
    await assertOwner(pool, req.params.id, req.user);
    const body = parse(rewardSchema, req.body);
    const { rows } = await query(
      `insert into rewards (project_id, title, description, min_amount, quantity_available)
       values ($1, $2, $3, $4, $5) returning *`,
      [req.params.id, body.title, body.description || null, body.min_amount, body.quantity_available],
    );
    res.status(201).json({ reward: mapReward(rows[0]) });
  }),
);

router.patch(
  '/:id/rewards/:rewardId',
  requireAuth,
  asyncHandler(async (req, res) => {
    await assertOwner(pool, req.params.id, req.user);
    const body = parse(rewardPatchSchema, req.body);
    const existing = await query('select * from rewards where id = $1 and project_id = $2', [
      req.params.rewardId,
      req.params.id,
    ]);
    if (!existing.rowCount) throw new ApiError(404, 'Không tìm thấy gói tài trợ.');

    const nextAvailable = body.quantity_available ?? Number(existing.rows[0].quantity_available);
    if (nextAvailable < Number(existing.rows[0].quantity_claimed)) {
      throw new ApiError(400, 'Số suất không được nhỏ hơn số đã nhận.');
    }

    const params = [];
    const add = (value) => {
      params.push(value);
      return `$${params.length}`;
    };
    const sets = [];
    for (const key of ['title', 'description', 'min_amount', 'quantity_available']) {
      if (body[key] !== undefined) sets.push(`${key} = ${add(body[key])}`);
    }
    if (!sets.length) throw new ApiError(400, 'Không có trường nào cần cập nhật.');
    const idParam = add(req.params.rewardId);

    const { rows } = await query(`update rewards set ${sets.join(', ')} where id = ${idParam} returning *`, params);
    res.json({ reward: mapReward(rows[0]) });
  }),
);

router.delete(
  '/:id/rewards/:rewardId',
  requireAuth,
  asyncHandler(async (req, res) => {
    await assertOwner(pool, req.params.id, req.user);
    const existing = await query(
      'select quantity_claimed from rewards where id = $1 and project_id = $2',
      [req.params.rewardId, req.params.id],
    );
    if (!existing.rowCount) throw new ApiError(404, 'Không tìm thấy gói tài trợ.');
    if (Number(existing.rows[0].quantity_claimed) > 0) {
      throw new ApiError(400, 'Không thể xoá gói đã có người nhận.');
    }
    await query('delete from rewards where id = $1', [req.params.rewardId]);
    res.status(204).end();
  }),
);

// ============================================================
// COLLABORATORS
// ============================================================
router.get(
  '/:id/collaborators',
  requireAuth,
  asyncHandler(async (req, res) => {
    await assertCanManage(pool, req.params.id, req.user);
    const { rows } = await query(
      `select pc.user_id, pc.role, pc.invited_at, pc.accepted_at, u.full_name, u.email, u.avatar_url
         from project_collaborators pc join users u on u.id = pc.user_id
        where pc.project_id = $1 order by pc.invited_at`,
      [req.params.id],
    );
    res.json({ items: rows });
  }),
);

router.post(
  '/:id/collaborators',
  requireAuth,
  asyncHandler(async (req, res) => {
    const access = await assertOwner(pool, req.params.id, req.user);
    const body = parse(collaboratorSchema, req.body);
    const userResult = await query(
      `select id, full_name, email, role, status, trust_score from users where lower(email) = $1`,
      [body.email.toLowerCase()],
    );
    const invitee = userResult.rows[0];
    if (!invitee) throw new ApiError(404, 'Không tìm thấy người dùng với email này.');
    if (invitee.id === req.user.id || invitee.id === access.project.owner_id) {
      throw new ApiError(400, 'Không thể mời chính chủ dự án.');
    }
    if (invitee.status === 'locked') throw new ApiError(400, 'Tài khoản này đang bị khóa.');
    if (invitee.role === 'admin') throw new ApiError(400, 'Không thể mời quản trị viên làm cộng tác viên.');
    if (Number(invitee.trust_score) < 90) {
      throw new ApiError(403, 'Người này chưa đủ điểm tín nhiệm để làm cộng tác viên.', {
        code: 'TRUST_REQUIRED',
        required: 90,
        current: Number(invitee.trust_score),
      });
    }

    const existed = await query(
      'select 1 from project_collaborators where project_id = $1 and user_id = $2',
      [req.params.id, invitee.id],
    );
    if (existed.rowCount) throw new ApiError(409, 'Người này đã là cộng tác viên hoặc đã được mời.');

    const { rows } = await query(
      `insert into project_collaborators (project_id, user_id, role)
       values ($1, $2, $3) returning *`,
      [req.params.id, invitee.id, body.role],
    );

    const project = await query('select title from projects where id = $1', [req.params.id]);
    await notify(pool, invitee.id, {
      type: 'invite',
      content: `${req.user.full_name} mời bạn cộng tác dự án “${project.rows[0].title}”.`,
      link: '/du-an-cua-toi',
    });

    res.status(201).json({
      invitation: { ...rows[0], full_name: invitee.full_name, email: invitee.email },
      message: 'Đã gửi lời mời cộng tác.',
    });
  }),
);

// Cộng tác viên tự rời dự án. Đặt trước route /:userId để không bị hiểu nhầm "me" là ID.
router.delete(
  '/:id/collaborators/me',
  requireAuth,
  asyncHandler(async (req, res) => {
    const { rows } = await query(
      `select p.title, p.owner_id, pc.role
         from project_collaborators pc
         join projects p on p.id = pc.project_id
        where pc.project_id = $1 and pc.user_id = $2 and pc.accepted_at is not null`,
      [req.params.id, req.user.id],
    );
    if (!rows.length) throw new ApiError(404, 'Bạn không phải cộng tác viên của dự án này.');
    const project = rows[0];

    await query(
      'delete from project_collaborators where project_id = $1 and user_id = $2',
      [req.params.id, req.user.id],
    );

    const link = `/du-an/${req.params.id}`;
    await notifyAdmins(pool, {
      type: 'collab',
      content: `Cộng tác viên ${req.user.full_name} đã rời dự án “${project.title}”.`,
      link,
    });
    await notifyBackers(pool, req.params.id, {
      type: 'collab',
      content: `Cộng tác viên ${req.user.full_name} đã rời dự án “${project.title}”.`,
      link,
      excludeUserId: req.user.id,
    });
    await notify(pool, project.owner_id, {
      type: 'collab',
      content: `Cộng tác viên ${req.user.full_name} đã rời dự án “${project.title}” của bạn.`,
      link: `/quan-ly/${req.params.id}`,
    });
    await notifyOtherCollaborators(pool, req.params.id, {
      type: 'collab',
      content: `Cộng tác viên ${req.user.full_name} đã rời dự án “${project.title}”.`,
      link,
      excludeUserId: req.user.id,
    });

    res.json({ message: 'Đã rời dự án. Chủ dự án, quản trị viên, cộng tác viên và nhà tài trợ đã được thông báo.' });
  }),
);

router.patch(
  '/:id/collaborators/:userId',
  requireAuth,
  asyncHandler(async (req, res) => {
    await assertOwner(pool, req.params.id, req.user);
    const body = parse(z.object({ role: z.enum(['editor', 'moderator']) }), req.body);
    const { rows } = await query(
      `update project_collaborators set role = $1
        where project_id = $2 and user_id = $3 returning *`,
      [body.role, req.params.id, req.params.userId],
    );
    if (!rows.length) throw new ApiError(404, 'Không tìm thấy cộng tác viên.');
    res.json({ collaborator: rows[0] });
  }),
);

router.delete(
  '/:id/collaborators/:userId',
  requireAuth,
  asyncHandler(async (req, res) => {
    const access = await assertOwner(pool, req.params.id, req.user);
    const project = await query('select title, owner_id from projects where id = $1', [req.params.id]);

    const removed = await query(
      `select u.id, u.full_name, u.email
         from project_collaborators pc
         join users u on u.id = pc.user_id
        where pc.project_id = $1 and pc.user_id = $2`,
      [req.params.id, req.params.userId],
    );
    if (!removed.rowCount) throw new ApiError(404, 'Không tìm thấy cộng tác viên.');

    await query(
      'delete from project_collaborators where project_id = $1 and user_id = $2',
      [req.params.id, req.params.userId],
    );

    const projectTitle = project.rows[0]?.title || 'dự án';
    const removedName = removed.rows[0].full_name;
    const link = `/du-an/${req.params.id}`;
    const actorLabel = access.isAdmin ? 'Quản trị viên' : `Chủ dự án ${req.user.full_name}`;
    await notifyAdmins(pool, {
      type: 'collab',
      content: `${actorLabel} đã mời cộng tác viên ${removedName} ra khỏi dự án “${projectTitle}”.`,
      link,
    });
    await notifyBackers(pool, req.params.id, {
      type: 'collab',
      content: `${actorLabel} đã mời cộng tác viên ${removedName} ra khỏi dự án “${projectTitle}”.`,
      link,
      excludeUserId: req.params.userId,
    });
    await notify(pool, req.params.userId, {
      type: 'collab',
      content: `Bạn đã được mời ra khỏi dự án “${projectTitle}”.`,
      link,
    });
    await notifyOtherCollaborators(pool, req.params.id, {
      type: 'collab',
      content: `${actorLabel} đã mời cộng tác viên ${removedName} ra khỏi dự án “${projectTitle}”.`,
      link,
      excludeUserId: req.params.userId,
    });
    if (access.isAdmin && project.rows[0]?.owner_id) {
      await notify(pool, project.rows[0].owner_id, {
        type: 'collab',
        content: `Quản trị viên đã mời cộng tác viên ${removedName} ra khỏi dự án “${projectTitle}”.`,
        link: `/quan-ly/${req.params.id}`,
      });
    }

    res.status(204).end();
  }),
);

// ============================================================
// PAYOUT REQUEST
// ============================================================
router.post(
  '/:id/payouts',
  requireAuth,
  asyncHandler(async (req, res) => {
    await assertOwner(pool, req.params.id, req.user);
    const body = parse(payoutSchema, req.body);

    const result = await withTransaction(async (client) => {
      const projectResult = await client.query('select * from projects where id = $1 for update', [req.params.id]);
      if (!projectResult.rowCount) throw new ApiError(404, 'Không tìm thấy dự án.');
      const project = projectResult.rows[0];
      if (!PAYOUT_READY_STATUSES.includes(project.status)) {
        throw new ApiError(
          400,
          project.status === 'payment_collection'
            ? 'Dự án đang nhận tiền, chưa thể giải ngân. Vui lòng chờ hết hạn thanh toán 5 ngày.'
            : 'Dự án chưa hoàn thành nên chưa thể yêu cầu giải ngân.',
        );
      }

      const paid = await client.query(
        `select coalesce(sum(amount), 0)::numeric as total
           from pledges where project_id = $1 and status = 'paid'`,
        [req.params.id],
      );
      const requested = await client.query(
        `select coalesce(sum(amount), 0)::numeric as total from transactions
          where project_id = $1 and type = 'payout' and status in ('pending', 'success')`,
        [req.params.id],
      );
      const available = Number(paid.rows[0].total) - Number(requested.rows[0].total);
      if (available < 1) {
        throw new ApiError(400, 'Dự án chưa có khoản tiền nào khả dụng để giải ngân.');
      }
      if (body.amount > available) {
        throw new ApiError(400, `Số dư khả dụng chỉ còn ${available.toLocaleString('vi-VN')}đ.`);
      }

      const inserted = await client.query(
        `insert into transactions (project_id, type, amount, method, gateway_ref, status)
         values ($1, 'payout', $2, 'bank_transfer', $3, 'pending') returning *`,
        [req.params.id, body.amount, `PAYOUT-REQ-${Date.now()}-${Math.random().toString(36).slice(2, 8).toUpperCase()}`],
      );

      const amountText = Number(body.amount).toLocaleString('vi-VN');
      await notifyStakeholders(client, project, {
        type: 'payout',
        content: `Dự án “${project.title}” vừa có yêu cầu giải ngân ${amountText}đ đang ở trạng thái “Chờ giải ngân”.`,
        adminContent: `Yêu cầu giải ngân ${amountText}đ cho dự án “${project.title}” đang chờ duyệt.`,
        adminLink: '/admin/giai-ngan',
        actorId: req.user.id,
      });

      return inserted.rows[0];
    });

    res.status(201).json({
      transaction: { ...result, amount: Number(result.amount) },
      message: 'Đã gửi yêu cầu giải ngân. Dự án đang ở trạng thái “Chờ giải ngân”.',
    });
  }),
);

export default router;
