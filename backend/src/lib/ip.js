/** Tiện ích xử lý địa chỉ IP cho phát hiện gian lận và lưu vết đăng nhập. */

/** Chuẩn hoá IP về dạng thống nhất; trả về null nếu không có IP hợp lệ. */
export function normalizeClientIp(value) {
  let ip = String(value || '').split(',')[0].trim();
  if (!ip) return null;
  if (ip.startsWith('::ffff:')) ip = ip.slice(7);
  if (ip === '::1') ip = '127.0.0.1';
  // Bỏ cổng nếu có, ví dụ 1.2.3.4:5678
  if (/^\d{1,3}(\.\d{1,3}){3}:\d+$/.test(ip)) ip = ip.split(':')[0];
  return ip || null;
}

/** IP của người gửi request, ưu tiên header do reverse proxy gắn. */
export function clientIp(req) {
  return normalizeClientIp(
    req?.headers?.['x-forwarded-for'] || req?.ip || req?.socket?.remoteAddress || '',
  );
}
