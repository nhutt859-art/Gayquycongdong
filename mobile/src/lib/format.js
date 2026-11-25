export const statusVi = {
  draft: 'Bản nháp',
  pending_review: 'Chờ duyệt',
  active: 'Đang gây quỹ',
  payment_collection: 'Đang nhận tiền',
  successful: 'Thành công',
  awaiting_disbursement: 'Chờ giải ngân',
  disbursed: 'Đã giải ngân',
  in_progress: 'Đang triển khai',
  failed: 'Thất bại',
  canceled: 'Đã dừng',
  suspended: 'Tạm ngưng',
};

export const pledgeStatusVi = {
  pending: 'Chờ xác nhận',
  committed: 'Đã cam kết',
  payment_due: 'Chờ thanh toán',
  paid: 'Đã thanh toán',
  defaulted: 'Quá hạn thanh toán',
  refunded: 'Đã hoàn tiền',
  canceled: 'Đã hủy',
  failed: 'Thất bại',
};

export const transactionTypeVi = {
  payment: 'Thanh toán',
  refund: 'Hoàn tiền',
  payout: 'Giải ngân',
};

export const transactionStatusVi = {
  pending: 'Chờ duyệt',
  success: 'Thành công',
  failed: 'Thất bại',
};

/** Nhãn trạng thái giao dịch theo loại: payment = chờ thanh toán, payout = chờ duyệt. */
export function transactionStatusText(transaction) {
  if (!transaction) return '';
  if (transaction.status === 'pending') {
    return transaction.type === 'payout' ? 'Chờ duyệt' : 'Chờ thanh toán';
  }
  return transactionStatusVi[transaction.status] || transaction.status;
}

export const disbursementStatusVi = {
  pending: 'Chờ giải ngân',
  disbursed: 'Đã giải ngân',
  not_requested: 'Chưa giải ngân',
  not_disbursed: 'Chưa giải ngân',
};

export const roleVi = {
  backer: 'Nhà tài trợ',
  owner: 'Chủ dự án',
  admin: 'Quản trị viên',
};

export const kycVi = {
  none: 'Chưa xác thực',
  pending: 'Đang chờ duyệt',
  verified: 'Đã xác thực',
};

export function vnd(value) {
  const n = Number(value || 0);
  return `${n.toLocaleString('vi-VN')}đ`;
}

/** Bỏ thẻ HTML để hiển thị nội dung CKEditor trên React Native. */
export function stripHtml(value) {
  if (!value) return '';
  return String(value)
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|h[1-6])>/gi, '\n')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function compactMoney(value) {
  const n = Number(value || 0);
  if (n >= 1_000_000_000) return `${(n / 1_000_000_000).toFixed(n % 1_000_000_000 === 0 ? 0 : 1)} tỷ`;
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(n % 1_000_000 === 0 ? 0 : 1)} tr`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(0)} nghìn`;
  return n.toLocaleString('vi-VN');
}

export function formatDate(value) {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return String(value);
  return d.toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric' });
}

export function formatDateTime(value) {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return String(value);
  return d.toLocaleString('vi-VN', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function daysLeft(endDate) {
  const end = new Date(`${String(endDate).slice(0, 10)}T23:59:59`);
  if (Number.isNaN(end.getTime())) return '';
  const diff = Math.ceil((end - new Date()) / 86_400_000);
  if (diff < 0) return 'Đã kết thúc';
  if (diff === 0) return 'Kết thúc hôm nay';
  return `Còn ${diff} ngày`;
}

export function timeAgo(value) {
  if (!value) return '';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return String(value);
  const diff = Math.floor((Date.now() - d.getTime()) / 1000);
  if (diff < 60) return 'vừa xong';
  if (diff < 3600) return `${Math.floor(diff / 60)} phút trước`;
  if (diff < 86400) return `${Math.floor(diff / 3600)} giờ trước`;
  if (diff < 604800) return `${Math.floor(diff / 86400)} ngày trước`;
  return formatDate(value);
}

export function percent(project) {
  if (!project) return 0;
  if (typeof project.progress === 'number') return project.progress;
  const goal = Number(project.goal_amount || 0);
  const current = Number(project.committed_amount ?? project.current_amount ?? 0);
  return goal > 0 ? Math.min(100, Math.round((current / goal) * 100)) : 0;
}

export function todayISO() {
  return new Date().toISOString().slice(0, 10);
}

export function addDaysISO(days) {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Nhãn thân thiện cho phiên bản mô hình; không hiển thị mã kỹ thuật nội bộ. */
export function modelVersionLabel(version, fallback = '') {
  if (!version) return fallback;
  const raw = String(version).trim();
  const success = raw.match(/success-model-v?([\d.]+)/i);
  if (success) return `Mô hình dự đoán thành công v${success[1]}`;
  if (/logreg/i.test(raw)) return 'Mô hình dự đoán thành công (bản ổn định)';
  const fraud = raw.match(/fraud-(project|pledge)-v?([\d.]+)/i);
  if (fraud) {
    return fraud[1] === 'project'
      ? `Mô hình rủi ro dự án v${fraud[2]}`
      : `Mô hình rủi ro giao dịch v${fraud[2]}`;
  }
  return raw;
}

export function parseJson(value, fallback) {
  if (value === null || value === undefined) return fallback;
  if (typeof value === 'object') return value;
  try {
    return JSON.parse(value);
  } catch {
    return fallback;
  }
}

export function asArray(value) {
  const parsed = parseJson(value, []);
  return Array.isArray(parsed) ? parsed : [];
}
