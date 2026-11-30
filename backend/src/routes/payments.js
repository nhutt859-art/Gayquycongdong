import { Router } from 'express';
import QRCode from 'qrcode';
import { z } from 'zod';
import { query } from '../db.js';
import { ApiError, asyncHandler } from '../lib/errors.js';
import { clientIp } from '../lib/ip.js';
import { canonicalVietnamesePhone } from '../lib/phone.js';
import { parse } from '../lib/validate.js';
import { requireAuth } from '../middleware/auth.js';
import { rateLimit } from '../middleware/rate-limit.js';
import {
  isVnpayConfigured,
  isVnpayMock,
  verifyMockToken,
  verifyVnpayQuery,
  vnpayDate,
} from '../services/vnpay.js';
import {
  amountInVnpayUnits,
  cancelPledgePayment,
  createPledgePayment,
  failVnpayPayment,
  finalizeVnpayPayment,
  sendPaymentOtp,
  verifyPaymentOtp,
  vnpayOrderInfo,
} from '../services/pledge-payments.js';
import { paymentLink, paymentQrUrl, verifyPaymentToken } from '../services/payment-links.js';

const router = Router();

const RESULT_PATH = '/thanh-toan/ket-qua';

const sponsorSchema = z.object({
  full_name: z.string().trim().min(2, 'Vui lòng nhập họ tên nhà tài trợ.').max(120),
  phone: z.string().trim().min(8, 'Vui lòng nhập số điện thoại.').max(30),
  email: z.string().trim().email('Email không hợp lệ.').max(160),
});

const bankSchema = z.object({
  bank_code: z.enum(['VIETCOMBANK', 'SACOMBANK', 'ACB', 'NCB'], {
    message: 'Vui lòng chọn ngân hàng.',
  }),
  card_number: z
    .string()
    .trim()
    .regex(/^\d{12,19}$/, 'Số thẻ phải gồm 12–19 chữ số.'),
  cardholder_name: z.string().trim().min(2, 'Vui lòng nhập tên chủ thẻ.').max(120),
  issue_date: z
    .string()
    .trim()
    .regex(/^(0[1-9]|1[0-2])\/\d{2}$/, 'Ngày phát hành theo định dạng MM/YY.'),
});

const otpSendSchema = z.object({
  sponsor: sponsorSchema,
  bank: bankSchema,
});

const otpVerifySchema = z.object({
  otp: z.string().trim().regex(/^\d{6}$/, 'Mã OTP gồm 6 chữ số.'),
});

function appUrl() {
  return String(process.env.APP_URL || 'https://dacntt-web.vercel.app').replace(/\/+$/, '');
}

function resultUrl(txnRef, result) {
  const url = new URL(`${appUrl()}${RESULT_PATH}`);
  if (txnRef) url.searchParams.set('txn_ref', txnRef);
  if (result) url.searchParams.set('result', result);
  return url.toString();
}

function paymentResultUrl(pledgeId, result) {
  const url = new URL(`${appUrl()}${RESULT_PATH}`);
  if (pledgeId) url.searchParams.set('pledge_id', pledgeId);
  if (result) url.searchParams.set('result', result);
  return url.toString();
}

function requestBaseUrl(req) {
  const forwardedHost = String(req.headers['x-forwarded-host'] || '').split(',')[0].trim();
  const host = forwardedHost || req.get('host');
  const forwardedProto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim();
  const protocol = forwardedProto || req.protocol || 'http';
  if (!host) return String(process.env.API_PUBLIC_URL || 'http://localhost:4000').replace(/\/+$/, '');
  return `${protocol}://${host}`;
}

function escapeHtml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function money(value) {
  return `${Number(value || 0).toLocaleString('vi-VN')}đ`;
}

function paymentNotice(res, status, title, message) {
  res.status(status).type('html').send(`<!doctype html>
<html lang="vi">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${escapeHtml(title)} — GâyQuỹ+</title>
  <style>
    body { margin: 0; min-height: 100vh; display: grid; place-items: center; background: #f1f5f9; font-family: Inter, system-ui, -apple-system, "Segoe UI", sans-serif; color: #0f172a; padding: 20px; }
    .card { width: 100%; max-width: 440px; background: #fff; border-radius: 18px; box-shadow: 0 18px 50px rgba(15, 23, 42, .12); padding: 28px; text-align: center; }
    h1 { font-size: 19px; margin: 0 0 10px; }
    p { font-size: 14px; line-height: 1.6; color: #475569; margin: 0 0 18px; }
    a { display: inline-block; background: #047857; color: #fff; text-decoration: none; padding: 12px 18px; border-radius: 10px; font-weight: 700; font-size: 14px; }
  </style>
</head>
<body>
  <div class="card">
    <h1>${escapeHtml(title)}</h1>
    <p>${escapeHtml(message)}</p>
    <a href="${escapeHtml(appUrl())}">Về GâyQuỹ+</a>
  </div>
</body>
</html>`);
}

function isSuccessResponse(input) {
  return String(input.vnp_ResponseCode || '') === '00' && String(input.vnp_TransactionStatus || '') === '00';
}

// ============================================================
// GET /api/payments/config — cho frontend biết đang dùng cổng thật hay mô phỏng
// ============================================================
router.get('/config', (_req, res) => {
  res.json({
    mode: isVnpayMock() ? 'mock' : 'vnpay',
    configured: isVnpayConfigured(),
    provider: 'VNPay',
  });
});

// ============================================================
// GET /api/payments/pay/:pledgeId?token=... — mở cổng thanh toán
// Giữ lại để tương thích email/QR cũ; luồng mới thanh toán trong “Dự án của tôi”.
// ============================================================
router.get('/pay/:pledgeId', async (req, res) => {
  const token = verifyPaymentToken(req.query.token);
  if (!token || token.pledgeId !== req.params.pledgeId) {
    return paymentNotice(
      res,
      400,
      'Liên kết thanh toán không hợp lệ',
      'Liên kết đã hết hạn hoặc không đúng. Vui lòng đăng nhập và vào mục “Dự án của tôi” để thanh toán.',
    );
  }

  try {
    const result = await createPledgePayment(req.params.pledgeId, {
      ipAddr: clientIp(req),
      baseUrl: requestBaseUrl(req),
    });
    if (result.alreadyPaid) {
      return res.redirect(paymentResultUrl(req.params.pledgeId, 'success'));
    }
    return res.redirect(result.paymentUrl);
  } catch (err) {
    const status = err instanceof ApiError ? err.status : 500;
    return paymentNotice(
      res,
      status,
      'Không thể mở cổng thanh toán',
      err instanceof ApiError ? err.message : 'Đã xảy ra lỗi, vui lòng thử lại sau.',
    );
  }
});

// ============================================================
// GET /api/payments/qr/:pledgeId?token=... — ảnh QR trong email
// QR trỏ tới trang thanh toán có token ký ở trên.
// ============================================================
router.get('/qr/:pledgeId', async (req, res) => {
  const token = verifyPaymentToken(req.query.token);
  if (!token || token.pledgeId !== req.params.pledgeId) {
    return res.status(400).type('text').send('Liên kết QR không hợp lệ hoặc đã hết hạn.');
  }

  try {
    const png = await QRCode.toBuffer(paymentLink(req.params.pledgeId, { token: req.query.token }), {
      type: 'png',
      width: 480,
      margin: 1,
      errorCorrectionLevel: 'M',
      color: { dark: '#0f172a', light: '#ffffff' },
    });
    res.set('Cache-Control', 'private, max-age=300');
    return res.type('png').send(png);
  } catch (err) {
    console.error('[payment] Không tạo được QR:', err.message);
    return res.status(500).type('text').send('Không tạo được mã QR.');
  }
});

// ============================================================
// GET /api/payments/pledge/:pledgeId — lấy liên kết thanh toán cho chính mình
// ============================================================
router.get(
  '/pledge/:pledgeId',
  requireAuth,
  asyncHandler(async (req, res) => {
    const { rows } = await query(
      `select pl.id, pl.amount, pl.status, pl.payment_due_at, pl.backer_id,
              p.id as project_id, p.title as project_title, p.project_code,
              p.status as project_status, p.payment_deadline,
              u.full_name as backer_name, u.phone as backer_phone, u.email as backer_email
         from pledges pl
         join projects p on p.id = pl.project_id
         join users u on u.id = pl.backer_id
        where pl.id = $1`,
      [req.params.pledgeId],
    );
    if (!rows.length) throw new ApiError(404, 'Không tìm thấy cam kết tài trợ.');
    const pledge = rows[0];
    if (pledge.backer_id !== req.user.id && req.user.role !== 'admin') {
      throw new ApiError(403, 'Bạn không có quyền xem cam kết này.');
    }

    const payable =
      pledge.status === 'payment_due' && pledge.project_status === 'payment_collection';
    res.json({
      pledge: {
        ...pledge,
        amount: Number(pledge.amount),
        payment_url: payable ? paymentLink(pledge.id) : null,
        order_info: payable ? vnpayOrderInfo(pledge) : null,
      },
      sponsor: {
        full_name: pledge.backer_name || '',
        phone: pledge.backer_phone || '',
        email: pledge.backer_email || '',
      },
    });
  }),
);

function pledgeSummary(pledge) {
  return {
    id: pledge.id,
    amount: Number(pledge.amount),
    status: pledge.status,
    payment_due_at: pledge.payment_due_at,
    project_id: pledge.project_id,
    project_title: pledge.project_title,
    project_code: pledge.project_code,
    backer_id: pledge.backer_id,
  };
}

// ============================================================
// POST /api/payments/pledge/:pledgeId/session — mở phiên thanh toán
// Trả mode=mock để frontend chạy luồng nhập thẻ + OTP ngay trong web.
// Nếu đã cấu hình VNPay thật, trả payment_url để chuyển sang cổng VNPay.
// ============================================================
router.post(
  '/pledge/:pledgeId/session',
  requireAuth,
  asyncHandler(async (req, res) => {
    const result = await createPledgePayment(req.params.pledgeId, {
      actor: req.user,
      ipAddr: clientIp(req),
      baseUrl: requestBaseUrl(req),
    });

    if (result.alreadyPaid) {
      return res.json({
        mode: 'paid',
        already_paid: true,
        pledge: pledgeSummary(result.pledge),
        project: result.project,
        sponsor: result.sponsor,
      });
    }

    return res.json({
      mode: result.paymentMode,
      configured: isVnpayConfigured(),
      pledge: pledgeSummary(result.pledge),
      project: result.project,
      sponsor: result.sponsor,
      transaction: {
        id: result.transaction.id,
        gateway_ref: result.transaction.gateway_ref,
        amount: Number(result.transaction.amount),
        created_at: result.transaction.created_at,
      },
      order_info: vnpayOrderInfo(result.pledge),
      payment_url: result.paymentMode === 'vnpay' ? result.paymentUrl : null,
    });
  }),
);

// ============================================================
// POST /api/payments/pledge/:pledgeId/otp/send — gửi OTP về email nhà tài trợ
// ============================================================
router.post(
  '/pledge/:pledgeId/otp/send',
  requireAuth,
  rateLimit({
    name: 'payment-otp-send',
    windowMs: 10 * 60 * 1000,
    max: 10,
    key: (req) => `${req.user?.id}:${req.params.pledgeId}`,
  }),
  asyncHandler(async (req, res) => {
    const body = parse(otpSendSchema, req.body);
    const phone = canonicalVietnamesePhone(body.sponsor.phone);
    if (!phone) {
      throw new ApiError(400, 'Số điện thoại không hợp lệ. Dùng số di động Việt Nam 10 số hoặc số cố định 11 số.', {
        field: 'phone',
      });
    }

    const result = await sendPaymentOtp(req.params.pledgeId, {
      actor: req.user,
      sponsor: {
        full_name: body.sponsor.full_name,
        phone,
        email: body.sponsor.email.toLowerCase(),
      },
      bank: body.bank,
    });

    return res.json(result);
  }),
);

// ============================================================
// POST /api/payments/pledge/:pledgeId/otp/verify — xác thực OTP & hoàn tất
// ============================================================
router.post(
  '/pledge/:pledgeId/otp/verify',
  requireAuth,
  rateLimit({
    name: 'payment-otp-verify',
    windowMs: 10 * 60 * 1000,
    max: 30,
    key: (req) => `${req.user?.id}:${req.params.pledgeId}`,
  }),
  asyncHandler(async (req, res) => {
    const body = parse(otpVerifySchema, req.body);
    const result = await verifyPaymentOtp(req.params.pledgeId, {
      actor: req.user,
      otp: body.otp,
    });
    return res.json(result);
  }),
);

// ============================================================
// POST /api/payments/pledge/:pledgeId/cancel — huỷ phiên đang chờ
// ============================================================
router.post(
  '/pledge/:pledgeId/cancel',
  requireAuth,
  asyncHandler(async (req, res) => {
    const result = await cancelPledgePayment(req.params.pledgeId, {
      actor: req.user,
      reason: String(req.body?.reason || 'user_canceled').slice(0, 120),
    });
    return res.json(result);
  }),
);

// ============================================================
// GET /api/payments/vnpay/return — trình duyệt quay về sau khi thanh toán
// ============================================================
router.get(
  '/vnpay/return',
  asyncHandler(async (req, res) => {
    const txnRef = String(req.query.vnp_TxnRef || '');

    if (!verifyVnpayQuery(req.query)) {
      return res.redirect(resultUrl(txnRef, 'invalid'));
    }

    const { rows } = await query(
      `select id, amount, status from transactions where gateway_ref = $1 and type = 'payment'`,
      [txnRef],
    );
    if (!rows.length) return res.redirect(resultUrl(txnRef, 'not_found'));

    const transaction = rows[0];
    if (Number(req.query.vnp_Amount) !== amountInVnpayUnits(transaction.amount)) {
      return res.redirect(resultUrl(txnRef, 'invalid_amount'));
    }

    if (!isSuccessResponse(req.query)) {
      const outcome = await failVnpayPayment(txnRef, req.query);
      return res.redirect(resultUrl(txnRef, outcome.status === 'already' ? 'success' : 'failed'));
    }

    // Return URL có thể đến trước IPN: xác nhận luôn, IPN gọi lại sẽ idempotent.
    const outcome = await finalizeVnpayPayment(txnRef, req.query);
    const result = outcome.status === 'ok' || outcome.status === 'already' ? 'success' : 'pending';
    return res.redirect(resultUrl(txnRef, result));
  }),
);

// ============================================================
// GET /api/payments/vnpay/ipn — VNPay gọi server-to-server (nguồn xác nhận chính)
// ============================================================
router.get('/vnpay/ipn', async (req, res) => {
  try {
    if (!verifyVnpayQuery(req.query)) {
      return res.json({ RspCode: '97', Message: 'Invalid Checksum' });
    }

    const txnRef = String(req.query.vnp_TxnRef || '');
    const { rows } = await query(
      `select id, amount, status from transactions where gateway_ref = $1 and type = 'payment'`,
      [txnRef],
    );
    if (!rows.length) {
      return res.json({ RspCode: '01', Message: 'Order not found' });
    }

    const transaction = rows[0];
    if (Number(req.query.vnp_Amount) !== amountInVnpayUnits(transaction.amount)) {
      return res.json({ RspCode: '04', Message: 'Invalid amount' });
    }
    if (transaction.status === 'success') {
      return res.json({ RspCode: '02', Message: 'Order already confirmed' });
    }

    if (!isSuccessResponse(req.query)) {
      await failVnpayPayment(txnRef, req.query);
      return res.json({ RspCode: '00', Message: 'Confirm Success' });
    }

    const outcome = await finalizeVnpayPayment(txnRef, req.query);
    if (outcome.status === 'ok' || outcome.status === 'already') {
      return res.json({ RspCode: '00', Message: 'Confirm Success' });
    }
    if (outcome.status === 'amount_mismatch') {
      return res.json({ RspCode: '04', Message: 'Invalid amount' });
    }
    return res.json({ RspCode: '01', Message: 'Order not found' });
  } catch (err) {
    console.error('[vnpay] Lỗi xử lý IPN:', err);
    return res.json({ RspCode: '99', Message: 'Unknown error' });
  }
});

// ============================================================
// GET /api/payments/status/:txnRef — trang kết quả hỏi trạng thái
// ============================================================
router.get(
  '/status/:txnRef',
  requireAuth,
  asyncHandler(async (req, res) => {
    const { rows } = await query(
      `select t.gateway_ref, t.amount, t.status as transaction_status, t.method,
              t.created_at, t.processed_at,
              pl.id as pledge_id, pl.status as pledge_status, pl.project_id,
              pl.backer_id, p.title as project_title
         from transactions t
         join pledges pl on pl.id = t.pledge_id
         join projects p on p.id = pl.project_id
        where t.gateway_ref = $1 and t.type = 'payment'`,
      [req.params.txnRef],
    );

    if (!rows.length) throw new ApiError(404, 'Không tìm thấy giao dịch thanh toán.');

    const row = rows[0];
    if (row.backer_id !== req.user.id && req.user.role !== 'admin') {
      throw new ApiError(403, 'Bạn không có quyền xem giao dịch này.');
    }

    const result =
      row.transaction_status === 'success'
        ? 'success'
        : row.transaction_status === 'failed'
          ? 'failed'
          : 'pending';

    res.json({
      txn_ref: row.gateway_ref,
      amount: Number(row.amount),
      method: row.method,
      result,
      transaction_status: row.transaction_status,
      pledge_status: row.pledge_status,
      created_at: row.created_at,
      paid_at: row.processed_at,
      project: { id: row.project_id, title: row.project_title },
      message:
        result === 'success'
          ? 'Thanh toán đã được xác nhận.'
          : result === 'failed'
            ? 'Giao dịch chưa hoàn tất hoặc đã bị huỷ.'
            : 'Đang chờ VNPay xác nhận giao dịch.',
    });
  }),
);

// ============================================================
// Chế độ mô phỏng — chỉ dùng khi chưa có TmnCode/HashSecret
// ============================================================
router.get(
  '/vnpay/mock',
  asyncHandler(async (req, res) => {
    if (!isVnpayMock()) throw new ApiError(404, 'Không tìm thấy trang thanh toán.');
    const tokenData = verifyMockToken(req.query.token);
    if (!tokenData) throw new ApiError(400, 'Liên kết mô phỏng không hợp lệ hoặc đã hết hạn.');

    const { rows } = await query(
      `select t.amount, t.status, p.title as project_title
         from transactions t
         join projects p on p.id = t.project_id
        where t.gateway_ref = $1 and t.type = 'payment'`,
      [tokenData.txnRef],
    );
    if (!rows.length) throw new ApiError(404, 'Không tìm thấy giao dịch.');
    const transaction = rows[0];

    const base = requestBaseUrl(req);
    const complete = (result) =>
      `${base}/api/payments/vnpay/mock/complete?token=${encodeURIComponent(req.query.token)}&result=${result}`;

    res.type('html').send(`<!doctype html>
<html lang="vi">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>VNPay — Cổng thanh toán</title>
  <style>
    * { box-sizing: border-box; }
    body { margin: 0; min-height: 100vh; display: grid; place-items: center; background: #eef2f7; font-family: Inter, system-ui, -apple-system, "Segoe UI", sans-serif; color: #0f172a; padding: 20px; }
    .card { width: 100%; max-width: 430px; background: #fff; border-radius: 18px; box-shadow: 0 18px 50px rgba(15, 23, 42, .14); overflow: hidden; }
    .head { background: linear-gradient(135deg, #0b3b8c, #1565d8); color: #fff; padding: 22px 22px 18px; }
    .brand { font-size: 22px; font-weight: 800; letter-spacing: .4px; }
    .brand span { color: #ffd34d; }
    .body { padding: 20px 22px 22px; }
    .row { display: flex; justify-content: space-between; gap: 12px; padding: 11px 0; border-bottom: 1px dashed #e2e8f0; font-size: 13px; }
    .row:last-of-type { border-bottom: 0; }
    .row b { text-align: right; }
    .amount { font-size: 26px; font-weight: 800; color: #0b3b8c; padding: 14px 0 8px; }
    .actions { display: grid; gap: 9px; margin-top: 14px; }
    a.btn { display: block; text-align: center; text-decoration: none; border-radius: 11px; padding: 13px 14px; font-weight: 700; font-size: 14px; }
    a.ok { background: #0b7a4b; color: #fff; }
    a.cancel { background: #f1f5f9; color: #475569; }
  </style>
</head>
<body>
  <div class="card">
    <div class="head">
      <div class="brand">VNPAY<span>.</span></div>
    </div>
    <div class="body">
      <div class="amount">${escapeHtml(money(transaction.amount))}</div>
      <div class="row"><span>Dự án</span><b>${escapeHtml(transaction.project_title)}</b></div>
      <div class="row"><span>Mã giao dịch</span><b>${escapeHtml(tokenData.txnRef)}</b></div>
      <div class="actions">
        <a class="btn ok" href="${escapeHtml(complete('success'))}">Thanh toán thành công</a>
        <a class="btn cancel" href="${escapeHtml(complete('failed'))}">Huỷ thanh toán</a>
      </div>
    </div>
  </div>
</body>
</html>`);
  }),
);

router.get(
  '/vnpay/mock/complete',
  asyncHandler(async (req, res) => {
    if (!isVnpayMock()) throw new ApiError(404, 'Không tìm thấy trang thanh toán.');
    const tokenData = verifyMockToken(req.query.token);
    if (!tokenData) throw new ApiError(400, 'Liên kết mô phỏng không hợp lệ hoặc đã hết hạn.');

    if (String(req.query.result || '') !== 'success') {
      const outcome = await failVnpayPayment(tokenData.txnRef, { mock: true, result: 'failed' });
      return res.redirect(resultUrl(tokenData.txnRef, outcome.status === 'already' ? 'success' : 'failed'));
    }

    const outcome = await finalizeVnpayPayment(tokenData.txnRef, {
      vnp_TxnRef: tokenData.txnRef,
      vnp_Amount: String(amountInVnpayUnits(tokenData.amount)),
      vnp_ResponseCode: '00',
      vnp_TransactionStatus: '00',
      vnp_BankCode: 'MOCK',
      vnp_PayDate: vnpayDate(),
    });

    const result = outcome.status === 'ok' || outcome.status === 'already' ? 'success' : 'pending';
    return res.redirect(resultUrl(tokenData.txnRef, result));
  }),
);

export default router;
