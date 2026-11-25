import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { api } from '../lib/api';
import { useApp } from '../context/AppContext';
import {
  EmptyState,
  ErrorState,
  Loading,
  Modal,
  PageHeader,
  Spinner,
  StatCard,
  StatusBadge,
} from '../components/ui';
import {
  formatDate,
  kycVi,
  pledgeStatusColor,
  pledgeStatusVi,
  roleVi,
  transactionStatusText,
  transactionTypeVi,
  vnd,
} from '../lib/format';
import { isValidVietnamesePhone, PHONE_HINT } from '../lib/phone';
import { readDocumentImage } from '../lib/images';
import {
  KYC_DOCUMENT_TYPES,
  kycErrorMessage,
  maxBirthDate,
  minBirthDate,
  validateKycDraft,
} from '../lib/kyc';

const EMPTY_PROJECTS = { owned: [], collaborating: [], invitations: [] };

function emptyKycForm(user) {
  return {
    full_name: user?.full_name || '',
    dob: '',
    phone: user?.phone || '',
    email: user?.email || '',
    address: '',
    document_type: 'cccd',
    document_number: '',
    front_image: '',
    back_image: '',
  };
}

function DocumentUpload({ label, hint, value, busy, onChange, onClear }) {
  return (
    <div>
      <div className="text-xs font-semibold">{label}</div>
      <label className="mt-1 block cursor-pointer overflow-hidden rounded-xl border-2 border-dashed border-slate-300 bg-slate-50 text-center transition hover:border-emerald-400">
        {value ? (
          <img src={value} alt={label} className="h-40 w-full bg-slate-100 object-contain" />
        ) : (
          <div className="flex h-40 flex-col items-center justify-center gap-1 p-3 text-xs text-slate-500">
            <span className="text-2xl">📷</span>
            <span className="font-semibold text-emerald-700">Chọn ảnh giấy tờ</span>
            <span>{hint}</span>
          </div>
        )}
        <input type="file" accept="image/*" className="hidden" onChange={onChange} disabled={busy} />
      </label>
      <div className="mt-1 flex items-center justify-between gap-2 text-xs text-slate-500">
        <span>{busy ? <><Spinner className="mr-1 h-3 w-3" /> Đang xử lý ảnh…</> : 'JPG/PNG/HEIC/WEBP · ảnh dọc hoặc ngang đều được'}</span>
        {value && !busy && (
          <button type="button" className="shrink-0 text-red-500 hover:underline" onClick={onClear}>
            Xóa ảnh
          </button>
        )}
      </div>
    </div>
  );
}

export default function Profile() {
  const {
    currentUser,
    stats,
    interests,
    refreshSession,
    refreshNotifications,
    updateCurrentUser,
    toast,
    logout,
    resendVerification,
  } = useApp();
  const nav = useNavigate();
  const loc = useLocation();
  const needKyc = loc.state?.needKyc;
  const [tab, setTab] = useState('contributions');
  const [pledges, setPledges] = useState([]);
  const [transactions, setTransactions] = useState([]);
  const [projectData, setProjectData] = useState(EMPTY_PROJECTS);
  const [projectView, setProjectView] = useState('');
  const [kycSummary, setKycSummary] = useState(null);
  const [trust, setTrust] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [emailBusy, setEmailBusy] = useState(false);
  const [emailMsg, setEmailMsg] = useState('');
  const [emailDevUrl, setEmailDevUrl] = useState('');
  const [profileBusy, setProfileBusy] = useState(false);
  const [profileError, setProfileError] = useState('');
  const [logoutOpen, setLogoutOpen] = useState(false);
  const [logoutBusy, setLogoutBusy] = useState(false);
  const [form, setForm] = useState({ full_name: '', phone: '', avatar_url: '' });

  const [kycOpen, setKycOpen] = useState(false);
  const [kycForm, setKycForm] = useState(() => emptyKycForm(currentUser));
  const [kycError, setKycError] = useState('');
  const [kycFieldErrors, setKycFieldErrors] = useState({});
  const [kycBusy, setKycBusy] = useState(false);
  const [kycImageBusy, setKycImageBusy] = useState('');
  const kycImageSeq = useRef({ front: 0, back: 0 });
  const [kycMsg, setKycMsg] = useState('');
  const [kycDevUrl, setKycDevUrl] = useState('');
  const [kycResendBusy, setKycResendBusy] = useState(false);

  useEffect(() => {
    if (!currentUser) return;
    setForm({
      full_name: currentUser.full_name || '',
      phone: currentUser.phone || '',
      avatar_url: currentUser.avatar_url || '',
    });
  }, [currentUser]);

  const loadKycSummary = useCallback(async () => {
    try {
      const data = await api.get('/me');
      setKycSummary(data?.kyc || null);
      return data?.kyc || null;
    } catch {
      return null;
    }
  }, []);

  const loadTrust = useCallback(async () => {
    try {
      const data = await api.get('/me/trust');
      setTrust(data);
      return data;
    } catch {
      return null;
    }
  }, []);

  const loadHistory = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    try {
      const [pledgeData, txData, projectRes, meData] = await Promise.all([
        api.get('/me/pledges'),
        api.get('/me/transactions'),
        api.get('/me/projects'),
        api.get('/me'),
        loadTrust(),
      ]);
      setPledges(pledgeData?.items || []);
      setTransactions(txData?.items || []);
      setProjectData({
        owned: projectRes?.owned || [],
        collaborating: projectRes?.collaborating || [],
        invitations: projectRes?.invitations || [],
      });
      setKycSummary(meData?.kyc || null);
    } catch (err) {
      setLoadError(err.message);
    } finally {
      setLoading(false);
    }
  }, [loadTrust]);

  useEffect(() => {
    loadHistory();
  }, [loadHistory]);

  const profilePhoneError =
    form.phone.trim() && !isValidVietnamesePhone(form.phone)
      ? `Số điện thoại chưa hợp lệ. ${PHONE_HINT}`
      : '';
  const profilePhoneValid = form.phone.trim() && isValidVietnamesePhone(form.phone);

  const submitNeedKyc = () => {
    setProjectView('owned');
    openKyc();
  };

  const resendEmailVerification = async () => {
    setEmailBusy(true);
    setEmailMsg('');
    setEmailDevUrl('');
    try {
      const data = await resendVerification(currentUser.email);
      setEmailMsg(data.message);
      if (data.dev_verification_url) setEmailDevUrl(data.dev_verification_url);
    } catch (err) {
      setEmailMsg(err.message);
    } finally {
      setEmailBusy(false);
    }
  };

  const saveProfile = async (e) => {
    e.preventDefault();
    setProfileError('');
    if (form.full_name.trim().length < 2) {
      setProfileError('Họ tên tối thiểu 2 ký tự.');
      return;
    }
    if (form.phone.trim() && !isValidVietnamesePhone(form.phone)) {
      setProfileError(`Số điện thoại chưa hợp lệ. ${PHONE_HINT}`);
      return;
    }
    setProfileBusy(true);
    try {
      const data = await api.patch('/me', {
        full_name: form.full_name.trim(),
        phone: form.phone.trim() || null,
        avatar_url: form.avatar_url.trim() || null,
      });
      updateCurrentUser(data.user);
      await loadTrust();
      toast('Đã cập nhật hồ sơ.', 'success');
    } catch (err) {
      setProfileError(err.message);
    } finally {
      setProfileBusy(false);
    }
  };

  const openKyc = () => {
    const source = kycSummary || {};
    setKycForm({
      ...emptyKycForm(currentUser),
      full_name: source.full_name || currentUser?.full_name || '',
      dob: source.dob ? String(source.dob).slice(0, 10) : '',
      phone: source.phone || currentUser?.phone || '',
      email: source.email || currentUser?.email || '',
      address: source.address || '',
      document_type: source.document_type || 'cccd',
    });
    setKycError('');
    setKycFieldErrors({});
    kycImageSeq.current.front += 1;
    kycImageSeq.current.back += 1;
    setKycOpen(true);
  };

  const pickKycImage = (side) => async (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;

    const imageSeq = kycImageSeq.current[side] + 1;
    kycImageSeq.current[side] = imageSeq;

    setKycImageBusy(side);
    setKycError('');

    let dataUrl;
    try {
      const label = side === 'front' ? 'Ảnh mặt trước' : 'Ảnh mặt sau';
      dataUrl = await readDocumentImage(file, label);
    } catch (err) {
      if (imageSeq === kycImageSeq.current[side]) {
        setKycError(err.message);
        setKycImageBusy((current) => (current === side ? '' : current));
      }
      return;
    }
    if (imageSeq !== kycImageSeq.current[side]) return;

    setKycImageBusy((current) => (current === side ? '' : current));
    const field = side === 'front' ? 'front_image' : 'back_image';
    setKycForm((value) => ({ ...value, [field]: dataUrl }));
    setKycFieldErrors((errors) => ({ ...errors, [field]: '' }));
  };

  const clearKycImage = (side) => {
    kycImageSeq.current[side] += 1;
    setKycImageBusy((current) => (current === side ? '' : current));
    const field = side === 'front' ? 'front_image' : 'back_image';
    setKycForm((value) => ({ ...value, [field]: '' }));
    setKycFieldErrors((errors) => ({ ...errors, [field]: '' }));
  };

  const submitKyc = async (e) => {
    e.preventDefault();
    setKycError('');
    const errors = validateKycDraft(kycForm);
    setKycFieldErrors(errors);
    if (Object.keys(errors).length) {
      setKycError('Vui lòng kiểm tra lại các thông tin được đánh dấu.');
      return;
    }

    setKycBusy(true);
    try {
      const payload = {
        ...kycForm,
        full_name: kycForm.full_name.trim().replace(/\s+/g, ' '),
        phone: kycForm.phone.trim(),
        email: kycForm.email.trim(),
        address: kycForm.address.trim().replace(/\s+/g, ' '),
        document_number: kycForm.document_number.replace(/[^A-Za-z0-9]/g, '').toUpperCase(),
        back_image: kycForm.back_image || null,
      };
      const data = await api.post('/me/kyc', payload);
      setKycMsg(data?.message || 'Hồ sơ KYC đã được tiếp nhận.');
      setKycDevUrl(data?.dev_verification_url || '');
      setKycOpen(false);
      await Promise.all([refreshSession(), refreshNotifications(), loadKycSummary()]);
      toast('Đã gửi hồ sơ xác thực danh tính.', 'success');
    } catch (err) {
      setKycError(kycErrorMessage(err));
    } finally {
      setKycBusy(false);
    }
  };

  const resendKycEmail = async () => {
    setKycResendBusy(true);
    setKycMsg('');
    setKycDevUrl('');
    try {
      const data = await api.post('/me/kyc/resend');
      setKycMsg(data?.message || 'Đã gửi lại email xác thực KYC.');
      setKycDevUrl(data?.dev_verification_url || '');
      await refreshSession();
    } catch (err) {
      setKycMsg(kycErrorMessage(err));
    } finally {
      setKycResendBusy(false);
    }
  };

  if (!currentUser) return null;

  const verified = currentUser.kyc_status === 'verified';
  const pending = currentUser.kyc_status === 'pending';
  const documentType = KYC_DOCUMENT_TYPES[kycForm.document_type] || KYC_DOCUMENT_TYPES.cccd;
  const kycPhoneValid = kycForm.phone && isValidVietnamesePhone(kycForm.phone);
  const toggleProjectView = (view) => setProjectView((current) => (current === view ? '' : view));
  const activeProjects = projectView === 'owned' ? projectData.owned : projectData.collaborating;
  const activeProjectLabel = projectView === 'owned' ? 'Dự án của tôi' : 'Dự án cộng tác';
  const maxDob = maxBirthDate();
  const minDob = minBirthDate();

  return (
    <div className="space-y-4">
      <PageHeader
        title="Hồ sơ cá nhân"
        subtitle="Quản lý thông tin, xác thực danh tính và lịch sử giao dịch"
        action={
          currentUser.role !== 'admin' ? (
            <Link to="/tao-du-an" className="btn-primary text-sm">+ Tạo dự án</Link>
          ) : (
            <Link to="/admin" className="btn-primary text-sm">Trang quản trị</Link>
          )
        }
      />

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="Tổng đã tài trợ" value={vnd(stats.total_pledged)} tone="emerald" />
        <StatCard
          label="Dự án của tôi"
          value={stats.owned_projects}
          hint={projectView === 'owned' ? 'Đang hiển thị danh sách bên dưới' : 'Bấm để xem tên dự án'}
          onClick={() => toggleProjectView('owned')}
          active={projectView === 'owned'}
        />
        <StatCard
          label="Dự án cộng tác"
          value={stats.collaborating_projects}
          hint={projectView === 'collaborating' ? 'Đang hiển thị danh sách bên dưới' : 'Bấm để xem tên dự án'}
          onClick={() => toggleProjectView('collaborating')}
          active={projectView === 'collaborating'}
        />
        <StatCard label="Thông báo chưa đọc" value={stats.unread_notifications} tone={stats.unread_notifications ? 'amber' : 'default'} />
      </div>

      {needKyc && !verified && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
          ⛔ Bạn cần đủ <b>100 điểm tín nhiệm</b> để tạo dự án. Xác thực danh tính (KYC) cộng <b>+25 điểm</b>. Bấm{' '}
          <button className="link font-semibold" onClick={submitNeedKyc}>xác thực danh tính</button> để gửi hồ sơ.
        </div>
      )}

      <div className="card p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-bold">Danh sách dự án</h2>
            <p className="text-xs text-slate-500">Bấm “Dự án của tôi” hoặc “Dự án cộng tác” để mở danh sách, sau đó bấm tên dự án để truy cập.</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              className={`rounded-xl px-3 py-1.5 text-sm font-medium ${projectView === 'owned' ? 'bg-slate-800 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'}`}
              onClick={() => toggleProjectView('owned')}
            >
              Dự án của tôi ({projectData.owned.length})
            </button>
            <button
              className={`rounded-xl px-3 py-1.5 text-sm font-medium ${projectView === 'collaborating' ? 'bg-slate-800 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'}`}
              onClick={() => toggleProjectView('collaborating')}
            >
              Dự án cộng tác ({projectData.collaborating.length})
            </button>
          </div>
        </div>

        {!projectView && (
          <p className="mt-3 rounded-xl bg-slate-50 p-3 text-sm text-slate-500">
            {projectData.invitations.length > 0
              ? `Bạn có ${projectData.invitations.length} lời mời cộng tác đang chờ. Mở “Dự án của tôi” để xử lý lời mời.`
              : 'Chọn một danh sách để xem tên các dự án bạn sở hữu hoặc đang cộng tác.'}
          </p>
        )}

        {projectView && (
          <div className="mt-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold">{activeProjectLabel} ({activeProjects.length})</h3>
              <Link to="/du-an-cua-toi" className="link text-xs">Mở trang quản lý dự án →</Link>
            </div>
            {activeProjects.length === 0 ? (
              <p className="mt-2 text-sm text-slate-500">
                {projectView === 'owned' ? 'Bạn chưa sở hữu dự án nào.' : 'Bạn chưa cộng tác dự án nào.'}
              </p>
            ) : (
              <div className="mt-2 divide-y">
                {activeProjects.map((project) => (
                  <div key={project.id} className="flex flex-wrap items-center gap-2 py-2 text-sm">
                    <Link to={`/du-an/${project.id}`} className="min-w-0 flex-1 font-semibold link">
                      {project.cover_emoji || '📁'} {project.title}
                    </Link>
                    <StatusBadge status={project.status} />
                    {project.collab_role && (
                      <span className="badge bg-indigo-100 text-indigo-700">
                        {project.collab_role === 'moderator' ? 'Quản trị nội dung' : 'Biên tập viên'}
                      </span>
                    )}
                    <Link to={`/quan-ly/${project.id}`} className="link text-xs">Quản lý</Link>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      <div className="grid gap-4 md:grid-cols-3">
        <div className="space-y-4">
          <div className="card p-5">
            <div className="flex items-center gap-3">
              <span className="flex h-12 w-12 items-center justify-center rounded-full bg-emerald-100 text-lg font-bold text-emerald-700">
                {currentUser.full_name?.charAt(0)?.toUpperCase() || '?'}
              </span>
              <div className="min-w-0">
                <div className="truncate font-bold">{currentUser.full_name}</div>
                <div className="truncate text-xs text-slate-500">{currentUser.email}</div>
              </div>
            </div>
            <div className="mt-3 flex flex-wrap gap-1.5">
              <span className="badge bg-slate-100">{roleVi[currentUser.role] || currentUser.role}</span>
              <span className={`badge ${verified ? 'bg-emerald-100 text-emerald-700' : pending ? 'bg-blue-100 text-blue-700' : 'bg-amber-100 text-amber-700'}`}>
                {kycVi[currentUser.kyc_status]}
              </span>
              <span className={`badge ${currentUser.email_verified ? 'bg-emerald-100 text-emerald-700' : 'bg-amber-100 text-amber-700'}`}>
                {currentUser.email_verified ? 'Email đã xác thực' : 'Email chưa xác thực'}
              </span>
              <span className="badge bg-slate-100">{Math.round(Number(currentUser.trust_score))} điểm tín nhiệm</span>
            </div>

            {trust && (
              <div className="mt-3 rounded-xl border border-slate-200 bg-slate-50 p-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="text-xs font-semibold">Chi tiết điểm tín nhiệm</div>
                  <span
                    className={`badge ${
                      trust.level?.tone === 'emerald'
                        ? 'bg-emerald-100 text-emerald-700'
                        : trust.level?.tone === 'blue'
                          ? 'bg-blue-100 text-blue-700'
                          : trust.level?.tone === 'amber'
                            ? 'bg-amber-100 text-amber-700'
                            : 'bg-red-100 text-red-700'
                    }`}
                  >
                    {trust.level?.label}
                  </span>
                </div>
                <div className="mt-2 h-2 overflow-hidden rounded-full bg-slate-200">
                  <div
                    className="h-full rounded-full bg-emerald-500"
                    style={{ width: `${Math.max(0, Math.min(100, Number(trust.score) || 0))}%` }}
                  />
                </div>
                <p className="mt-1 text-[11px] text-slate-500">{trust.level?.description}</p>
                <div className="mt-3 space-y-1">
                  {trust.breakdown
                    ?.filter((item) => item.cap !== null || item.count > 0)
                    .map((item) => (
                      <div key={item.key} className="flex items-center justify-between gap-2 text-xs">
                        <span className="text-slate-600">
                          {item.label}
                          {item.cap !== null && <span className="text-slate-400"> ({item.applied}/{item.cap})</span>}
                        </span>
                        <span className={`font-semibold ${item.applied >= 0 ? 'text-emerald-700' : 'text-red-600'}`}>
                          {item.applied > 0 ? '+' : ''}
                          {item.applied}
                        </span>
                      </div>
                    ))}
                </div>
                {trust.actions?.some((action) => action.available && !action.automatic) && (
                  <div className="mt-3 border-t border-slate-200 pt-2">
                    <div className="text-xs font-semibold">Cách tăng điểm</div>
                    <ul className="mt-1 space-y-1">
                      {trust.actions
                        .filter((action) => action.available && !action.automatic)
                        .slice(0, 5)
                        .map((action) => (
                          <li key={action.key} className="text-xs text-slate-600">
                            <span className="font-semibold text-emerald-700">+{action.points}</span> {action.label}
                            {action.cap ? <span className="text-slate-400"> · {action.current}/{action.cap} điểm</span> : null}
                          </li>
                        ))}
                    </ul>
                  </div>
                )}
                {trust.events?.length > 0 && (
                  <details className="mt-2 border-t border-slate-200 pt-2 text-xs">
                    <summary className="cursor-pointer font-semibold text-slate-600">
                      Lịch sử gần đây ({trust.totals?.events || trust.events.length})
                    </summary>
                    <ul className="mt-1 space-y-1.5">
                      {trust.events.slice(0, 8).map((event) => (
                        <li key={event.id} className="flex items-start justify-between gap-2">
                          <span className="min-w-0 text-slate-500">
                            <span className="block truncate font-medium text-slate-600">{event.label}</span>
                            <span className="block truncate">{event.note || event.category_label}</span>
                            <span className="block text-[10px] text-slate-400">{formatDate(event.created_at)}</span>
                          </span>
                          <span className={`shrink-0 font-semibold ${event.delta >= 0 ? 'text-emerald-700' : 'text-red-600'}`}>
                            {event.delta > 0 ? '+' : ''}
                            {event.delta}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </details>
                )}
              </div>
            )}

            <div className="mt-3 text-xs text-slate-500">Thành viên từ {formatDate(currentUser.created_at)}</div>

            <div className="mt-4 border-t pt-3">
              <div className="text-sm font-semibold">Xác thực danh tính</div>
              <p className="mt-1 text-xs text-slate-500">
                {verified
                  ? 'Tài khoản đã xác thực danh tính (+25 điểm tín nhiệm).'
                  : pending
                    ? 'Hồ sơ CCCD/hộ chiếu đã được tiếp nhận và đang chờ bạn xác thực email để hoàn tất.'
                    : 'Xác thực bằng CCCD hoặc hộ chiếu để cộng +25 điểm tín nhiệm. Nhà tài trợ không bắt buộc KYC.'}
              </p>
              {verified && kycSummary?.verified_at && (
                <p className="mt-1 text-xs text-emerald-700">Đã xác thực ngày {formatDate(kycSummary.verified_at)}.</p>
              )}
              {pending && kycSummary?.submitted_at && (
                <p className="mt-1 text-xs text-blue-700">Gửi hồ sơ ngày {formatDate(kycSummary.submitted_at)}.</p>
              )}
              {!verified && (
                <button className="btn-primary mt-2 w-full text-sm" onClick={openKyc}>
                  {pending ? 'Cập nhật hồ sơ KYC' : 'Xác thực danh tính'}
                </button>
              )}
              {pending && (
                <button
                  className="btn-ghost mt-2 w-full text-xs disabled:opacity-60"
                  onClick={resendKycEmail}
                  disabled={kycResendBusy}
                >
                  {kycResendBusy ? <><Spinner className="mr-1 h-3 w-3" /> Đang gửi…</> : 'Gửi lại email xác thực KYC'}
                </button>
              )}
              {kycMsg && <p className="mt-2 rounded-lg bg-slate-50 p-2 text-xs text-slate-600">{kycMsg}</p>}
              {kycDevUrl && (
                <a href={kycDevUrl} className="link mt-1 inline-block text-xs">Mở liên kết xác thực KYC →</a>
              )}
              {verified && currentUser.role !== 'admin' && (
                <Link to="/tao-du-an" className="btn-ghost mt-2 block w-full text-center text-sm">Tạo dự án</Link>
              )}
            </div>

            <div className="mt-4 border-t pt-3">
              <div className="text-sm font-semibold">Email</div>
              <p className="mt-1 break-all text-xs text-slate-500">{currentUser.email}</p>
              {currentUser.email_verified ? (
                <p className="mt-1 text-xs text-emerald-700">Đã xác thực email.</p>
              ) : (
                <>
                  <p className="mt-1 text-xs text-amber-700">Chưa xác thực — hãy xác thực để bảo vệ tài khoản.</p>
                  <button
                    className="btn-ghost mt-2 w-full text-xs disabled:opacity-60"
                    onClick={resendEmailVerification}
                    disabled={emailBusy}
                  >
                    {emailBusy ? <><Spinner className="mr-1 h-3 w-3" /> Đang gửi…</> : 'Gửi lại email xác thực'}
                  </button>
                  {emailMsg && <p className="mt-2 text-xs text-slate-600">{emailMsg}</p>}
                  {emailDevUrl && (
                    <a href={emailDevUrl} className="link mt-1 inline-block text-xs">Mở liên kết xác thực →</a>
                  )}
                </>
              )}
              <Link to="/quen-mat-khau" className="link mt-2 inline-block text-xs">Đổi mật khẩu bằng email →</Link>
            </div>

            <div className="mt-4 border-t pt-3">
              <div className="text-sm font-semibold">Chủ đề quan tâm</div>
              <div className="mt-1 flex flex-wrap gap-1.5">
                {interests.map((i) => (
                  <span key={i.category_id} className="badge bg-emerald-50 text-emerald-700">{i.name}</span>
                ))}
                {interests.length === 0 && <span className="text-xs text-slate-500">Chưa chọn chủ đề.</span>}
              </div>
              <Link to="/chon-so-thich" className="link mt-2 inline-block text-xs">Cập nhật chủ đề →</Link>
            </div>

            <button className="link mt-4 text-sm" onClick={() => setLogoutOpen(true)}>
              Đăng xuất
            </button>
          </div>

          <form className="card space-y-3 p-5" onSubmit={saveProfile} noValidate>
            <h2 className="font-bold">Chỉnh sửa hồ sơ</h2>
            <div>
              <label className="text-xs font-semibold">Họ và tên</label>
              <input className="input mt-1" value={form.full_name} onChange={(e) => setForm({ ...form, full_name: e.target.value })} />
            </div>
            <div>
              <label className="text-xs font-semibold">Số điện thoại</label>
              <input
                className={`input mt-1 ${profilePhoneError ? 'input-error' : ''}`}
                value={form.phone}
                onChange={(e) => setForm({ ...form, phone: e.target.value })}
                placeholder="09xx…"
                inputMode="tel"
                aria-invalid={!!profilePhoneError}
              />
              {profilePhoneError && <p className="mt-1 text-xs text-red-600">{profilePhoneError}</p>}
              {profilePhoneValid && <p className="mt-1 text-xs text-emerald-700">✓ Số điện thoại hợp lệ.</p>}
            </div>
            <div>
              <label className="text-xs font-semibold">Ảnh đại diện (URL)</label>
              <input className="input mt-1" value={form.avatar_url} onChange={(e) => setForm({ ...form, avatar_url: e.target.value })} placeholder="https://…" />
            </div>
            {profileError && <div className="rounded-lg border border-red-200 bg-red-50 p-2 text-xs text-red-700">{profileError}</div>}
            <button
              className="btn-primary w-full text-sm disabled:opacity-60"
              type="submit"
              disabled={profileBusy || !!profilePhoneError}
            >
              {profileBusy ? <><Spinner className="mr-1 h-3 w-3" /> Đang lưu…</> : 'Lưu hồ sơ'}
            </button>
          </form>
        </div>

        <div className="space-y-3 md:col-span-2">
          <div className="flex flex-wrap gap-2">
            {[
              ['contributions', `Lịch sử đóng góp (${pledges.length})`],
              ['transactions', `Giao dịch (${transactions.length})`],
            ].map(([key, label]) => (
              <button
                key={key}
                className={`rounded-xl px-3 py-1.5 text-sm font-medium ${tab === key ? 'bg-slate-800 text-white' : 'bg-white text-slate-600 hover:bg-slate-100'}`}
                onClick={() => setTab(key)}
              >
                {label}
              </button>
            ))}
          </div>

          {loading && <Loading text="Đang tải lịch sử…" />}
          {!loading && loadError && <ErrorState message={loadError} onRetry={loadHistory} />}

          {!loading && !loadError && tab === 'contributions' && (
            <div className="card p-5">
              <h2 className="font-bold">Lịch sử đóng góp</h2>
              {pledges.length === 0 && (
                <EmptyState
                  icon="💝"
                  title="Chưa có đóng góp nào"
                  action={<Link to="/kham-pha" className="btn-primary text-sm">Khám phá dự án</Link>}
                >
                  Hãy ủng hộ một dự án bạn yêu thích.
                </EmptyState>
              )}
              <div className="mt-2 divide-y">
                {pledges.map((p) => (
                  <div key={p.id} className="space-y-2 py-3 text-sm">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0">
                        <Link to={`/du-an/${p.project_id}`} className="font-semibold link">
                          {p.cover_emoji} {p.project_title}
                        </Link>
                        <div className="mt-1 flex flex-wrap items-center gap-1.5">
                          {p.project_code && <span className="badge bg-slate-100 text-slate-600">{p.project_code}</span>}
                          {p.project_status && <StatusBadge status={p.project_status} />}
                        </div>
                        <div className="mt-1 text-xs text-slate-500">
                          {formatDate(p.created_at)} · {p.reward_title || 'Tài trợ tự do'} · {p.method || '—'}
                        </div>
                        {p.transaction_status && (
                          <div className="text-[11px] text-slate-400">
                            Giao dịch: {transactionStatusText({ status: p.transaction_status })}
                          </div>
                        )}
                      </div>
                      <div className="text-right">
                        <b>{vnd(p.amount)}</b>
                        <div>
                          <span className={`badge ${pledgeStatusColor(p.status)}`}>
                            {pledgeStatusVi[p.status] || p.status}
                          </span>
                        </div>
                      </div>
                    </div>

                    {p.status === 'payment_due' && (
                      <div className="rounded-xl border border-amber-200 bg-amber-50 p-3">
                        <div className="flex flex-wrap items-center gap-3">
                          {p.qr_url && (
                            <img
                              src={p.qr_url}
                              alt="Mã QR thanh toán cam kết"
                              className="h-24 w-24 rounded-lg border border-amber-200 bg-white p-1"
                              loading="lazy"
                            />
                          )}
                          <div className="min-w-0 flex-1 text-xs text-amber-800">
                            <b>Dự án đã thành công — cam kết của bạn đến hạn thanh toán.</b>
                            <div className="mt-1">
                              Hạn thanh toán <b>{formatDate(p.payment_due_at || p.payment_deadline)}</b>. Hệ thống nhắc
                              sau 2 ngày; quá hạn bạn bị trừ 10 điểm tín nhiệm.
                            </div>
                            {p.reminded_at && <div className="mt-0.5">Đã nhắc thanh toán {formatDate(p.reminded_at)}.</div>}
                            {p.payment_url && (
                              <a href={p.payment_url} className="btn-primary mt-2 inline-block text-xs">
                                Thanh toán qua VNPay
                              </a>
                            )}
                          </div>
                        </div>
                      </div>
                    )}

                    {p.status === 'committed' && (
                      <div className="text-[11px] text-slate-500">
                        Bạn chưa cần thanh toán. Cam kết chỉ được thu khi dự án đạt ngưỡng 150% mục tiêu.
                      </div>
                    )}
                    {p.status === 'paid' && (
                      <div className="text-[11px] text-emerald-700">
                        ✓ Đã thanh toán{p.paid_at ? ` ngày ${formatDate(p.paid_at)}` : ''}. Cảm ơn bạn đã đồng hành!
                      </div>
                    )}
                    {p.status === 'defaulted' && (
                      <div className="text-[11px] text-red-600">
                        Cam kết quá hạn thanh toán. Bạn đã bị trừ 10 điểm tín nhiệm; nếu điểm dưới 50, tài khoản sẽ bị
                        khóa.
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {!loading && !loadError && tab === 'transactions' && (
            <div className="card p-5">
              <h2 className="font-bold">Giao dịch chi tiết</h2>
              {transactions.length === 0 && <p className="mt-2 text-sm text-slate-500">Chưa có giao dịch nào.</p>}
              <div className="mt-2 divide-y">
                {transactions.map((t) => (
                  <div key={t.id} className="flex flex-wrap items-start justify-between gap-2 py-3 text-sm">
                    <div className="min-w-0">
                      <b>{transactionTypeVi[t.type] || t.type}</b>
                      <span className="text-slate-500"> · {t.project_title}</span>
                      <div className="text-xs text-slate-500">
                        {formatDate(t.created_at)} · {t.method || '—'} · {t.gateway_ref || '—'}
                      </div>
                    </div>
                    <div className="text-right">
                      <b>{vnd(t.amount)}</b>
                      <div>
                        <span
                          className={`badge ${
                            t.status === 'success'
                              ? 'bg-emerald-100 text-emerald-700'
                              : t.status === 'pending'
                                ? 'bg-amber-100 text-amber-700'
                                : 'bg-red-100 text-red-700'
                          }`}
                        >
                          {transactionStatusText(t)}
                        </span>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      <Modal
        open={kycOpen}
        title="Xác thực danh tính (KYC)"
        onClose={() => !kycBusy && setKycOpen(false)}
        wide
        footer={
          <>
            <button className="btn-ghost text-sm" onClick={() => setKycOpen(false)} disabled={kycBusy}>
              Hủy
            </button>
            <button
              className="btn-primary text-sm disabled:opacity-60"
              type="submit"
              form="kyc-form"
              disabled={kycBusy || !!kycImageBusy}
            >
              {kycBusy ? (
                <><Spinner className="mr-1 h-3 w-3" /> Đang gửi hồ sơ…</>
              ) : (
                'Gửi hồ sơ xác thực'
              )}
            </button>
          </>
        }
      >
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-800">
          Vui lòng tự nhập thông tin trên giấy tờ và tải lên ảnh mặt trước, mặt sau. Hệ thống kiểm tra số giấy tờ trùng lặp,
          sau đó gửi liên kết xác thực tới email liên hệ để hoàn tất KYC.
        </div>

        {kycError && <div className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">{kycError}</div>}

        <form id="kyc-form" className="space-y-3" onSubmit={submitKyc} noValidate>
          <div>
            <label className="text-xs font-semibold">Loại giấy tờ</label>
            <div className="mt-1 grid gap-2 sm:grid-cols-2">
              {Object.entries(KYC_DOCUMENT_TYPES).map(([key, meta]) => (
                <button
                  key={key}
                  type="button"
                  className={`rounded-xl border px-3 py-2 text-left text-sm font-semibold transition ${
                    kycForm.document_type === key
                      ? 'border-emerald-500 bg-emerald-50 text-emerald-800'
                      : 'border-slate-300 bg-white hover:border-emerald-300'
                  }`}
                  onClick={() => {
                    setKycForm((value) => ({ ...value, document_type: key }));
                    setKycFieldErrors((errors) => ({ ...errors, document_number: '', back_image: '' }));
                  }}
                >
                  {meta.label}
                  <span className="mt-0.5 block text-xs font-normal text-slate-500">
                    {meta.backRequired ? 'Cần ảnh mặt trước và mặt sau' : 'Chỉ cần ảnh trang thông tin'}
                  </span>
                </button>
              ))}
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="text-xs font-semibold">Họ và tên trên giấy tờ</label>
              <input
                className={`input mt-1 ${kycFieldErrors.full_name ? 'input-error' : ''}`}
                value={kycForm.full_name}
                onChange={(e) => setKycForm({ ...kycForm, full_name: e.target.value })}
                placeholder="Nguyễn Văn A"
                autoComplete="name"
              />
              {kycFieldErrors.full_name && <p className="mt-1 text-xs text-red-600">{kycFieldErrors.full_name}</p>}
            </div>
            <div>
              <label className="text-xs font-semibold">Ngày sinh</label>
              <input
                type="date"
                className={`input mt-1 ${kycFieldErrors.dob ? 'input-error' : ''}`}
                value={kycForm.dob}
                min={minDob}
                max={maxDob}
                onChange={(e) => setKycForm({ ...kycForm, dob: e.target.value })}
              />
              {kycFieldErrors.dob && <p className="mt-1 text-xs text-red-600">{kycFieldErrors.dob}</p>}
            </div>
            <div>
              <label className="text-xs font-semibold">Số điện thoại</label>
              <input
                className={`input mt-1 ${kycFieldErrors.phone || (kycForm.phone && !kycPhoneValid) ? 'input-error' : ''}`}
                value={kycForm.phone}
                onChange={(e) => {
                  setKycForm({ ...kycForm, phone: e.target.value });
                  setKycFieldErrors((errors) => ({ ...errors, phone: '' }));
                }}
                placeholder="09xx…"
                inputMode="tel"
              />
              {kycForm.phone && !kycPhoneValid ? (
                <p className="mt-1 text-xs text-red-600">Số điện thoại chưa hợp lệ. {PHONE_HINT}</p>
              ) : kycFieldErrors.phone ? (
                <p className="mt-1 text-xs text-red-600">{kycFieldErrors.phone}</p>
              ) : kycPhoneValid ? (
                <p className="mt-1 text-xs text-emerald-700">✓ Số điện thoại hợp lệ.</p>
              ) : null}
            </div>
            <div>
              <label className="text-xs font-semibold">Email liên hệ</label>
              <input
                type="email"
                className={`input mt-1 ${kycFieldErrors.email ? 'input-error' : ''}`}
                value={kycForm.email}
                onChange={(e) => setKycForm({ ...kycForm, email: e.target.value })}
                placeholder="email@example.com"
                autoComplete="email"
              />
              {kycFieldErrors.email && <p className="mt-1 text-xs text-red-600">{kycFieldErrors.email}</p>}
              <p className="mt-1 text-[11px] text-slate-500">Liên kết xác thực hồ sơ sẽ được gửi tới email này.</p>
            </div>
          </div>

          <div>
            <label className="text-xs font-semibold">Địa chỉ thường trú</label>
            <textarea
              className={`input mt-1 ${kycFieldErrors.address ? 'input-error' : ''}`}
              rows="2"
              value={kycForm.address}
              onChange={(e) => setKycForm({ ...kycForm, address: e.target.value })}
              placeholder="Số nhà, đường, phường/xã, quận/huyện, tỉnh/thành phố"
            />
            {kycFieldErrors.address && <p className="mt-1 text-xs text-red-600">{kycFieldErrors.address}</p>}
          </div>

          <div>
            <label className="text-xs font-semibold">{documentType.numberLabel}</label>
            <input
              className={`input mt-1 ${kycFieldErrors.document_number ? 'input-error' : ''}`}
              value={kycForm.document_number}
              onChange={(e) => setKycForm({ ...kycForm, document_number: e.target.value })}
              placeholder={documentType.numberPlaceholder}
              autoComplete="off"
            />
            <p className="mt-1 text-[11px] text-slate-500">{documentType.numberHint} Số này được dùng để kiểm tra trùng lặp.</p>
            {kycFieldErrors.document_number && <p className="mt-1 text-xs text-red-600">{kycFieldErrors.document_number}</p>}
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <DocumentUpload
                label={`Ảnh mặt trước ${documentType.short}`}
                hint="Ảnh dọc hoặc ngang, đủ sáng, không bị che khuất"
                value={kycForm.front_image}
                busy={kycImageBusy === 'front'}
                onChange={pickKycImage('front')}
                onClear={() => clearKycImage('front')}
              />
              {kycFieldErrors.front_image && <p className="mt-1 text-xs text-red-600">{kycFieldErrors.front_image}</p>}
            </div>
            <div>
              <DocumentUpload
                label={documentType.backRequired ? `Ảnh mặt sau ${documentType.short}` : 'Ảnh mặt sau (không bắt buộc)'}
                hint={documentType.backRequired ? 'Ảnh mặt sau rõ nét, không bị che khuất' : 'Có thể bổ sung nếu giấy tờ có mặt sau'}
                value={kycForm.back_image}
                busy={kycImageBusy === 'back'}
                onChange={pickKycImage('back')}
                onClear={() => clearKycImage('back')}
              />
              {kycFieldErrors.back_image && <p className="mt-1 text-xs text-red-600">{kycFieldErrors.back_image}</p>}
            </div>
          </div>
        </form>
      </Modal>

      <Modal
        open={logoutOpen}
        title="Xác nhận đăng xuất"
        onClose={() => setLogoutOpen(false)}
        footer={
          <>
            <button className="btn-ghost text-sm" onClick={() => setLogoutOpen(false)}>Hủy</button>
            <button
              className="btn-primary text-sm disabled:opacity-60"
              disabled={logoutBusy}
              onClick={async () => {
                setLogoutBusy(true);
                try {
                  await logout();
                  setLogoutOpen(false);
                  nav('/');
                } finally {
                  setLogoutBusy(false);
                }
              }}
            >
              {logoutBusy ? <><Spinner className="mr-1 h-3 w-3" /> Đang đăng xuất…</> : 'Xác nhận'}
            </button>
          </>
        }
      >
        <p className="text-sm text-slate-600">Bạn có chắc chắn muốn đăng xuất?</p>
      </Modal>
    </div>
  );
}
