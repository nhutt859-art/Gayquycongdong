import { sendMail } from './mailer.js';
import { appUrl, emailLayout, escapeHtml } from './email.js';

const money = (value) => `${Number(value || 0).toLocaleString('vi-VN')}đ`;

/** Trang thanh toán tập trung: người dùng đăng nhập rồi mở đúng cam kết. */
function myProjectsUrl(pledgeId) {
  const url = new URL(`${appUrl()}/du-an-cua-toi`);
  if (pledgeId) url.searchParams.set('payment', pledgeId);
  return url.toString();
}

function dateTime(value) {
  if (!value) return '';
  return new Intl.DateTimeFormat('vi-VN', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Asia/Ho_Chi_Minh',
  }).format(new Date(value));
}

function remainingText(deadline) {
  const ms = new Date(deadline).getTime() - Date.now();
  if (ms <= 0) return 'đã hết hạn';
  const hours = Math.max(1, Math.ceil(ms / 3_600_000));
  if (hours < 48) return `còn khoảng ${hours} giờ`;
  return `còn khoảng ${Math.ceil(hours / 24)} ngày`;
}

async function safeSend(message) {
  try {
    return await sendMail(message);
  } catch (err) {
    console.error(`[mail] Không gửi được "${message.subject}":`, err.message);
    return { delivered: false, error: err.message };
  }
}

/**
 * Email cam kết (2): dự án đã thành công, nhà tài trợ thanh toán trong 5 ngày.
 * Không gửi QR; email dẫn về mục “Dự án của tôi” để chọn VNPay.
 */
export async function sendPaymentRequestEmail({ project, pledge, backer }) {
  const deadline = pledge.payment_due_at || project.payment_deadline;
  const amount = money(pledge.amount);
  const title = escapeHtml(project.title);
  const code = escapeHtml(project.project_code || '');
  const deadlineText = escapeHtml(dateTime(deadline));
  const payUrl = myProjectsUrl(pledge.id);

  const text = [
    `Xin chào ${backer.full_name},`,
    '',
    `Dự án “${project.title}”${project.project_code ? ` (${project.project_code})` : ''} đã thành công và chuyển sang giai đoạn nhận tiền.`,
    `Cam kết tài trợ của bạn: ${amount}.`,
    `Hạn thanh toán: ${dateTime(deadline)}.`,
    '',
    'Vào mục “Dự án của tôi” để thanh toán qua VNPay:',
    payUrl,
    '',
    'Lưu ý: quá hạn thanh toán, bạn bị trừ 10 điểm tín nhiệm. Nếu điểm tín nhiệm xuống dưới 50, tài khoản sẽ bị tạm khóa.',
    'Nếu bạn không thực hiện cam kết này, hãy bỏ qua email.',
  ].join('\n');

  const html = emailLayout({
    title: 'Dự án đã thành công — thanh toán cam kết của bạn',
    intro: `Xin chào <b>${escapeHtml(backer.full_name)}</b>, dự án <b>${title}</b>${code ? ` (${code})` : ''} đã đạt ngưỡng thành công và đang nhận tiền. Cam kết của bạn là <b>${amount}</b>.`,
    extraHtml: `
      <div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:14px;padding:18px">
        <div style="font-size:12px;font-weight:700;color:#64748b;letter-spacing:.6px;text-transform:uppercase;margin-bottom:10px">Thông tin thanh toán</div>
        <div style="font-size:13px;color:#334155;line-height:1.8">
          <div>Mã dự án: <b>${code || '—'}</b></div>
          <div>Tên dự án: <b>${title}</b></div>
          <div>Số tiền cam kết: <b>${amount}</b></div>
          <div>Hạn thanh toán: <b>${deadlineText}</b></div>
        </div>
        <div style="font-size:12px;color:#64748b;margin-top:10px;line-height:1.6">
          Vào mục <b>Dự án của tôi</b>, tìm dự án đang được yêu cầu thanh toán và bấm <b>Thanh toán</b> để chọn VNPay.
          Thông tin dự án và số tiền đã được điền tự động.
        </div>
      </div>`,
    buttonText: 'Đến Dự án của tôi để thanh toán',
    url: payUrl,
    footer: `Vui lòng thanh toán trước <b>${deadlineText}</b>. Quá hạn, bạn bị trừ 10 điểm tín nhiệm; nếu điểm tín nhiệm dưới 50, tài khoản sẽ bị tạm khóa cho đến khi quản trị viên xử lý.`,
  });

  return safeSend({
    to: backer.email,
    subject: `[GâyQuỹ+] Thanh toán cam kết cho dự án “${project.title}”`,
    text,
    html,
  });
}

/** Nhắc thanh toán sau 2 ngày kể từ email cam kết (2). */
export async function sendPaymentReminderEmail({ project, pledge, backer }) {
  const deadline = pledge.payment_due_at || project.payment_deadline;
  const amount = money(pledge.amount);
  const title = escapeHtml(project.title);
  const code = escapeHtml(project.project_code || '');
  const deadlineText = escapeHtml(dateTime(deadline));
  const payUrl = myProjectsUrl(pledge.id);

  const text = [
    `Xin chào ${backer.full_name},`,
    '',
    `Bạn chưa thanh toán cam kết ${amount} cho dự án “${project.title}”${project.project_code ? ` (${project.project_code})` : ''}.`,
    `Hạn thanh toán: ${dateTime(deadline)} (${remainingText(deadline)}).`,
    '',
    'Vào mục “Dự án của tôi” để thanh toán qua VNPay:',
    payUrl,
    '',
    'Quá hạn, bạn bị trừ 10 điểm tín nhiệm. Nếu điểm dưới 50, tài khoản sẽ bị tạm khóa.',
  ].join('\n');

  const html = emailLayout({
    title: 'Nhắc thanh toán cam kết tài trợ',
    intro: `Xin chào <b>${escapeHtml(backer.full_name)}</b>, cam kết <b>${amount}</b> cho dự án <b>${title}</b> chưa được thanh toán. Hạn thanh toán là <b>${deadlineText}</b> (${remainingText(deadline)}).`,
    extraHtml: `
      <div style="background:#fffbeb;border:1px solid #fde68a;border-radius:14px;padding:16px">
        <div style="font-size:13px;color:#92400e;line-height:1.8">
          <div>Mã dự án: <b>${code || '—'}</b></div>
          <div>Tên dự án: <b>${title}</b></div>
          <div>Số tiền cam kết: <b>${amount}</b></div>
          <div>Hạn thanh toán: <b>${deadlineText}</b></div>
        </div>
        <div style="font-size:12px;color:#92400e;margin-top:10px;line-height:1.6">
          Mở mục <b>Dự án của tôi</b>, bấm <b>Thanh toán</b> bên cạnh dự án và chọn VNPay.
        </div>
      </div>`,
    buttonText: 'Thanh toán trong Dự án của tôi',
    url: payUrl,
    footer: `Quá hạn thanh toán, bạn bị trừ 10 điểm tín nhiệm. Nếu điểm tín nhiệm dưới 50, tài khoản sẽ bị tạm khóa.`,
  });

  return safeSend({
    to: backer.email,
    subject: `[GâyQuỹ+] Nhắc thanh toán cam kết cho dự án “${project.title}”`,
    text,
    html,
  });
}

/** Thư cảm ơn sau khi VNPay xác nhận thanh toán thành công. */
export async function sendPaymentThankYouEmail({ project, pledge, backer }) {
  const amount = money(pledge.amount);
  const text = [
    `Xin chào ${backer.full_name},`,
    '',
    `Cảm ơn bạn đã thanh toán ${amount} cho dự án “${project.title}”${project.project_code ? ` (${project.project_code})` : ''}.`,
    'Khoản tài trợ đã được ghi nhận. Chủ dự án sẽ cập nhật tiến độ và kết quả triển khai trên trang dự án.',
  ].join('\n');

  const html = emailLayout({
    title: 'Cảm ơn bạn đã tài trợ!',
    intro: `Xin chào <b>${escapeHtml(backer.full_name)}</b>, GâyQuỹ+ xác nhận bạn đã thanh toán <b>${amount}</b> cho dự án <b>${escapeHtml(project.title)}</b>. Cảm ơn bạn đã đồng hành cùng cộng đồng!`,
    footer: `Mã dự án: <b>${escapeHtml(project.project_code || '')}</b>. Khoản tài trợ đã được ghi nhận vào tiến độ dự án.`,
  });

  return safeSend({
    to: backer.email,
    subject: `[GâyQuỹ+] Cảm ơn bạn đã tài trợ dự án “${project.title}”`,
    text,
    html,
  });
}

/** Dự án thất bại: báo qua email, cam kết bị hủy và không cần thanh toán. */
export async function sendProjectFailedEmail({ project, pledge, backer }) {
  const amount = money(pledge.amount);
  const target = money(project.success_target_amount || project.goal_amount);
  const text = [
    `Xin chào ${backer.full_name},`,
    '',
    `Dự án “${project.title}”${project.project_code ? ` (${project.project_code})` : ''} đã kết thúc giai đoạn gây quỹ nhưng chưa đạt ngưỡng thành công ${target}.`,
    `Cam kết ${amount} của bạn đã được hủy tự động. Bạn không cần thanh toán khoản này.`,
    '',
    'Cảm ơn bạn đã quan tâm và ủng hộ dự án.',
  ].join('\n');

  const html = emailLayout({
    title: 'Dự án chưa đạt ngưỡng thành công',
    intro: `Xin chào <b>${escapeHtml(backer.full_name)}</b>, dự án <b>${escapeHtml(project.title)}</b> đã kết thúc giai đoạn gây quỹ nhưng chưa đạt ngưỡng thành công <b>${target}</b>.`,
    extraHtml: `
      <div style="background:#fef2f2;border:1px solid #fecaca;border-radius:14px;padding:16px;font-size:14px;color:#991b1b">
        Cam kết <b>${amount}</b> của bạn đã được hủy tự động. <b>Bạn không cần thanh toán</b> khoản này.
      </div>`,
    footer: 'Cảm ơn bạn đã quan tâm và ủng hộ dự án. Hãy tiếp tục khám phá các dự án khác trên GâyQuỹ+.',
  });

  return safeSend({
    to: backer.email,
    subject: `[GâyQuỹ+] Dự án “${project.title}” chưa đạt ngưỡng thành công`,
    text,
    html,
  });
}
