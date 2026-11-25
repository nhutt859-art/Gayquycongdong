import jwt from 'jsonwebtoken';

const JWT_SECRET = process.env.JWT_SECRET;
const TOKEN_TYPE = 'pledge-payment';
const TOKEN_TTL = String(process.env.PAYMENT_LINK_TTL || '10d');

/** Origin công khai của API, dùng khi dựng liên kết thanh toán trong email/QR. */
export function apiPublicUrl() {
  const fromEnv =
    process.env.API_PUBLIC_URL ||
    process.env.BACKEND_PUBLIC_URL ||
    process.env.RENDER_EXTERNAL_URL ||
    (process.env.NODE_ENV === 'production' ? 'https://gayquy-backend.onrender.com' : '');
  if (fromEnv) return String(fromEnv).replace(/\/+$/, '');
  return `http://localhost:${process.env.PORT || 4000}`;
}

/** Ký token ngắn hạn cho phép mở trang thanh toán của một cam kết. */
export function signPaymentToken(pledgeId) {
  if (!JWT_SECRET) throw new Error('Thiếu JWT_SECRET để ký liên kết thanh toán.');
  return jwt.sign({ pid: String(pledgeId), typ: TOKEN_TYPE }, JWT_SECRET, { expiresIn: TOKEN_TTL });
}

/** Kiểm tra token thanh toán; trả về pledgeId hoặc null nếu không hợp lệ. */
export function verifyPaymentToken(token) {
  if (!JWT_SECRET) return null;
  try {
    const payload = jwt.verify(String(token || ''), JWT_SECRET);
    if (payload?.typ !== TOKEN_TYPE || !payload?.pid) return null;
    return { pledgeId: String(payload.pid) };
  } catch {
    return null;
  }
}

/** Liên kết mở cổng thanh toán cho một cam kết đã đến hạn. */
export function paymentLink(pledgeId, { token } = {}) {
  const signed = token || signPaymentToken(pledgeId);
  return `${apiPublicUrl()}/api/payments/pay/${encodeURIComponent(pledgeId)}?token=${encodeURIComponent(signed)}`;
}

/** Liên kết ảnh QR chứa chính liên kết thanh toán ở trên. */
export function paymentQrUrl(pledgeId, { token } = {}) {
  const signed = token || signPaymentToken(pledgeId);
  return `${apiPublicUrl()}/api/payments/qr/${encodeURIComponent(pledgeId)}?token=${encodeURIComponent(signed)}`;
}
