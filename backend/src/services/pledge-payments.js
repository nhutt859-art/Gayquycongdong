import crypto from 'node:crypto';
import { withTransaction } from '../db.js';
import { ApiError } from '../lib/errors.js';
import { expiryFromNow, hashToken, newOtp } from '../lib/tokens.js';
import { notify, notifyAdmins } from './notifications.js';
import { applyTrustEvent } from './trust.js';
import { finalizeCollectionIfResolved } from './project-lifecycle.js';
import { sendPaymentThankYouEmail } from './project-emails.js';
import { devLinkEnabled, emailLayout, escapeHtml } from './email.js';
import { sendMail } from './mailer.js';
import { buildPaymentUrl, isVnpayConfigured, isVnpayMock } from './vnpay.js';

const amountInVnpayUnits = (amount) => Math.round(Number(amount)) * 100;

const PAYMENT_OTP_TTL_MINUTES = 10;
const PAYMENT_OTP_MAX_ATTEMPTS = 5;

const BANK_NAMES = {
  VIETCOMBANK: 'Vietcombank',
  SACOMBANK: 'Sacombank',
  ACB: 'ACB',
  NCB: 'NCB',
};

function createTransactionRef() {
  return `GQ${Date.now().toString(36).toUpperCase()}${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
}

const money = (value) => `${Number(value || 0).toLocaleString('vi-VN')}đ`;

const bankName = (code) => BANK_NAMES[String(code || '').toUpperCase()] || String(code || '');

/** Che bớt email để hiển thị trên màn hình xác thực OTP. */
function maskEmail(email) {
  const [name, domain] = String(email || '').split('@');
  if (!domain || !name) return String(email || '');
  const visible = name.slice(0, Math.min(2, name.length));
  return `${visible}${'*'.repeat(Math.max(2, name.length - visible.length))}@${domain}`;
}

const projectOf = (pledge) => ({
  id: pledge.project_id,
  title: pledge.project_title,
  project_code: pledge.project_code,
});

const sponsorOf = (pledge) => ({
  full_name: pledge.backer_name || '',
  phone: pledge.backer_phone || '',
  email: pledge.backer_email || '',
});

function assertPledgeAccess(pledge, actor) {
  if (!actor) return;
  if (pledge.backer_id !== actor.id && actor.role !== 'admin') {
    throw new ApiError(403, 'Bạn không có quyền thanh toán cam kết này.');
  }
}

/** Kiểm tra cam kết còn trong thời gian được thanh toán trực tuyến hay không. */
function assertPayable(pledge) {
  if (pledge.status === 'committed') {
    throw new ApiError(
      400,
      'Dự án chưa kết thúc gây quỹ. Bạn chỉ thanh toán sau khi dự án đạt ngưỡng thành công.',
      { code: 'PAYMENT_NOT_OPEN' },
    );
  }
  if (pledge.status === 'defaulted') {
    throw new ApiError(400, 'Cam kết đã quá hạn thanh toán nên không thể thanh toán trực tuyến.', {
      code: 'PAYMENT_OVERDUE',
    });
  }
  if (pledge.status === 'canceled' || pledge.project_status === 'failed') {
    throw new ApiError(400, 'Dự án đã kết thúc nên cam kết này không cần thanh toán.', {
      code: 'PAYMENT_CLOSED',
    });
  }
  if (pledge.project_status !== 'payment_collection') {
    throw new ApiError(400, 'Dự án chưa mở cổng thanh toán.', { code: 'PAYMENT_NOT_OPEN' });
  }
  if (pledge.payment_deadline && new Date(pledge.payment_deadline).getTime() <= Date.now()) {
    throw new ApiError(400, 'Đã hết hạn thanh toán cam kết.', { code: 'PAYMENT_OVERDUE' });
  }
}

/** Nội dung đơn VNPay: tự điền mã/tên dự án, không dấu theo yêu cầu của cổng. */
export function vnpayOrderInfo(pledge) {
  const code = pledge?.project_code || pledge?.project_id || '';
  const title = pledge?.project_title || pledge?.title || '';
  return `Thanh toan cam ket du an ${code} - ${title}`
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .replace(/[^a-zA-Z0-9 .,_-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 255);
}

async function loadPayment(client, txnRef) {
  const { rows } = await client.query(
    `select t.*,
            pl.status as pledge_status,
            pl.backer_id,
            pl.payment_due_at,
            pl.project_id as pledge_project_id,
            p.owner_id,
            p.title as project_title,
            p.project_code,
            p.status as project_status,
            p.payment_deadline,
            u.full_name as backer_name,
            u.email as backer_email
       from transactions t
       join pledges pl on pl.id = t.pledge_id
       join projects p on p.id = t.project_id
       join users u on u.id = pl.backer_id
      where t.gateway_ref = $1 and t.type = 'payment'
      for update of t, pl`,
    [txnRef],
  );
  return rows[0] || null;
}

/** Tải cam kết kèm thông tin dự án và nhà tài trợ; khoá dòng để tránh tạo trùng giao dịch. */
async function loadPledge(client, pledgeId, actor = null) {
  const { rows } = await client.query(
    `select pl.id, pl.amount, pl.status, pl.payment_due_at, pl.backer_id,
            p.id as project_id, p.title as project_title, p.project_code,
            p.status as project_status, p.payment_deadline,
            u.full_name as backer_name, u.phone as backer_phone, u.email as backer_email
       from pledges pl
       join projects p on p.id = pl.project_id
       join users u on u.id = pl.backer_id
      where pl.id = $1
      for update of pl, p`,
    [pledgeId],
  );
  if (!rows.length) throw new ApiError(404, 'Không tìm thấy cam kết tài trợ.');
  const pledge = rows[0];
  assertPledgeAccess(pledge, actor);
  return pledge;
}

/**
 * Dùng lại giao dịch đang chờ trong 10 phút, hoặc tạo mới.
 * Các giao dịch chờ quá cũ được đánh dấu thất bại để không tồn tại nhiều phiên song song.
 */
async function ensurePendingTransaction(client, pledge) {
  await client.query(
    `update transactions
        set status = 'failed',
            gateway_payload = coalesce(gateway_payload, '{}'::jsonb) || '{"expired": true}'::jsonb
      where pledge_id = $1 and type = 'payment' and status = 'pending'
        and created_at <= now() - interval '10 minutes'`,
    [pledge.id],
  );

  const existing = await client.query(
    `select * from transactions
      where pledge_id = $1 and type = 'payment' and status = 'pending'
      order by created_at desc limit 1`,
    [pledge.id],
  );
  if (existing.rows.length) return existing.rows[0];

  const txnRef = createTransactionRef();
  const inserted = await client.query(
    `insert into transactions (pledge_id, project_id, type, amount, method, gateway_ref, status)
     values ($1, $2, 'payment', $3, 'VNPay', $4, 'pending')
     returning *`,
    [pledge.id, pledge.project_id, pledge.amount, txnRef],
  );
  return inserted.rows[0];
}

/**
 * Mở phiên thanh toán cho một cam kết đã đến hạn: kiểm tra quyền/trạng thái và
 * tạo hoặc dùng lại giao dịch đang chờ. Không dựng URL cổng thanh toán.
 */
export async function openPledgePayment(pledgeId, { actor = null } = {}) {
  return withTransaction(async (client) => {
    const pledge = await loadPledge(client, pledgeId, actor);

    if (pledge.status === 'paid') {
      return {
        alreadyPaid: true,
        pledge,
        project: projectOf(pledge),
        sponsor: sponsorOf(pledge),
      };
    }

    assertPayable(pledge);
    const transaction = await ensurePendingTransaction(client, pledge);

    return {
      alreadyPaid: false,
      pledge,
      project: projectOf(pledge),
      sponsor: sponsorOf(pledge),
      transaction,
    };
  });
}

/**
 * Xác nhận thanh toán thành công. Idempotent: gọi lại nhiều lần (Return + IPN)
 * cũng chỉ cộng tiền một lần nhờ khoá dòng transaction + pledge.
 *
 * Chỉ cộng điểm tín nhiệm khi thanh toán thực sự thành công (+0,5 điểm, tối đa
 * 5 điểm/tháng). Cam kết quá hạn được đánh dấu `defaulted` bởi scheduler; nếu
 * VNPay vẫn báo tiền về (trường hợp callback đến muộn), khoản tiền vẫn được ghi
 * nhận và quản trị viên được thông báo để đối soát.
 */
export async function finalizeVnpayPayment(txnRef, payload = {}) {
  const outcome = await withTransaction(async (client) => {
    const payment = await loadPayment(client, txnRef);
    if (!payment) return { status: 'not_found' };

    if (payment.status === 'success' || payment.pledge_status === 'paid') {
      return { status: 'already', payment };
    }

    if (payload.vnp_Amount !== undefined && Number(payload.vnp_Amount) !== amountInVnpayUnits(payment.amount)) {
      return { status: 'amount_mismatch', payment };
    }

    if (payment.pledge_status === 'canceled' || payment.project_status === 'failed') {
      return { status: 'expired', payment };
    }
    if (!['payment_due', 'defaulted'].includes(payment.pledge_status)) {
      return { status: 'not_payable', payment };
    }

    const wasDefaulted = payment.pledge_status === 'defaulted';

    await client.query(
      `update pledges
          set status = 'paid',
              paid_at = now(),
              updated_at = now()
        where id = $1 and status <> 'paid'`,
      [payment.pledge_id],
    );

    await client.query(
      `update transactions
          set status = 'success',
              gateway_payload = coalesce(gateway_payload, '{}'::jsonb) || $2::jsonb,
              processed_at = now()
        where id = $1 and status <> 'success'`,
      [payment.id, JSON.stringify(payload)],
    );

    await notify(client, payment.owner_id, {
      type: 'pledge',
      content: `Bạn vừa nhận được khoản tài trợ ${money(payment.amount)} cho “${payment.project_title}”.`,
      link: `/du-an/${payment.project_id}`,
    });

    if (!wasDefaulted) {
      await applyTrustEvent(client, {
        userId: payment.backer_id,
        reason: 'pledge_paid',
        referenceId: payment.pledge_id,
        note: `Tài trợ ${money(payment.amount)} cho chiến dịch “${payment.project_title}”.`,
        createdAt: new Date(),
      });
    }

    await notify(client, payment.backer_id, {
      type: 'payment',
      content: `Thanh toán ${money(payment.amount)} cho dự án “${payment.project_title}” đã thành công. Cảm ơn bạn!`,
      link: `/du-an/${payment.project_id}`,
    });

    if (wasDefaulted) {
      await notifyAdmins(client, {
        type: 'payment',
        content: `Khoản thanh toán muộn ${money(payment.amount)} của ${payment.backer_name} cho dự án “${payment.project_title}” (${payment.project_code}) đã được ghi nhận sau hạn. Cần đối soát giải ngân.`,
        link: '/admin/giai-ngan',
      });
    }

    return {
      status: 'ok',
      wasDefaulted,
      payment: { ...payment, status: 'success', pledge_status: 'paid' },
    };
  });

  if (outcome.status === 'ok') {
    await sendPaymentThankYouEmail({
      project: {
        id: outcome.payment.project_id,
        title: outcome.payment.project_title,
        project_code: outcome.payment.project_code,
      },
      pledge: { id: outcome.payment.pledge_id, amount: outcome.payment.amount },
      backer: { full_name: outcome.payment.backer_name, email: outcome.payment.backer_email },
    });

    try {
      const completion = await finalizeCollectionIfResolved(outcome.payment.project_id);
      return { ...outcome, completion };
    } catch (err) {
      console.error('[payment] Không chốt được giai đoạn nhận tiền:', err.message);
    }
  }

  return outcome;
}

/**
 * Đánh dấu giao dịch thất bại/huỷ; cam kết vẫn giữ trạng thái `payment_due`
 * để nhà tài trợ có thể thử thanh toán lại trong thời hạn 5 ngày.
 */
export async function failVnpayPayment(txnRef, payload = {}) {
  return withTransaction(async (client) => {
    const payment = await loadPayment(client, txnRef);
    if (!payment) return { status: 'not_found' };
    if (payment.status === 'success' || payment.pledge_status === 'paid') {
      return { status: 'already', payment };
    }

    await client.query(
      `update transactions
          set status = 'failed',
              gateway_payload = coalesce(gateway_payload, '{}'::jsonb) || $2::jsonb
        where id = $1 and status = 'pending'`,
      [payment.id, JSON.stringify(payload)],
    );

    return { status: 'ok', payment };
  });
}

/** Tạo (hoặc dùng lại) giao dịch VNPay đang chờ và dựng URL cổng thanh toán. */
export async function createPledgePayment(pledgeId, { ipAddr = null, baseUrl = null, actor = null } = {}) {
  const session = await openPledgePayment(pledgeId, { actor });
  if (session.alreadyPaid) return session;

  if (!isVnpayConfigured() && !isVnpayMock()) {
    throw new ApiError(503, 'Cổng thanh toán VNPay chưa được cấu hình.');
  }

  const paymentUrl = buildPaymentUrl({
    amount: session.pledge.amount,
    txnRef: session.transaction.gateway_ref,
    ipAddr,
    orderInfo: vnpayOrderInfo(session.pledge),
    baseUrl,
  });

  return {
    ...session,
    paymentUrl,
    txnRef: session.transaction.gateway_ref,
    paymentMode: isVnpayMock() ? 'mock' : 'vnpay',
  };
}

function buildOtpEmail({ pledge, sponsor, bank, otp }) {
  const amount = money(pledge.amount);
  const title = escapeHtml(pledge.project_title);
  const code = escapeHtml(pledge.project_code || '');
  const bankLabel = escapeHtml(bank.bank_name || bankName(bank.bank_code));
  const cardLast4 = escapeHtml(bank.card_last4);

  const text = [
    `Xin chào ${sponsor.full_name},`,
    '',
    `Bạn đang thanh toán cam kết ${amount} cho dự án “${pledge.project_title}”${pledge.project_code ? ` (${pledge.project_code})` : ''}.`,
    `Ngân hàng: ${bankName(bank.bank_code)} · Thẻ: ****${bank.card_last4}`,
    '',
    `MÃ XÁC NHẬN (OTP) CỦA BẠN LÀ: ${otp}`,
    '',
    `Mã gồm 6 chữ số và có hiệu lực trong ${PAYMENT_OTP_TTL_MINUTES} phút.`,
    'Nhập mã này vào màn hình xác thực thanh toán trên trang web.',
    'Không chia sẻ mã này với bất kỳ ai. Nếu không phải bạn thực hiện, hãy bỏ qua email này.',
  ].join('\n');

  const html = emailLayout({
    title: 'Xác nhận thanh toán cam kết',
    intro: `Xin chào <b>${escapeHtml(sponsor.full_name)}</b>, bạn đang thanh toán cam kết <b>${amount}</b> cho dự án <b>${title}</b>${code ? ` (${code})` : ''}.`,
    otpCode: otp,
    extraHtml: `
      <div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:14px;padding:16px">
        <div style="font-size:12px;font-weight:700;color:#64748b;letter-spacing:.6px;text-transform:uppercase;margin-bottom:8px">Thông tin thanh toán</div>
        <div style="font-size:13px;color:#334155;line-height:1.8">
          <div>Ngân hàng: <b>${bankLabel}</b></div>
          <div>Thẻ: <b>****${cardLast4}</b></div>
          <div>Chủ thẻ: <b>${escapeHtml(bank.cardholder_name)}</b></div>
          <div>Số tiền: <b>${amount}</b></div>
        </div>
      </div>`,
    footer: `Mã OTP có hiệu lực trong ${PAYMENT_OTP_TTL_MINUTES} phút. Không chia sẻ mã này với bất kỳ ai.`,
  });

  return {
    subject: `[GâyQuỹ+] Mã OTP thanh toán ${amount} cho dự án ${pledge.project_title}`,
    text,
    html,
  };
}

/**
 * Gửi OTP xác thực thanh toán tới email nhà tài trợ đã nhập.
 * Chỉ lưu hash OTP và 4 số cuối của thẻ trong `gateway_payload`.
 */
export async function sendPaymentOtp(pledgeId, { sponsor, bank, actor = null }) {
  const prepared = await withTransaction(async (client) => {
    const pledge = await loadPledge(client, pledgeId, actor);
    if (pledge.status === 'paid') {
      throw new ApiError(400, 'Cam kết này đã được thanh toán.');
    }
    assertPayable(pledge);

    const transaction = await ensurePendingTransaction(client, pledge);
    const otp = newOtp();
    const expiresAt = expiryFromNow(PAYMENT_OTP_TTL_MINUTES);
    const now = new Date();
    const previous = transaction.gateway_payload?.payment_session || {};

    const paymentSession = {
      ...previous,
      method: 'VNPay',
      mode: 'mock',
      sponsor: {
        full_name: sponsor.full_name,
        phone: sponsor.phone,
        email: sponsor.email,
      },
      bank: {
        bank_code: bank.bank_code,
        bank_name: bankName(bank.bank_code),
        card_last4: String(bank.card_number).slice(-4),
        cardholder_name: bank.cardholder_name,
        issue_date: bank.issue_date,
      },
      otp_hash: hashToken(otp),
      otp_expires_at: expiresAt.toISOString(),
      otp_sent_at: now.toISOString(),
      otp_attempts: 0,
    };

    const payload = { ...(transaction.gateway_payload || {}), payment_session: paymentSession };
    await client.query(
      `update transactions
          set gateway_payload = $2::jsonb,
              method = 'VNPay'
        where id = $1`,
      [transaction.id, JSON.stringify(payload)],
    );

    return {
      pledge,
      transaction: { ...transaction, gateway_payload: payload },
      otp,
      expiresAt,
      paymentSession,
    };
  });

  let delivery = { delivered: false, transport: 'unknown' };
  try {
    delivery = await sendMail({
      to: sponsor.email,
      ...buildOtpEmail({
        pledge: prepared.pledge,
        sponsor,
        bank: prepared.paymentSession.bank,
        otp: prepared.otp,
      }),
    });
  } catch (err) {
    console.error('[payment] Không gửi được OTP thanh toán:', err.message);
    throw new ApiError(
      502,
      'Không gửi được mã OTP tới email đã nhập. Vui lòng kiểm tra địa chỉ email và thử lại.',
    );
  }

  return {
    sent: true,
    delivered: Boolean(delivery.delivered),
    transport: delivery.transport || null,
    masked_email: maskEmail(sponsor.email),
    expires_at: prepared.expiresAt.toISOString(),
    dev_otp: devLinkEnabled() ? prepared.otp : undefined,
    sponsor: {
      full_name: sponsor.full_name,
      phone: sponsor.phone,
      email: sponsor.email,
    },
    bank: { ...prepared.paymentSession.bank },
  };
}

function safeEqualHex(a, b) {
  const left = Buffer.from(String(a || ''), 'hex');
  const right = Buffer.from(String(b || ''), 'hex');
  return left.length === right.length && crypto.timingSafeEqual(left, right);
}

function paymentSuccessPayload(transaction, session) {
  const bank = session?.bank || {};
  const sponsor = session?.sponsor || {};
  const paidAt = new Date().toISOString();

  return {
    status: 'success',
    transaction: {
      id: transaction.id,
      gateway_ref: transaction.gateway_ref,
      amount: Number(transaction.amount),
      method: transaction.method || 'VNPay',
      status: 'success',
      paid_at: paidAt,
    },
    payment: {
      amount: Number(transaction.amount),
      fee: 0,
      total: Number(transaction.amount),
      method: 'VNPay',
      bank_code: bank.bank_code || null,
      bank_name: bank.bank_name || null,
      card_last4: bank.card_last4 || null,
      cardholder_name: bank.cardholder_name || null,
      issue_date: bank.issue_date || null,
      order_info: vnpayOrderInfo({
        project_code: transaction.project_code,
        project_title: transaction.project_title,
      }),
    },
    project: {
      id: transaction.project_id,
      title: transaction.project_title,
      project_code: transaction.project_code,
    },
    pledge: {
      id: transaction.pledge_id,
      amount: Number(transaction.amount),
      status: 'paid',
      paid_at: paidAt,
    },
    investor: {
      full_name: sponsor.full_name || null,
      phone: sponsor.phone || null,
      email: sponsor.email || null,
    },
  };
}

/**
 * Xác thực OTP và hoàn tất thanh toán mô phỏng.
 * Sai OTP được đếm vào `otp_attempts`; quá 5 lần phải gửi lại mã mới.
 */
export async function verifyPaymentOtp(pledgeId, { otp, actor = null }) {
  const prepared = await withTransaction(async (client) => {
    const { rows } = await client.query(
      `select t.*,
              pl.status as pledge_status,
              pl.amount as pledge_amount,
              pl.backer_id,
              p.id as project_id,
              p.title as project_title,
              p.project_code,
              u.full_name as backer_name,
              u.phone as backer_phone,
              u.email as backer_email
         from transactions t
         join pledges pl on pl.id = t.pledge_id
         join projects p on p.id = t.project_id
         join users u on u.id = pl.backer_id
        where t.pledge_id = $1 and t.type = 'payment'
        order by t.created_at desc
        limit 1
        for update of t, pl`,
      [pledgeId],
    );
    if (!rows.length) throw new ApiError(404, 'Không tìm thấy phiên thanh toán.');

    const transaction = rows[0];
    assertPledgeAccess(transaction, actor);
    const session = transaction.gateway_payload?.payment_session || null;

    if (transaction.status === 'success' || transaction.pledge_status === 'paid') {
      return { status: 'already', transaction, session };
    }
    if (transaction.status !== 'pending') {
      throw new ApiError(400, 'Phiên thanh toán đã kết thúc. Vui lòng tạo phiên thanh toán mới.');
    }
    if (!session?.otp_hash) {
      throw new ApiError(400, 'Vui lòng yêu cầu mã OTP trước khi xác nhận thanh toán.');
    }
    if (new Date(session.otp_expires_at).getTime() <= Date.now()) {
      throw new ApiError(400, 'Mã OTP đã hết hạn. Vui lòng gửi lại mã mới.');
    }
    if (Number(session.otp_attempts || 0) >= PAYMENT_OTP_MAX_ATTEMPTS) {
      throw new ApiError(429, 'Bạn đã nhập sai OTP quá nhiều lần. Vui lòng gửi lại mã mới.');
    }

    if (!safeEqualHex(hashToken(otp), session.otp_hash)) {
      const attempts = Number(session.otp_attempts || 0) + 1;
      const nextSession = { ...session, otp_attempts: attempts };
      const payload = { ...(transaction.gateway_payload || {}), payment_session: nextSession };
      await client.query(
        `update transactions set gateway_payload = $2::jsonb where id = $1`,
        [transaction.id, JSON.stringify(payload)],
      );
      const left = Math.max(0, PAYMENT_OTP_MAX_ATTEMPTS - attempts);
      throw new ApiError(
        400,
        left > 0
          ? `Mã OTP không đúng. Bạn còn ${left} lần thử.`
          : 'Bạn đã nhập sai OTP quá nhiều lần. Vui lòng gửi lại mã mới.',
      );
    }

    return { status: 'verified', transaction, session };
  });

  if (prepared.status === 'already') {
    return paymentSuccessPayload(prepared.transaction, prepared.session);
  }

  const outcome = await finalizeVnpayPayment(prepared.transaction.gateway_ref, {
    mode: 'mock',
    channel: 'web',
    gateway: 'VNPay',
    vnp_Amount: String(amountInVnpayUnits(prepared.transaction.amount)),
    vnp_ResponseCode: '00',
    vnp_TransactionStatus: '00',
    verified_at: new Date().toISOString(),
  });

  if (!['ok', 'already'].includes(outcome.status)) {
    const messages = {
      expired: 'Cam kết đã hết hạn hoặc dự án đã kết thúc nên không thể thanh toán.',
      not_payable: 'Cam kết không còn ở trạng thái có thể thanh toán.',
      amount_mismatch: 'Số tiền thanh toán không khớp với cam kết.',
      not_found: 'Không tìm thấy giao dịch thanh toán.',
    };
    throw new ApiError(400, messages[outcome.status] || 'Không thể hoàn tất thanh toán.');
  }

  return paymentSuccessPayload(prepared.transaction, prepared.session);
}

/** Huỷ phiên thanh toán đang chờ; cam kết vẫn ở trạng thái `payment_due`. */
export async function cancelPledgePayment(pledgeId, { actor = null, reason = 'user_canceled' } = {}) {
  return withTransaction(async (client) => {
    const pledge = await loadPledge(client, pledgeId, actor);
    if (pledge.status === 'paid') return { status: 'already' };

    const { rows } = await client.query(
      `select * from transactions
        where pledge_id = $1 and type = 'payment' and status = 'pending'
        order by created_at desc limit 1
        for update`,
      [pledgeId],
    );
    if (!rows.length) return { status: 'none' };

    const transaction = rows[0];
    const payload = {
      ...(transaction.gateway_payload || {}),
      canceled_at: new Date().toISOString(),
      cancel_reason: reason,
    };

    await client.query(
      `update transactions
          set status = 'failed',
              gateway_payload = $2::jsonb
        where id = $1 and status = 'pending'`,
      [transaction.id, JSON.stringify(payload)],
    );

    return { status: 'canceled', transaction };
  });
}

export { amountInVnpayUnits };
