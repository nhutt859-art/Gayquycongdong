import crypto from 'node:crypto';
import { withTransaction } from '../db.js';
import { ApiError } from '../lib/errors.js';
import { notify, notifyAdmins } from './notifications.js';
import { applyTrustEvent } from './trust.js';
import { finalizeCollectionIfResolved } from './project-lifecycle.js';
import { sendPaymentThankYouEmail } from './project-emails.js';
import { buildPaymentUrl, isVnpayConfigured, isVnpayMock } from './vnpay.js';

const amountInVnpayUnits = (amount) => Math.round(Number(amount)) * 100;

function createTransactionRef() {
  return `GQ${Date.now().toString(36).toUpperCase()}${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
}

const money = (value) => `${Number(value || 0).toLocaleString('vi-VN')}đ`;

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
              gateway_payload = $2::jsonb,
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
              gateway_payload = $2::jsonb
        where id = $1 and status = 'pending'`,
      [payment.id, JSON.stringify(payload)],
    );

    return { status: 'ok', payment };
  });
}

/**
 * Tạo (hoặc dùng lại) giao dịch VNPay đang chờ cho một cam kết đã đến hạn.
 * Trả về URL cổng thanh toán. Hàm chỉ cho phép khi dự án đang trong giai đoạn
 * nhận tiền và cam kết chưa quá hạn.
 */
export async function createPledgePayment(pledgeId, { ipAddr = null, baseUrl = null } = {}) {
  return withTransaction(async (client) => {
    const { rows } = await client.query(
      `select pl.id, pl.amount, pl.status, pl.payment_due_at,
              p.id as project_id, p.title as project_title, p.project_code,
              p.status as project_status, p.payment_deadline
         from pledges pl
         join projects p on p.id = pl.project_id
        where pl.id = $1
        for update of pl, p`,
      [pledgeId],
    );
    if (!rows.length) throw new ApiError(404, 'Không tìm thấy cam kết tài trợ.');
    const pledge = rows[0];

    if (pledge.status === 'paid') {
      return {
        alreadyPaid: true,
        pledge,
        project: {
          id: pledge.project_id,
          title: pledge.project_title,
          project_code: pledge.project_code,
        },
      };
    }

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

    let payment = await client.query(
      `select * from transactions
        where pledge_id = $1 and type = 'payment' and status = 'pending'
          and created_at > now() - interval '10 minutes'
        order by created_at desc limit 1`,
      [pledgeId],
    );

    if (!payment.rows.length) {
      const txnRef = createTransactionRef();
      payment = await client.query(
        `insert into transactions (pledge_id, project_id, type, amount, method, gateway_ref, status)
         values ($1, $2, 'payment', $3, 'VNPay', $4, 'pending')
         returning *`,
        [pledgeId, pledge.project_id, pledge.amount, txnRef],
      );
    }

    const transaction = payment.rows[0];
    if (!isVnpayConfigured() && !isVnpayMock()) {
      throw new ApiError(503, 'Cổng thanh toán VNPay chưa được cấu hình.');
    }

    const paymentUrl = buildPaymentUrl({
      amount: pledge.amount,
      txnRef: transaction.gateway_ref,
      ipAddr,
      orderInfo: `Thanh toan cam ket du an ${pledge.project_code}`,
      baseUrl,
    });

    return {
      alreadyPaid: false,
      pledge,
      project: {
        id: pledge.project_id,
        title: pledge.project_title,
        project_code: pledge.project_code,
      },
      transaction,
      paymentUrl,
      txnRef: transaction.gateway_ref,
      paymentMode: isVnpayMock() ? 'mock' : 'vnpay',
    };
  });
}

export { amountInVnpayUnits };
