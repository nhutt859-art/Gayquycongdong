import { useEffect, useState } from 'react';
import { useApp } from '../context/AppContext';
import { api } from '../lib/api';
import { formatDate, vnd } from '../lib/format';
import { Modal, Spinner } from './ui';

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

/**
 * Thanh toán cam kết đã đến hạn:
 * - Chọn VNPay (MoMo sẽ hỗ trợ sau).
 * - Nhấn “Tiếp tục thanh toán” để chuyển sang cổng VNPay sandbox.
 *
 * Không nhập thẻ/ngân hàng và không gửi OTP trong web; VNPay xử lý toàn bộ
 * phần xác thực thanh toán trên trang của họ.
 */
export default function PaymentMethodsModal({ open, pledge, onClose, onPaid }) {
  const { toast } = useApp();
  const [method, setMethod] = useState('vnpay');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return;
    setMethod('vnpay');
    setBusy(false);
    setError('');
  }, [open, pledge?.id]);

  if (!pledge) return null;

  const continuePayment = async () => {
    if (method !== 'vnpay') return;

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
      if (!data?.payment_url) {
        throw new Error('Cổng VNPay chưa sẵn sàng. Vui lòng thử lại sau.');
      }
      window.location.assign(data.payment_url);
    } catch (err) {
      setError(err.message || 'Không mở được cổng thanh toán. Vui lòng thử lại.');
      setBusy(false);
    }
  };

  const footer = (
    <>
      <button className="btn-ghost text-sm" onClick={onClose} disabled={busy}>
        Hủy
      </button>
      <button
        className="btn-primary text-sm disabled:opacity-60"
        onClick={continuePayment}
        disabled={busy || method !== 'vnpay'}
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
  );

  return (
    <Modal
      open={open}
      title="Thanh toán cam kết"
      onClose={busy ? undefined : onClose}
      footer={footer}
      wide
    >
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
            <span className="block text-xs text-slate-500">Thanh toán qua cổng VNPay sandbox</span>
          </span>
          {method === 'vnpay' && <span className="badge bg-emerald-100 text-emerald-700">Đã chọn</span>}
        </button>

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

      <div className="rounded-xl border border-sky-200 bg-sky-50 p-3 text-xs text-sky-800">
        Sau khi nhấn <b>Tiếp tục thanh toán</b>, bạn sẽ được chuyển sang trang thanh toán VNPay sandbox để chọn
        ngân hàng và hoàn tất giao dịch. Website không lưu thông tin thẻ của bạn.
      </div>

      {error && <div className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</div>}
    </Modal>
  );
}
