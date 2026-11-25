/**
 * Trạng thái dự án sau khi đã đạt mục tiêu gây quỹ.
 *
 * Luồng vòng đời mới:
 *   active → payment_collection (Đang nhận tiền)
 *          → awaiting_disbursement (Chờ giải ngân)
 *          → disbursed (Đã giải ngân)
 *          → in_progress (Đang triển khai)
 *
 * `successful` được giữ lại cho dữ liệu cũ trước khi tách trạng thái giải ngân.
 */
export const SUCCESS_STATUSES = [
  'payment_collection',
  'successful',
  'awaiting_disbursement',
  'disbursed',
  'in_progress',
];

/** Trạng thái đã sẵn sàng để tạo/duyệt yêu cầu giải ngân. */
export const PAYOUT_READY_STATUSES = ['successful', 'awaiting_disbursement', 'disbursed'];

/** Trạng thái hiển thị trong tab “Thành công” của chủ dự án (sau khi admin duyệt giải ngân). */
export const FINAL_SUCCESS_STATUSES = ['disbursed', 'in_progress'];

/** Trạng thái còn nằm trong tab “Đang thực hiện” (đang nhận tiền). */
export const COLLECTING_STATUSES = ['payment_collection', 'awaiting_disbursement'];

/**
 * Nhóm tab “Dự án của tôi”:
 *   in_progress: đang kêu gọi / đang nhận tiền / chờ giải ngân
 *   success:     đã được admin duyệt giải ngân
 *   failed:      thất bại hoặc đã dừng
 */
export function ownerProjectTab(status) {
  if (FINAL_SUCCESS_STATUSES.includes(status)) return 'success';
  if (['failed', 'canceled'].includes(status)) return 'failed';
  return 'in_progress';
}

export const DECIDED_STATUSES = [...SUCCESS_STATUSES, 'failed', 'canceled'];

export const SUCCESS_STATUS_SQL = SUCCESS_STATUSES.map((status) => `'${status}'`).join(', ');

export const PAYOUT_READY_STATUS_SQL = PAYOUT_READY_STATUSES.map((status) => `'${status}'`).join(', ');

export const FINAL_SUCCESS_STATUS_SQL = FINAL_SUCCESS_STATUSES.map((status) => `'${status}'`).join(', ');

export const DECIDED_STATUS_SQL = DECIDED_STATUSES.map((status) => `'${status}'`).join(', ');

export const isSuccessStatus = (status) => SUCCESS_STATUSES.includes(status);

export const isFinalSuccessStatus = (status) => FINAL_SUCCESS_STATUSES.includes(status);
