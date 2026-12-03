import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { api } from '../lib/api';
import { useApp } from '../context/AppContext';
import { AIBox, ErrorState, Loading, ProjectCover, Spinner, StatusBadge } from '../components/ui';
import MoneyInput from '../components/MoneyInput';
import { daysLeft, formatDate, percent, pledgeStatusVi, vnd } from '../lib/format';

const MIN_AMOUNT = 10000;
const QUICK_AMOUNTS = [100000, 200000, 500000, 2000000];

const STEPS = [
  [1, '1. Chọn mức'],
  [2, '2. Cam kết'],
  [3, '3. Hoàn tất'],
];

export default function Checkout() {
  const { id } = useParams();
  const [sp] = useSearchParams();
  const { currentUser, toast } = useApp();
  const [project, setProject] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [amountDraft, setAmountDraft] = useState(null);
  const [amountPresetKey, setAmountPresetKey] = useState('');
  const [anonymous, setAnonymous] = useState(false);
  const [step, setStep] = useState(1);
  const [accepted, setAccepted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState(null);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    try {
      const data = await api.get(`/projects/${id}`);
      setProject(data);
    } catch (err) {
      setLoadError(err.message);
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    load();
  }, [load]);

  const preset = useMemo(() => {
    if (!project) return null;
    const rewardId = sp.get('reward');
    return project.rewards.find((r) => r.id === rewardId) || null;
  }, [project, sp]);

  // Tiền mặc định lấy theo gói tri ân ngay khi render; không dùng useEffect
  // để tránh ghi đè số người dùng vừa nhập khi project được tải lại.
  const presetKey = preset?.id || '';
  if (amountPresetKey !== presetKey) {
    setAmountPresetKey(presetKey);
    setAmountDraft(null);
  }
  const amount = amountDraft ?? (preset ? String(preset.min_amount) : '200000');
  const setAmount = (value) => setAmountDraft(value == null ? null : String(value));

  const minAmount = preset ? Number(preset.min_amount) : MIN_AMOUNT;
  const amountNumber = Number(amount) || 0;
  const validAmount = amountNumber >= minAmount;

  if (loading) return <Loading text="Đang chuẩn bị trang cam kết…" />;
  if (loadError) return <ErrorState message={loadError} onRetry={load} />;
  if (!project) return null;

  const canPledge = project.can_pledge;
  const soldOut = preset && preset.remaining <= 0;
  const myPledge = project.my_pledge;
  const successTarget = Number(project.success_target_amount || Math.round(Number(project.goal_amount) * 1.5));

  let blockedMessage = '';
  if (!currentUser) blockedMessage = 'Bạn cần đăng nhập để cam kết tài trợ.';
  else if (project.owner_id === currentUser.id) blockedMessage = 'Bạn không thể tài trợ chính dự án của mình.';
  else if (currentUser.role === 'admin') blockedMessage = 'Quản trị viên không thực hiện tài trợ.';
  else if (myPledge) blockedMessage = 'Bạn đã cam kết cho dự án này.';
  else if (project.status === 'suspended') blockedMessage = 'Dự án đang tạm ngưng do chủ dự án bị khóa tài khoản.';
  else if (project.status === 'payment_collection') blockedMessage = 'Dự án đã thành công và đang nhận tiền, không nhận cam kết mới.';
  else if (project.status !== 'active') blockedMessage = 'Dự án không còn ở trạng thái đang gây quỹ.';
  else if (daysLeft(project.end_date) === 'Đã kết thúc') blockedMessage = 'Chiến dịch đã hết hạn.';

  const goToCommitment = () => {
    setError('');
    if (soldOut) {
      setError('Gói tri ân đã hết suất, vui lòng chọn gói khác.');
      return;
    }
    if (!validAmount) {
      setError(`Số tiền tối thiểu là ${vnd(minAmount)}${preset ? ` cho gói “${preset.title}”` : ''}.`);
      return;
    }
    setStep(2);
  };

  const commit = async () => {
    if (!accepted) {
      setError('Bạn cần đọc và đồng ý với bản cam kết tài trợ.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const data = await api.post(`/projects/${project.id}/pledges`, {
        amount: amountNumber,
        reward_id: preset?.id || null,
        is_anonymous: anonymous,
        commitment_accepted: true,
      });
      setResult(data);
      setProject((p) => ({
        ...p,
        ...(data.project || {}),
        my_pledge: data.pledge,
        my_pledge_total: Number(data.pledge?.amount || amountNumber),
        can_pledge: false,
      }));
      setStep(3);
      toast('Đã ghi nhận cam kết tài trợ.', 'success');
    } catch (err) {
      setError(err.message);
      toast(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <div className="card p-5">
        <div className="flex flex-wrap items-start gap-3">
          <ProjectCover project={project} className="h-20 w-28 shrink-0" emojiClass="text-3xl" />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <StatusBadge status={project.status} />
              <span className="text-xs text-slate-500">{daysLeft(project.end_date)}</span>
              {project.project_code && <span className="badge bg-slate-100 text-slate-600">{project.project_code}</span>}
            </div>
            <Link to={`/du-an/${project.id}`} className="mt-1 block font-bold link">{project.title}</Link>
            <div className="text-xs text-slate-500">
              {percent(project)}% · {vnd(project.current_amount)} / {vnd(project.goal_amount)} · ngưỡng thành công{' '}
              <b>{vnd(successTarget)}</b> (150%)
            </div>
          </div>
        </div>
      </div>

      <div className="card space-y-4 p-5">
        <h1 className="text-xl font-bold">Cam kết tài trợ dự án</h1>
        <div className="flex gap-2 text-sm">
          {STEPS.map(([n, label]) => (
            <span key={n} className={`flex-1 rounded-lg py-1 text-center font-medium ${step === n ? 'bg-slate-800 text-white' : 'bg-slate-100 text-slate-500'}`}>
              {label}
            </span>
          ))}
        </div>

        {!canPledge && (
          <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
            ⛔ {blockedMessage}
            {myPledge?.status === 'payment_due' && (
              <div className="mt-2">
                <Link to={`/du-an-cua-toi?payment=${myPledge.id}`} className="btn-primary inline-block text-sm">
                  Thanh toán trong Dự án của tôi
                </Link>
                <div className="mt-1 text-xs">
                  Hạn thanh toán: <b>{formatDate(myPledge.payment_due_at || project.payment_deadline)}</b>
                </div>
              </div>
            )}
            {myPledge && (
              <div className="mt-2 rounded-lg bg-white/60 p-2 text-xs">
                Cam kết hiện tại: <b>{vnd(myPledge.amount)}</b> ·{' '}
                <b>{pledgeStatusVi[myPledge.status] || myPledge.status}</b>
              </div>
            )}
            <div className="mt-2">
              <Link to={`/du-an/${project.id}`} className="link font-semibold">← Về trang dự án</Link>
            </div>
          </div>
        )}

        {error && <div className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</div>}

        {step === 1 && (
          <>
            <div>
              <label className="text-sm font-semibold">Số tiền cam kết (đ)</label>
              <div className="mt-1 text-xs text-slate-500">Tối thiểu {vnd(minAmount)}</div>
              <MoneyInput
                className="input mt-2"
                value={amount}
                onChange={setAmount}
                placeholder="200.000"
                aria-label="Số tiền cam kết"
              />
              <div className="mt-2 flex flex-wrap gap-2">
                {QUICK_AMOUNTS.filter((m) => m >= minAmount).map((m) => (
                  <button key={m} className={`btn-ghost text-sm ${amountNumber === m ? '!border-emerald-500 !text-emerald-700' : ''}`} onClick={() => setAmount(String(m))}>
                    {vnd(m)}
                  </button>
                ))}
              </div>
            </div>

            {preset ? (
              <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm">
                <b>Gói đã chọn: {preset.title}</b>
                <div className="text-xs text-slate-600">Tối thiểu {vnd(preset.min_amount)} · còn {preset.remaining} suất</div>
                {preset.description && <div className="mt-1 text-xs text-slate-600">{preset.description}</div>}
                <Link to={`/du-an/${project.id}?tab=goi`} className="link mt-1 inline-block text-xs">Đổi gói khác</Link>
              </div>
            ) : (
              <div className="rounded-xl bg-slate-50 p-3 text-sm text-slate-600">Bạn đang cam kết tự do, không kèm quà tri ân.</div>
            )}

            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={anonymous} onChange={(e) => setAnonymous(e.target.checked)} />
              Tài trợ ẩn danh (tên không hiển thị công khai)
            </label>

            <AIBox variant="info">
              <b>Bạn chưa cần thanh toán ở bước này.</b>
              <div className="mt-1 text-xs">
                Cam kết chỉ được thanh toán khi dự án đạt ngưỡng 150% mục tiêu vào cuối thời gian gây quỹ hoặc chủ dự án
                đóng sớm khi đã đủ ngưỡng.
              </div>
            </AIBox>

            <button className="btn-primary w-full disabled:opacity-50" disabled={!canPledge} onClick={goToCommitment}>
              Tiếp tục xem cam kết
            </button>
          </>
        )}

        {step === 2 && (
          <>
            <div className="rounded-xl bg-slate-50 p-3 text-sm">
              <div className="flex justify-between gap-2"><span>Số tiền cam kết</span><b>{vnd(amountNumber)}</b></div>
              <div className="flex justify-between gap-2"><span>Dự án</span><b className="text-right">{project.title}</b></div>
              <div className="flex justify-between gap-2"><span>Mã dự án</span><b>{project.project_code || '—'}</b></div>
              {preset && <div className="flex justify-between gap-2"><span>Gói tri ân</span><b>{preset.title}</b></div>}
              <div className="flex justify-between gap-2"><span>Ẩn danh</span><b>{anonymous ? 'Có' : 'Không'}</b></div>
            </div>

            <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 p-4 text-sm text-slate-700">
              <h2 className="font-bold text-emerald-800">Bản cam kết tài trợ</h2>
              <ol className="mt-2 list-decimal space-y-1.5 pl-5 text-[13px] leading-relaxed">
                <li>
                  Tôi cam kết tài trợ <b>{vnd(amountNumber)}</b> cho dự án <b>“{project.title}”</b>
                  {project.project_code ? <> (mã <b>{project.project_code}</b>)</> : null}.
                </li>
                <li>
                  Cam kết này <b>chưa phát sinh thanh toán</b>. Tôi chỉ thanh toán sau khi dự án thành công — tổng cam kết
                  đạt tối thiểu <b>150% mục tiêu</b> ({vnd(successTarget)}) vào cuối thời gian gây quỹ, hoặc khi chủ dự án
                  đóng sớm vì đã đủ ngưỡng.
                </li>
                <li>
                  Khi dự án thành công, hệ thống gửi email nhắc thanh toán. Tôi vào mục <b>Dự án của tôi</b> để thanh
                  toán qua VNPay trong <b>5 ngày</b> kể từ khi nhận thông báo.
                </li>
                <li>
                  Hệ thống nhắc thanh toán sau <b>2 ngày</b>. Quá hạn, tôi bị trừ <b>10 điểm tín nhiệm</b>; nếu điểm tín nhiệm
                  xuống dưới 50, tài khoản sẽ bị khóa.
                </li>
                <li>
                  Mỗi nhà tài trợ chỉ được cam kết <b>một lần cho mỗi dự án</b>. Cam kết không thể sửa hoặc hủy sau khi xác nhận.
                </li>
                <li>
                  Nếu dự án thất bại, cam kết được hủy tự động và tôi <b>không phải thanh toán</b>.
                </li>
              </ol>
            </div>

            <label className="flex items-start gap-2 rounded-xl border border-slate-200 p-3 text-sm">
              <input type="checkbox" className="mt-0.5" checked={accepted} onChange={(e) => setAccepted(e.target.checked)} />
              <span>Tôi đã đọc, hiểu và đồng ý với bản cam kết tài trợ ở trên.</span>
            </label>

            <div className="flex gap-2">
              <button className="btn-ghost flex-1" onClick={() => { setStep(1); setError(''); }} disabled={busy}>
                Quay lại
              </button>
              <button className="btn-primary flex-1 disabled:opacity-60" onClick={commit} disabled={busy || !accepted || !canPledge}>
                {busy ? <><Spinner className="mr-1 h-3 w-3" /> Đang ghi nhận…</> : 'Xác nhận cam kết'}
              </button>
            </div>
          </>
        )}

        {step === 3 && (
          <div className="space-y-3 text-center">
            <div className="text-5xl">🤝</div>
            <h2 className="text-xl font-bold text-emerald-700">Đã ghi nhận cam kết tài trợ</h2>
            <p className="text-sm text-slate-600">
              Cảm ơn bạn đã đồng hành cùng dự án. Bạn <b>chưa cần thanh toán</b> ở bước này.
            </p>
            <div className="rounded-xl bg-slate-50 p-3 text-left text-sm">
              <div className="flex justify-between gap-2"><span>Dự án</span><b className="text-right">{project.title}</b></div>
              <div className="flex justify-between gap-2"><span>Mã dự án</span><b>{project.project_code || result?.project?.project_code || '—'}</b></div>
              <div className="flex justify-between gap-2"><span>Số tiền cam kết</span><b>{vnd(result?.pledge?.amount || amountNumber)}</b></div>
              <div className="flex justify-between gap-2"><span>Trạng thái</span><b>{pledgeStatusVi[result?.pledge?.status] || 'Đã cam kết'}</b></div>
            </div>
            <div className="rounded-xl border border-sky-200 bg-sky-50 p-3 text-left text-xs text-sky-800">
              Khi dự án đạt 150% mục tiêu và kết thúc gây quỹ, bạn sẽ nhận email nhắc thanh toán. Vào mục “Dự án của
              tôi” để thanh toán qua VNPay trong vòng 5 ngày. Nếu dự án không thành công, cam kết sẽ tự động được hủy và
              bạn không phải thanh toán.
            </div>
            <div className="flex flex-wrap justify-center gap-2">
              <Link to={`/du-an/${project.id}`} className="btn-primary text-sm">Xem dự án</Link>
              <Link to="/du-an-cua-toi" className="btn-ghost text-sm">Dự án của tôi</Link>
              <Link to="/ca-nhan" className="btn-ghost text-sm">Lịch sử tài trợ</Link>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
