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
  canceled: 'Đã hủy',
  refunded: 'Đã hoàn tiền',
  failed: 'Thất bại',
};

/** Màu badge cho trạng thái cam kết. */
export function pledgeStatusColor(status) {
  switch (status) {
    case 'paid':
      return 'bg-emerald-100 text-emerald-700';
    case 'payment_due':
      return 'bg-amber-100 text-amber-700';
    case 'committed':
      return 'bg-indigo-100 text-indigo-700';
    case 'defaulted':
      return 'bg-red-100 text-red-700';
    case 'refunded':
      return 'bg-blue-100 text-blue-700';
    case 'canceled':
    case 'failed':
      return 'bg-slate-200 text-slate-600';
    default:
      return 'bg-slate-100 text-slate-600';
  }
}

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
  return goal > 0 ? Math.min(100, Math.round((Number(project.current_amount || 0) / goal) * 100)) : 0;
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
