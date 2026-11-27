import { sanitizeRichText } from './html.js';

export const USER_PUBLIC_COLUMNS = `
  id, full_name, email, phone, avatar_url, role, kyc_status, trust_score, status,
  email_verified_at, created_at
`;

export const KYC_COLUMNS = `
  kyc_status, kyc_document_type, kyc_document_number, kyc_full_name, kyc_dob,
  kyc_phone, kyc_contact_email, kyc_address, kyc_document_front_url,
  kyc_document_back_url, kyc_submitted_at, kyc_verified_at, kyc_reject_reason
`;

function maskDocumentNumber(value) {
  const raw = String(value || '').replace(/\s+/g, '');
  if (!raw) return null;
  return `••••${raw.slice(-4)}`;
}

/** Hồ sơ KYC trả về UI. Mặc định che số giấy tờ và không kèm ảnh. */
export function mapKyc(row, { mask = true, includeImages = false } = {}) {
  if (!row) return null;
  const number = row.kyc_document_number || null;
  const result = {
    status: row.kyc_status,
    document_type: row.kyc_document_type || null,
    document_number: number ? (mask ? maskDocumentNumber(number) : number) : null,
    full_name: row.kyc_full_name || null,
    dob: row.kyc_dob || null,
    phone: row.kyc_phone || null,
    email: row.kyc_contact_email || null,
    address: row.kyc_address || null,
    submitted_at: row.kyc_submitted_at || null,
    verified_at: row.kyc_verified_at || null,
    reject_reason: row.kyc_reject_reason || null,
    has_front_image: Boolean(row.kyc_document_front_url),
    has_back_image: Boolean(row.kyc_document_back_url),
  };
  if (includeImages) {
    result.front_image = row.kyc_document_front_url || null;
    result.back_image = row.kyc_document_back_url || null;
  }
  return result;
}

export function mapUser(row) {
  if (!row) return null;
  return {
    id: row.id,
    full_name: row.full_name,
    email: row.email,
    phone: row.phone || null,
    avatar_url: row.avatar_url || null,
    role: row.role,
    kyc_status: row.kyc_status,
    trust_score: Number(row.trust_score),
    status: row.status,
    email_verified: Boolean(row.email_verified_at),
    email_verified_at: row.email_verified_at || null,
    created_at: row.created_at,
  };
}

export function mapProject(row) {
  if (!row) return null;
  const goal = Number(row.goal_amount);
  const current = Number(row.current_amount ?? row.committed_amount ?? 0);
  const committed = Number(row.committed_amount ?? current);
  const paid = Number(row.paid_amount ?? 0);
  const thresholdPercent = Number(row.success_threshold_percent || 150);
  const successTarget = Math.round(goal * thresholdPercent / 100);
  const mapped = {
    ...row,
    goal_amount: goal,
    current_amount: current,
    committed_amount: committed,
    paid_amount: paid,
    success_threshold_percent: thresholdPercent,
    success_target_amount: successTarget,
    ai_success_score: Number(row.ai_success_score),
    fraud_risk_score: Number(row.fraud_risk_score),
    progress: goal > 0 ? Math.min(100, Math.round((committed / goal) * 100)) : 0,
    success_progress:
      successTarget > 0 ? Math.min(100, Math.round((committed / successTarget) * 100)) : 0,
    payment_progress: committed > 0 ? Math.min(100, Math.round((paid / committed) * 100)) : 0,
    is_success_reached: successTarget > 0 && committed >= successTarget,
    reward_count: row.reward_count !== undefined ? Number(row.reward_count) : undefined,
    is_following: row.is_following ?? false,
    can_manage: row.can_manage ?? false,
    my_role: row.my_role ?? null,
    can_pledge: row.can_pledge ?? false,
  };
  // Dữ liệu cũ có thể chứa <oembed> hoặc iframe lỗi; chuẩn hóa lại khi đọc để
  // trang chi tiết/xem lại luôn phát được video dù chưa lưu lại dự án.
  if (row.description !== undefined && row.description !== null) {
    mapped.description = sanitizeRichText(row.description);
  }
  return mapped;
}

export function mapReward(row) {
  return {
    ...row,
    min_amount: Number(row.min_amount),
    quantity_available: Number(row.quantity_available),
    quantity_claimed: Number(row.quantity_claimed),
    remaining: Number(row.quantity_available) - Number(row.quantity_claimed),
  };
}
