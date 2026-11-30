import { useEffect, useRef, useState } from 'react';
import { useApp } from '../context/AppContext';
import { api } from '../lib/api';
import { formatDate, formatDateTime, vnd } from '../lib/format';
import { isValidVietnamesePhone, PHONE_HINT } from '../lib/phone';
import { Modal, Spinner } from './ui';

const BANKS = [
  { code: 'VIETCOMBANK', name: 'Vietcombank', short: 'VCB', color: 'bg-emerald-700' },
  { code: 'SACOMBANK', name: 'Sacombank', short: 'STB', color: 'bg-sky-700' },
  { code: 'ACB', name: 'ACB', short: 'ACB', color: 'bg-blue-700' },
  { code: 'NCB', name: 'NCB', short: 'NCB', color: 'bg-red-600' },
];

const STEP_LABELS = [
  ['info', 'Thông tin'],
  ['card', 'Thẻ'],
  ['otp', 'OTP'],
  ['success', 'Hoàn tất'],
];

function Row({ label, children, strong = false }) {
  return (
    <div className="flex items-start justify-between gap-3 py-1.5 text-sm">
      <span className="shrink-0 text-slate-500">{label}</span>
      <span className={`min-w-0 text-right ${strong ? 'font-bold text-slate-900' : 'font-medium text-slate-800'}`}>
        {children}
      </span>
    </div>
  );
}

function FieldError({ children }) {
  if (!children) return null;
  return <p className="mt-1 text-xs text-red-600">{children}</p>;
}

function formatCardNumber(value) {
  return String(value || '')
    .replace(/\D/g, '')
    .slice(0, 19)
    .replace(/(.{4})/g, '$1 ')
    .trim();
}

function formatIssueDate(value) {
  const digits = String(value || '')
    .replace(/\D/g, '')
    .slice(0, 4);
  if (digits.length <= 2) return digits;
  return `${digits.slice(0, 2)}/${digits.slice(2)}`;
}

/**
 * Luồng thanh toán cam kết đã đến hạn:
 * 1. Thông tin dự án + nhà tài trợ + chọn VNPay/ngân hàng
 * 2. Xác nhận thông tin thanh toán + thông tin thẻ
 * 3. Xác thực OTP gửi về email đã nhập
 * 4. Thanh toán thành công
 *
 * Chế độ mô phỏng chạy hoàn toàn trong web. Nếu backend cấu hình VNPay thật,
 * bước 1 sẽ chuyển trình duyệt sang cổng VNPay.
 */
export default function PaymentMethodsModal({ open, pledge, onClose, onPaid }) {
  const { currentUser, toast } = useApp();
  const currentUserRef = useRef(currentUser);
  const [step, setStep] = useState('info');
  const [method, setMethod] = useState('vnpay');
  const [bankCode, setBankCode] = useState('');
  const [sponsor, setSponsor] = useState({ full_name: '', phone: '', email: '' });
  const [card, setCard] = useState({ card_number: '', cardholder_name: '', issue_date: '' });
  const [session, setSession] = useState(null);
  const [otp, setOtp] = useState('');
  const [otpInfo, setOtpInfo] = useState(null);
  const [result, setResult] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [fieldErrors, setFieldErrors] = useState({});
  const [resendIn, setResendIn] = useState(0);

  useEffect(() => {
    currentUserRef.current = currentUser;
  }, [currentUser]);

  useEffect(() => {
    if (!open) return;
    const user = currentUserRef.current;
    setStep('info');
    setMethod('vnpay');
    setBankCode('');
    setSponsor({
      full_name: user?.full_name || '',
      phone: user?.phone || '',
      email: user?.email || '',
    });
    setCard({ card_number: '', cardholder_name: '', issue_date: '' });
    setSession(null);
    setOtp('');
    setOtpInfo(null);
    setResult(null);
    setBusy(false);
    setError('');
    setFieldErrors({});
    setResendIn(0);
  }, [open, pledge?.id]);

  useEffect(() => {
    if (resendIn <= 0) return undefined;
    const timer = setTimeout(() => setResendIn((seconds) => Math.max(0, seconds - 1)), 1000);
    return () => clearTimeout(timer);
  }, [resendIn]);

  if (!pledge) return null;

  const selectedBank = BANKS.find((bank) => bank.code === bankCode) || null;
  const amount = Number(session?.transaction?.amount ?? pledge.amount ?? 0);

  const validateSponsor = () => {
    const errors = {};
    if (sponsor.full_name.trim().length < 2) errors.full_name = 'Vui lòng nhập họ tên nhà tài trợ.';
    if (!isValidVietnamesePhone(sponsor.phone)) errors.phone = PHONE_HINT;
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(sponsor.email.trim())) errors.email = 'Email không hợp lệ.';
    setFieldErrors((previous) => {
      const next = { ...previous };
      for (const key of ['full_name', 'phone', 'email']) delete next[key];
      return { ...next, ...errors };
    });
    return Object.keys(errors).length === 0;
  };

  const validateCard = () => {
    const errors = {};
    const digits = card.card_number.replace(/\D/g, '');
    if (digits.length < 12 || digits.length > 19) errors.card_number = 'Số thẻ gồm 12–19 chữ số.';
    if (card.cardholder_name.trim().length < 2) errors.cardholder_name = 'Vui lòng nhập tên chủ thẻ.';
    if (!/^(0[1-9]|1[0-2])\/\d{2}$/.test(card.issue_date)) {
      errors.issue_date = 'Nhập ngày phát hành theo định dạng MM/YY.';
    } else {
      const [month, year] = card.issue_date.split('/').map(Number);
      if (new Date(2000 + year, month - 1, 1) > new Date()) {
        errors.issue_date = 'Ngày phát hành không được ở tương lai.';
      }
    }
    setFieldErrors((previous) => {
      const next = { ...previous };
      for (const key of ['card_number', 'cardholder_name', 'issue_date']) delete next[key];
      return { ...next, ...errors };
    });
    return Object.keys(errors).length === 0;
  };

  const startSession = async () => {
    if (method !== 'vnpay') return;
    if (!validateSponsor()) return;
    if (!bankCode) {
      setError('Vui lòng chọn ngân hàng để tiếp tục.');
      return;
    }

    setBusy(true);
    setError('');
    try {
      const data = await api.post(`/payments/pledge/${encodeURIComponent(pledge.id)}/session`, {});
      if (data?.already_paid || data?.mode === 'paid') {
        toast('Cam kết này đã được thanh toán.', 'success');
        onPaid?.(data);
        onClose?.();
        return;
      }
      if (data?.mode === 'vnpay') {
        if (!data.payment_url) throw new Error('Cổng VNPay chưa sẵn sàng. Vui lòng thử lại sau.');
        window.location.assign(data.payment_url);
        return;
      }
      setSession(data);
      setStep('card');
    } catch (err) {
      setError(err.message || 'Không mở được phiên thanh toán. Vui lòng thử lại.');
    } finally {
      setBusy(false);
    }
  };

  const sendOtp = async ({ resend = false } = {}) => {
    if (!validateSponsor() || !validateCard()) return;

    setBusy(true);
    setError('');
    try {
      const data = await api.post(`/payments/pledge/${encodeURIComponent(pledge.id)}/otp/send`, {
        sponsor: {
          full_name: sponsor.full_name.trim(),
          phone: sponsor.phone.trim(),
          email: sponsor.email.trim(),
        },
        bank: {
          bank_code: bankCode,
          card_number: card.card_number.replace(/\D/g, ''),
          cardholder_name: card.cardholder_name.trim(),
          issue_date: card.issue_date,
        },
      });
      setOtpInfo(data);
      setOtp('');
      setStep('otp');
      setResendIn(30);
      if (resend) toast('Đã gửi lại mã OTP.', 'success');
      if (!data.delivered && !data.dev_otp) {
        setError('Chưa gửi được email OTP. Vui lòng kiểm tra địa chỉ email hoặc thử lại.');
      }
    } catch (err) {
      setError(err.message || 'Không gửi được mã OTP. Vui lòng thử lại.');
    } finally {
      setBusy(false);
    }
  };

  const verifyOtp = async () => {
    if (!/^\d{6}$/.test(otp)) {
      setError('Vui lòng nhập đủ 6 chữ số OTP.');
      return;
    }

    setBusy(true);
    setError('');
    try {
      const data = await api.post(`/payments/pledge/${encodeURIComponent(pledge.id)}/otp/verify`, { otp });
      setResult(data);
      setStep('success');
      onPaid?.(data);
      toast('Thanh toán thành công.', 'success');
    } catch (err) {
      setError(err.message || 'Xác thực OTP thất bại. Vui lòng thử lại.');
      setOtp('');
    } finally {
      setBusy(false);
    }
  };

  const cancelPayment = async () => {
    setBusy(true);
    setError('');
    try {
      await api.post(`/payments/pledge/${encodeURIComponent(pledge.id)}/cancel`, {});
      onClose?.();
    } catch (err) {
      setError(err.message || 'Không huỷ được thanh toán. Vui lòng thử lại.');
    } finally {
      setBusy(false);
    }
  };

  const handleClose = () => {
    if (busy) return;
    onClose?.();
  };

  const title =
    step === 'success'
      ? 'Thanh toán thành công'
      : step === 'otp'
        ? 'Xác thực OTP'
        : step === 'card'
          ? 'Xác nhận thanh toán'
          : 'Thanh toán cam kết';

  const footer =
    step === 'info' ? (
      <>
        <button className="btn-ghost text-sm" onClick={handleClose} disabled={busy}>
          Hủy
        </button>
        <button
          className="btn-primary text-sm disabled:opacity-60"
          onClick={startSession}
          disabled={busy || method !== 'vnpay' || !bankCode}
        >
          {busy ? (
            <>
              <Spinner className="mr-1 h-3 w-3" /> Đang mở…
            </>
          ) : (
            'Tiếp tục thanh toán'
          )}
        </button>
      </>
    ) : step === 'card' ? (
      <>
        <button
          className="btn-ghost border-red-200 text-sm text-red-600 hover:bg-red-50"
          onClick={cancelPayment}
          disabled={busy}
        >
          Hủy thanh toán
        </button>
        <button className="btn-primary text-sm disabled:opacity-60" onClick={() => sendOtp()} disabled={busy}>
          {busy ? (
            <>
              <Spinner className="mr-1 h-3 w-3" /> Đang gửi OTP…
            </>
          ) : (
            'Tiếp tục thanh toán'
          )}
        </button>
      </>
    ) : step === 'otp' ? (
      <>
        <button className="btn-ghost text-sm" onClick={() => setStep('card')} disabled={busy}>
          Quay lại
        </button>
        <button className="btn-primary text-sm disabled:opacity-60" onClick={verifyOtp} disabled={busy}>
          {busy ? (
            <>
              <Spinner className="mr-1 h-3 w-3" /> Đang xác thực…
            </>
          ) : (
            'Xác nhận'
          )}
        </button>
      </>
    ) : (
      <button className="btn-primary text-sm" onClick={handleClose}>
        Hoàn tất
      </button>
    );

  return (
    <Modal
      open={open}
      title={title}
      onClose={busy ? undefined : handleClose}
      footer={footer}
      wide
    >
      <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-medium">
        {STEP_LABELS.map(([key, label], index) => {
          const order = STEP_LABELS.findIndex(([stepKey]) => stepKey === step);
          const active = key === step;
          const done = index < order;
          return (
            <span key={key} className="flex items-center gap-1.5">
              {index > 0 && <span className="text-slate-300">›</span>}
              <span
                className={`rounded-full px-2 py-0.5 ${
                  active
                    ? 'bg-emerald-600 text-white'
                    : done
                      ? 'bg-emerald-100 text-emerald-700'
                      : 'bg-slate-100 text-slate-500'
                }`}
              >
                {index + 1}. {label}
              </span>
            </span>
          );
        })}
      </div>

      {step === 'info' && (
        <>
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
            <div className="mb-1 text-[11px] font-bold uppercase tracking-wide text-slate-500">
              Thông tin thanh toán
            </div>
            <Row label="ID dự án">
              <span className="break-all text-xs">{pledge.project_id}</span>
            </Row>
            <Row label="Tên dự án">{pledge.project_title || '—'}</Row>
            <Row label="Số tiền cam kết" strong>
              <span className="text-emerald-700">{vnd(pledge.amount)}</span>
            </Row>
            <Row label="Hạn thanh toán">{formatDate(pledge.payment_due_at || pledge.payment_deadline)}</Row>
          </div>

          <div className="space-y-2">
            <div className="text-sm font-semibold">Thông tin nhà tài trợ</div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600" htmlFor="payment-full-name">
                Họ tên
              </label>
              <input
                id="payment-full-name"
                className={`input ${fieldErrors.full_name ? 'input-error' : ''}`}
                value={sponsor.full_name}
                onChange={(event) => setSponsor({ ...sponsor, full_name: event.target.value })}
                placeholder="Nguyễn Văn A"
                autoComplete="name"
              />
              <FieldError>{fieldErrors.full_name}</FieldError>
            </div>
            <div className="grid gap-2 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-600" htmlFor="payment-phone">
                  Số điện thoại
                </label>
                <input
                  id="payment-phone"
                  className={`input ${fieldErrors.phone ? 'input-error' : ''}`}
                  value={sponsor.phone}
                  onChange={(event) => setSponsor({ ...sponsor, phone: event.target.value })}
                  placeholder="0912345678"
                  inputMode="tel"
                  autoComplete="tel"
                />
                <FieldError>{fieldErrors.phone}</FieldError>
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-600" htmlFor="payment-email">
                  Email nhận OTP
                </label>
                <input
                  id="payment-email"
                  className={`input ${fieldErrors.email ? 'input-error' : ''}`}
                  value={sponsor.email}
                  onChange={(event) => setSponsor({ ...sponsor, email: event.target.value })}
                  placeholder="ban@email.com"
                  type="email"
                  autoComplete="email"
                />
                <FieldError>{fieldErrors.email}</FieldError>
              </div>
            </div>
          </div>

          <div className="space-y-2">
            <div className="text-sm font-semibold">Phương thức thanh toán</div>
            <button
              type="button"
              className={`flex w-full items-center gap-3 rounded-xl border p-3 text-left transition ${
                method === 'vnpay'
                  ? 'border-emerald-500 bg-emerald-50 ring-2 ring-emerald-200'
                  : 'border-slate-200 hover:bg-slate-50'
              }`}
              onClick={() => setMethod('vnpay')}
            >
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-blue-700 text-sm font-bold text-white">
                V
              </span>
              <span className="min-w-0 flex-1">
                <b>VNPay</b>
                <span className="block text-xs text-slate-500">Thanh toán qua cổng VNPay</span>
              </span>
              {method === 'vnpay' && <span className="badge bg-emerald-100 text-emerald-700">Đã chọn</span>}
            </button>

            {method === 'vnpay' && (
              <div className="rounded-xl border border-slate-200 p-3">
                <div className="mb-2 text-xs font-semibold text-slate-600">Chọn ngân hàng</div>
                <div className="grid grid-cols-2 gap-2">
                  {BANKS.map((bank) => (
                    <button
                      key={bank.code}
                      type="button"
                      className={`flex items-center gap-2 rounded-xl border p-2.5 text-left transition ${
                        bankCode === bank.code
                          ? 'border-emerald-500 bg-emerald-50 ring-2 ring-emerald-200'
                          : 'border-slate-200 hover:bg-slate-50'
                      }`}
                      onClick={() => {
                        setBankCode(bank.code);
                        setError('');
                      }}
                    >
                      <span
                        className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[10px] font-bold text-white ${bank.color}`}
                      >
                        {bank.short}
                      </span>
                      <span className="min-w-0 text-sm font-semibold">{bank.name}</span>
                    </button>
                  ))}
                </div>
                {!bankCode && <p className="mt-2 text-xs text-slate-500">Chọn ngân hàng để tiếp tục.</p>}
              </div>
            )}

            <button
              type="button"
              className="flex w-full cursor-not-allowed items-center gap-3 rounded-xl border border-slate-200 p-3 text-left opacity-60"
              disabled
              aria-disabled="true"
            >
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-pink-600 text-sm font-bold text-white">
                M
              </span>
              <span className="min-w-0 flex-1">
                <b>MoMo</b>
                <span className="block text-xs text-slate-500">Ví điện tử MoMo</span>
              </span>
              <span className="badge bg-slate-100 text-slate-500">Sắp hỗ trợ</span>
            </button>
          </div>
        </>
      )}

      {step === 'card' && (
        <>
          <div className="grid gap-3 md:grid-cols-2">
            <div className="rounded-xl border border-slate-200 p-3">
              <div className="mb-1 text-[11px] font-bold uppercase tracking-wide text-slate-500">
                Thông tin thanh toán
              </div>
              <Row label="Số tiền cam kết">{vnd(pledge.amount)}</Row>
              <Row label="Số tiền thanh toán" strong>
                <span className="text-emerald-700">{vnd(amount)}</span>
              </Row>
              <Row label="Phí giao dịch">
                <span className="text-emerald-700">0đ</span>
              </Row>
              <Row label="ID dự án">
                <span className="break-all text-xs">{pledge.project_id}</span>
              </Row>
              <Row label="Tên dự án">{pledge.project_title || '—'}</Row>
              <div className="mt-2 break-all border-t border-slate-200 pt-2 text-[11px] text-slate-400">
                Mã giao dịch: {session?.transaction?.gateway_ref || '—'}
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 p-3">
              <div className="mb-2 flex items-center justify-between gap-2">
                <div className="text-[11px] font-bold uppercase tracking-wide text-slate-500">
                  Thông tin ngân hàng
                </div>
                <span className="badge bg-slate-100 text-slate-600">{selectedBank?.name || '—'}</span>
              </div>
              <div className="space-y-2">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-600" htmlFor="payment-card-number">
                    Số thẻ
                  </label>
                  <input
                    id="payment-card-number"
                    className={`input ${fieldErrors.card_number ? 'input-error' : ''}`}
                    value={card.card_number}
                    onChange={(event) =>
                      setCard({ ...card, card_number: formatCardNumber(event.target.value) })
                    }
                    placeholder="9704 0000 0000 0000"
                    inputMode="numeric"
                    autoComplete="cc-number"
                  />
                  <FieldError>{fieldErrors.card_number}</FieldError>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-600" htmlFor="payment-cardholder">
                    Tên chủ thẻ
                  </label>
                  <input
                    id="payment-cardholder"
                    className={`input ${fieldErrors.cardholder_name ? 'input-error' : ''}`}
                    value={card.cardholder_name}
                    onChange={(event) => setCard({ ...card, cardholder_name: event.target.value })}
                    placeholder="NGUYEN VAN A"
                    autoComplete="cc-name"
                  />
                  <FieldError>{fieldErrors.cardholder_name}</FieldError>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-600" htmlFor="payment-issue-date">
                    Ngày phát hành
                  </label>
                  <input
                    id="payment-issue-date"
                    className={`input ${fieldErrors.issue_date ? 'input-error' : ''}`}
                    value={card.issue_date}
                    onChange={(event) =>
                      setCard({ ...card, issue_date: formatIssueDate(event.target.value) })
                    }
                    placeholder="MM/YY"
                    inputMode="numeric"
                    maxLength={5}
                    autoComplete="cc-exp"
                  />
                  <FieldError>{fieldErrors.issue_date}</FieldError>
                </div>
              </div>
            </div>
          </div>

          <div className="rounded-xl border border-sky-200 bg-sky-50 p-3 text-xs text-sky-800">
            <b>Giao dịch mô phỏng.</b> Hệ thống không kết nối ngân hàng thật và không lưu số thẻ đầy đủ. Mã OTP sẽ
            được gửi tới email <b>{sponsor.email}</b>.
          </div>
        </>
      )}

      {step === 'otp' && (
        <>
          <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-900">
            Mã xác thực đã được gửi tới <b>{otpInfo?.masked_email || sponsor.email}</b>.
            <div className="mt-1 text-xs text-emerald-700">
              Mã có hiệu lực đến {formatDateTime(otpInfo?.expires_at)}. Không chia sẻ mã với bất kỳ ai.
            </div>
          </div>

          {otpInfo?.dev_otp && (
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800">
              Môi trường phát triển: mã OTP là <b className="font-mono text-sm">{otpInfo.dev_otp}</b>.
            </div>
          )}

          <div>
            <label className="mb-1 block text-xs font-medium text-slate-600" htmlFor="payment-otp">
              Mã OTP
            </label>
            <input
              id="payment-otp"
              className="input text-center text-2xl font-bold tracking-[0.5em]"
              value={otp}
              onChange={(event) => setOtp(event.target.value.replace(/\D/g, '').slice(0, 6))}
              placeholder="••••••"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              autoFocus
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="text-slate-500">Không nhận được mã?</span>
            <button
              type="button"
              className="link font-medium disabled:cursor-not-allowed disabled:opacity-50"
              onClick={() => sendOtp({ resend: true })}
              disabled={busy || resendIn > 0}
            >
              {resendIn > 0 ? `Gửi lại sau ${resendIn}s` : 'Gửi lại mã'}
            </button>
          </div>
        </>
      )}

      {step === 'success' && (
        <>
          <div className="text-center">
            <div className="text-4xl">✅</div>
            <h3 className="mt-1 text-lg font-bold text-emerald-700">Thanh toán thành công</h3>
            <p className="text-sm text-slate-500">Khoản cam kết đã được ghi nhận cho dự án.</p>
          </div>

          <div className="rounded-xl border border-slate-200 p-3">
            <div className="mb-1 text-[11px] font-bold uppercase tracking-wide text-slate-500">
              Thông tin thanh toán
            </div>
            <Row label="Mã giao dịch">
              <span className="break-all text-xs">{result?.transaction?.gateway_ref || '—'}</span>
            </Row>
            <Row label="Số tiền thanh toán" strong>
              <span className="text-emerald-700">{vnd(result?.payment?.total ?? pledge.amount)}</span>
            </Row>
            <Row label="Phí giao dịch">
              <span className="text-emerald-700">0đ</span>
            </Row>
            <Row label="Phương thức">{result?.payment?.method || 'VNPay'}</Row>
            <Row label="Ngân hàng">{result?.payment?.bank_name || selectedBank?.name || '—'}</Row>
            <Row label="Số thẻ">
              {result?.payment?.card_last4 ? `•••• ${result.payment.card_last4}` : '—'}
            </Row>
            <Row label="Thời gian">{formatDateTime(result?.transaction?.paid_at)}</Row>
            <Row label="ID dự án">
              <span className="break-all text-xs">{result?.project?.id || pledge.project_id}</span>
            </Row>
            <Row label="Tên dự án">{result?.project?.title || pledge.project_title}</Row>
          </div>

          <div className="rounded-xl border border-slate-200 p-3">
            <div className="mb-1 text-[11px] font-bold uppercase tracking-wide text-slate-500">
              Thông tin nhà đầu tư
            </div>
            <Row label="Họ tên">{result?.investor?.full_name || sponsor.full_name}</Row>
            <Row label="Số điện thoại">{result?.investor?.phone || sponsor.phone}</Row>
            <Row label="Email">{result?.investor?.email || sponsor.email}</Row>
          </div>
        </>
      )}

      {error && <div className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</div>}
    </Modal>
  );
}
