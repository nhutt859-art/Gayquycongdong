import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { api } from '../lib/api';
import { useApp } from '../context/AppContext';
import {
  EmptyState,
  ErrorState,
  FraudEvidenceCard,
  Loading,
  Modal,
  PageHeader,
  PredictionExplain,
  Progress,
  ProjectCover,
  Spinner,
  StatusBadge,
} from '../components/ui';
import {
  daysLeft,
  disbursementStatusVi,
  formatDate,
  formatDateTime,
  percent,
  pledgeStatusColor,
  pledgeStatusVi,
  todayISO,
  transactionStatusVi,
  vnd,
} from '../lib/format';
import { parseImageList, readImageFile } from '../lib/images';
import { RichText, RichTextEditor, richTextToPlain } from '../components/RichText';
import MoneyInput from '../components/MoneyInput';
import PaymentMethodsModal from '../components/PaymentMethodsModal';

// UC06 mời collaborator + UC07 chấp nhận + UC08 sửa/cập nhật + UC12 đóng chiến dịch
// UC17 payout request + UC20 đăng bản tin
const OWNER_TABS = [
  ['in_progress', 'Đang thực hiện'],
  ['failed', 'Thất bại'],
  ['success', 'Thành công'],
];

function ownerTabOf(project) {
  if (project?.tab) return project.tab;
  if (['disbursed', 'in_progress'].includes(project?.status)) return 'success';
  if (['failed', 'canceled'].includes(project?.status)) return 'failed';
  return 'in_progress';
}

export function MyProjects() {
  const { currentUser, refreshSession, toast } = useApp();
  const [searchParams, setSearchParams] = useSearchParams();
  const [data, setData] = useState({ owned: [], collaborating: [], invitations: [] });
  const [pledges, setPledges] = useState([]);
  const [paymentPledge, setPaymentPledge] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  const [tab, setTab] = useState('in_progress');
  const [reloadTick, setReloadTick] = useState(0);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [res, pledgeRes] = await Promise.all([
        api.get('/me/projects'),
        api.get('/me/pledges').catch(() => ({ items: [] })),
      ]);
      setData({
        owned: res?.owned || [],
        collaborating: res?.collaborating || [],
        invitations: res?.invitations || [],
      });
      setPledges(pledgeRes?.items || []);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load, reloadTick]);

  const paymentPledges = useMemo(
    () =>
      pledges
        .filter((pledge) => pledge.status === 'payment_due' && pledge.project_status === 'payment_collection')
        .sort((a, b) => new Date(a.payment_due_at || 0) - new Date(b.payment_due_at || 0)),
    [pledges],
  );

  const paymentParam = searchParams.get('payment');
  useEffect(() => {
    if (!paymentParam || !paymentPledges.length) return;
    const found = paymentPledges.find((pledge) => pledge.id === paymentParam);
    if (found) setPaymentPledge(found);
  }, [paymentParam, paymentPledges]);

  const clearPaymentParam = () => {
    if (!searchParams.has('payment')) return;
    const next = new URLSearchParams(searchParams);
    next.delete('payment');
    setSearchParams(next, { replace: true });
  };

  const openPayment = (pledge) => {
    setPaymentPledge(pledge);
    clearPaymentParam();
  };

  const closePayment = () => {
    setPaymentPledge(null);
    clearPaymentParam();
  };

  const handlePaymentPaid = useCallback(() => {
    setReloadTick((tick) => tick + 1);
    refreshSession?.();
  }, [refreshSession]);

  const handleInvitation = async (projectId, action) => {
    setBusy(projectId);
    try {
      await api.post(`/me/invitations/${projectId}/${action}`);
      toast(action === 'accept' ? 'Đã chấp nhận lời mời cộng tác.' : 'Đã từ chối lời mời.', 'success');
      await Promise.all([load(), refreshSession()]);
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setBusy('');
    }
  };

  const totalProjects = data.owned.length + data.collaborating.length;
  const trustScore = Number(currentUser?.trust_score || 0);
  const needsTrust = !!currentUser && currentUser.role !== 'admin' && trustScore < 90;
  const needsProjectTrust = !!currentUser && currentUser.role !== 'admin' && trustScore < 100;
  const tabCounts = OWNER_TABS.reduce((acc, [key]) => {
    acc[key] =
      data.owned.filter((p) => ownerTabOf(p) === key).length +
      data.collaborating.filter((p) => ownerTabOf(p) === key).length;
    return acc;
  }, {});
  const ownedInTab = data.owned.filter((p) => ownerTabOf(p) === tab);
  const collaboratingInTab = data.collaborating.filter((p) => ownerTabOf(p) === tab);

  return (
    <div className="space-y-4">
      <PageHeader
        title="Dự án của tôi"
        subtitle={
          currentUser
            ? `${currentUser.full_name} · ${totalProjects} dự án đang quản lý${
                paymentPledges.length ? ` · ${paymentPledges.length} cam kết cần thanh toán` : ''
              }`
            : ''
        }
        action={
          currentUser?.role !== 'admin' ? (
            <Link to="/tao-du-an" className="btn-primary text-sm">+ Tạo dự án</Link>
          ) : null
        }
      />

      {loading && <Loading text="Đang tải dự án…" />}
      {!loading && error && <ErrorState message={error} onRetry={() => setReloadTick((t) => t + 1)} />}

      {!loading && !error && paymentPledges.length > 0 && (
        <section className="space-y-2">
          <div className="flex flex-wrap items-end justify-between gap-2">
            <h2 className="font-bold text-amber-900">Dự án đang được yêu cầu thanh toán ({paymentPledges.length})</h2>
            <p className="text-xs text-slate-500">Chọn “Thanh toán” để thanh toán qua VNPay. MoMo sẽ được hỗ trợ sau.</p>
          </div>
          {paymentPledges.map((pledge) => (
            <div
              key={pledge.id}
              className="card flex flex-wrap items-center gap-4 border-amber-200 bg-amber-50/50 p-4"
            >
              <ProjectCover
                project={{
                  title: pledge.project_title,
                  cover_emoji: pledge.cover_emoji,
                  cover_image_url: pledge.cover_image_url,
                }}
                className="h-16 w-24 shrink-0"
                emojiClass="text-2xl"
              />
              <div className="min-w-52 flex-1">
                <Link to={`/du-an/${pledge.project_id}`} className="font-bold link">
                  {pledge.project_title}
                </Link>
                <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-500">
                  {pledge.project_code && <span className="badge bg-white text-slate-600">{pledge.project_code}</span>}
                  <StatusBadge status={pledge.project_status} />
                  <span>
                    Hạn thanh toán:{' '}
                    <b className="text-amber-800">{formatDate(pledge.payment_due_at || pledge.payment_deadline)}</b>
                  </span>
                </div>
                <div className="mt-1 text-xs text-amber-800">
                  Cam kết đã đến hạn thanh toán.
                  {pledge.reminded_at ? ` Đã nhắc thanh toán ${formatDate(pledge.reminded_at)}.` : ''}
                </div>
              </div>
              <div className="text-right">
                <div className="text-lg font-bold text-amber-900">{vnd(pledge.amount)}</div>
                <button className="btn-primary mt-1 text-sm" onClick={() => openPayment(pledge)}>
                  Thanh toán
                </button>
              </div>
            </div>
          ))}
        </section>
      )}

      {!loading && !error && needsProjectTrust && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
          ⛔ Bạn cần đủ <b>100 điểm tín nhiệm</b> để tạo dự án (hiện tại: {trustScore} điểm). Xác thực email (+60),
          hoàn thiện hồ sơ (+15) và KYC (+25) để tăng điểm.
        </div>
      )}

      {!loading && !error && data.invitations.length > 0 && (
        <section className="space-y-2">
          <h2 className="font-bold">Lời mời cộng tác ({data.invitations.length})</h2>
          {needsTrust && (
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
              ⛔ Bạn cần tối thiểu <b>90 điểm tín nhiệm</b> để chấp nhận lời mời cộng tác (hiện tại: {trustScore} điểm).
              Xác thực email/hồ sơ/KYC để tăng điểm. Bạn vẫn có thể từ chối lời mời.
            </div>
          )}
          {data.invitations.map((inv) => (
            <div key={inv.id} className="card flex flex-wrap items-center gap-3 border-amber-200 bg-amber-50/50 p-4">
              <span className="text-3xl">{inv.cover_emoji || '📁'}</span>
              <div className="min-w-0 flex-1">
                <b>{inv.title}</b>
                <div className="text-xs text-slate-500">
                  {inv.owner_name} mời bạn làm <b>{inv.collab_role === 'moderator' ? 'quản trị nội dung' : 'biên tập viên'}</b> · {formatDate(inv.invited_at)}
                </div>
              </div>
              <div className="flex gap-2">
                <button
                  className="btn-primary text-sm disabled:opacity-60"
                  disabled={busy === inv.id || needsTrust}
                  title={needsTrust ? 'Cần tối thiểu 90 điểm tín nhiệm để chấp nhận lời mời.' : undefined}
                  onClick={() => handleInvitation(inv.id, 'accept')}
                >
                  {busy === inv.id ? <Spinner className="h-3 w-3" /> : 'Chấp nhận'}
                </button>
                <button className="btn-ghost text-sm disabled:opacity-60" disabled={busy === inv.id} onClick={() => handleInvitation(inv.id, 'decline')}>
                  Từ chối
                </button>
              </div>
            </div>
          ))}
        </section>
      )}

      {!loading && !error && totalProjects === 0 && paymentPledges.length === 0 && (
        <EmptyState
          icon="📁"
          title="Chưa có dự án nào"
          action={<Link to="/tao-du-an" className="btn-primary text-sm">Tạo chiến dịch đầu tiên</Link>}
        >
          Tạo dự án để bắt đầu gây quỹ. Bạn cần đủ 100 điểm tín nhiệm trước khi tạo.
        </EmptyState>
      )}

      {!loading && !error && totalProjects > 0 && (
        <div className="flex flex-wrap gap-2">
          {OWNER_TABS.map(([key, label]) => (
            <button
              key={key}
              className={`rounded-xl px-3 py-1.5 text-sm font-medium ${tab === key ? 'bg-slate-800 text-white' : 'bg-white text-slate-600 hover:bg-slate-100'}`}
              onClick={() => setTab(key)}
            >
              {label}
              <span className={`ml-1.5 rounded-full px-1.5 text-xs ${tab === key ? 'bg-white/20' : 'bg-slate-100'}`}>
                {tabCounts[key] || 0}
              </span>
            </button>
          ))}
        </div>
      )}

      {!loading && !error && totalProjects > 0 && ownedInTab.length === 0 && collaboratingInTab.length === 0 && (
        <EmptyState icon="🗂️" title={`Không có dự án ở mục “${OWNER_TABS.find(([key]) => key === tab)?.[1] || ''}”`}>
          Các dự án sẽ tự chuyển mục khi trạng thái thay đổi.
        </EmptyState>
      )}

      {!loading && !error && ownedInTab.length > 0 && (
        <section className="space-y-2">
          <h2 className="font-bold">Dự án tôi sở hữu ({ownedInTab.length})</h2>
          {ownedInTab.map((p) => (
            <div key={p.id} className="card flex flex-wrap items-center gap-4 p-4">
              <ProjectCover project={p} className="h-16 w-24 shrink-0" emojiClass="text-2xl" />
              <div className="min-w-52 flex-1">
                <Link to={`/quan-ly/${p.id}`} className="font-bold link">{p.title}</Link>
                <div className="mt-1 flex flex-wrap items-center gap-2">
                  <StatusBadge status={p.status} />
                  <span className="text-xs text-slate-500">{daysLeft(p.end_date)}</span>
                  <span className="text-xs text-slate-500">{p.backer_count || 0} nhà tài trợ · {p.reward_count || 0} gói</span>
                </div>
                {p.status === 'suspended' && (
                  <p className="mt-1 text-xs text-orange-700">Dự án đang tạm ngưng do tài khoản chủ dự án bị khóa.</p>
                )}
                <div className="mt-2 max-w-md"><Progress project={p} compact /></div>
              </div>
              <div className="flex gap-2">
                <Link to={`/du-an/${p.id}`} className="btn-ghost text-sm">Xem</Link>
                <Link to={`/quan-ly/${p.id}`} className="btn-primary text-sm">Quản lý</Link>
              </div>
            </div>
          ))}
        </section>
      )}

      {!loading && !error && data.collaborating.length > 0 && (
        <section className="space-y-2">
          <h2 className="font-bold">Dự án tôi cộng tác ({data.collaborating.length})</h2>
          {data.collaborating.map((p) => (
            <div key={p.id} className="card flex flex-wrap items-center gap-4 p-4">
              <ProjectCover project={p} className="h-16 w-24 shrink-0" emojiClass="text-2xl" />
              <div className="min-w-52 flex-1">
                <Link to={`/quan-ly/${p.id}`} className="font-bold link">{p.title}</Link>
                <div className="mt-1 flex flex-wrap items-center gap-2">
                  <StatusBadge status={p.status} />
                  <span className="badge bg-indigo-100 text-indigo-700">
                    {p.collab_role === 'moderator' ? 'Quản trị nội dung' : 'Biên tập viên'}
                  </span>
                </div>
                {p.status === 'suspended' && (
                  <p className="mt-1 text-xs text-orange-700">Chủ dự án bị khóa tài khoản — mọi thao tác quản lý đang tạm dừng.</p>
                )}
                <div className="mt-2 max-w-md"><Progress project={p} compact /></div>
              </div>
              <Link to={`/quan-ly/${p.id}`} className="btn-primary text-sm">Quản lý</Link>
            </div>
          ))}
        </section>
      )}

      <PaymentMethodsModal
        open={Boolean(paymentPledge)}
        pledge={paymentPledge}
        onClose={closePayment}
        onPaid={handlePaymentPaid}
      />
    </div>
  );
}

const MANAGE_TABS = [
  ['tong-quan', 'Tổng quan'],
  ['tin-tuc', 'Bản tin'],
  ['goi', 'Gói tri ân'],
  ['cong-tac', 'Cộng tác viên'],
  ['tai-chinh', 'Tài chính & nhà tài trợ'],
];

export function ManageProject() {
  const { id } = useParams();
  const nav = useNavigate();
  const { categories, toast, refreshSession } = useApp();
  const [project, setProject] = useState(null);
  const [pledges, setPledges] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [tab, setTab] = useState('tong-quan');
  const [form, setForm] = useState(null);
  const [formBusy, setFormBusy] = useState(false);
  const [formError, setFormError] = useState('');
  const [updateForm, setUpdateForm] = useState({ title: '', content: '', images: [] });
  const [updateBusy, setUpdateBusy] = useState(false);
  const [updateImageBusy, setUpdateImageBusy] = useState(false);
  const [rewardForm, setRewardForm] = useState({ title: '', description: '', min_amount: '100000', quantity_available: '100' });
  const [rewardBusy, setRewardBusy] = useState(false);
  const [inviteForm, setInviteForm] = useState({ email: '', role: 'editor' });
  const [inviteBusy, setInviteBusy] = useState(false);
  const [payoutAmount, setPayoutAmount] = useState('1000000');
  const [payoutBusy, setPayoutBusy] = useState(false);
  const [startBusy, setStartBusy] = useState(false);
  const [closeOutcome, setCloseOutcome] = useState('successful');
  const [closeOpen, setCloseOpen] = useState(false);
  const [closeBusy, setCloseBusy] = useState(false);
  const [leaveBusy, setLeaveBusy] = useState(false);
  const [reloadTick, setReloadTick] = useState(0);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const data = await api.get(`/projects/${id}`);
      setProject(data);
      setForm({
        title: data.title,
        description: data.description,
        category_id: data.category_id,
        goal_amount: String(data.goal_amount),
        start_date: String(data.start_date).slice(0, 10),
        end_date: String(data.end_date).slice(0, 10),
        cover_emoji: data.cover_emoji || '🌱',
        cover_image_url: data.cover_image_url || '',
      });
      if (data.can_manage) {
        const pl = await api.get(`/projects/${id}/pledges`);
        setPledges(pl?.items || []);
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    load();
  }, [load, reloadTick]);

  if (loading) return <Loading text="Đang tải dự án…" />;
  if (error) return <ErrorState message={error} onRetry={() => setReloadTick((t) => t + 1)} />;
  if (!project) return null;

  if (!project.can_manage) {
    return (
      <div className="card p-8 text-center">
        <div className="text-4xl">⛔</div>
        <b className="mt-2 block">Bạn không có quyền quản lý dự án này</b>
        <p className="mt-1 text-sm text-slate-600">Chỉ chủ dự án hoặc cộng tác viên đã chấp nhận lời mời mới được quản lý.</p>
        <Link to="/du-an-cua-toi" className="link mt-3 inline-block text-sm">← Về danh sách của tôi</Link>
      </div>
    );
  }

  if (project.status === 'suspended') {
    return (
      <div className="space-y-4">
        <PageHeader
          title={project.title}
          subtitle="Dự án đang tạm ngưng"
          action={
            <div className="flex flex-wrap items-center gap-2">
              <Link to={`/du-an/${project.id}`} className="btn-ghost text-sm">Xem công khai</Link>
              <StatusBadge status={project.status} />
            </div>
          }
        />
        <div className="card border-orange-300 bg-orange-50 p-5">
          <h2 className="font-bold text-orange-800">Tạm ngưng do chủ dự án bị khóa tài khoản</h2>
          <p className="mt-1 text-sm text-orange-800">
            Toàn bộ thao tác quản lý dự án đang tạm khóa, bao gồm chỉnh sửa thông tin, đăng bản tin, thay đổi gói tri ân,
            mời hoặc mời ra cộng tác viên, giải ngân và đóng chiến dịch. Bạn vẫn có thể xem dữ liệu và trang công khai của dự án.
          </p>
          <p className="mt-2 text-xs text-orange-700">
            Các thao tác sẽ được mở lại khi quản trị viên mở khóa tài khoản chủ dự án.
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Link to={`/du-an/${project.id}`} className="btn-primary text-sm">Xem trang dự án</Link>
            <Link to="/du-an-cua-toi" className="btn-ghost text-sm">← Về danh sách của tôi</Link>
          </div>
        </div>
        <div className="grid gap-3 sm:grid-cols-3">
          <div className="card p-4"><div className="text-xs text-slate-500">Đã huy động</div><div className="text-2xl font-bold text-emerald-700">{vnd(project.current_amount)}</div></div>
          <div className="card p-4"><div className="text-xs text-slate-500">Mục tiêu</div><div className="text-2xl font-bold">{vnd(project.goal_amount)}</div></div>
          <div className="card p-4"><div className="text-xs text-slate-500">Nhà tài trợ</div><div className="text-2xl font-bold">{project.backer_count}</div></div>
        </div>
      </div>
    );
  }

  const isOwner = project.my_role === 'owner';
  const activeCollaborators = (project.collaborators || []).filter((c) => c.accepted_at);
  const pendingInvitations = (project.collaborators || []).filter((c) => !c.accepted_at);
  const setField = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));

  const saveProject = async (e) => {
    e?.preventDefault();
    setFormError('');
    if (!form.title.trim() || form.title.trim().length < 10) {
      setFormError('Tên chiến dịch tối thiểu 10 ký tự.');
      return;
    }
    if (richTextToPlain(form.description).length < 30) {
      setFormError('Mô tả tối thiểu 30 ký tự.');
      return;
    }
    if (isOwner) {
      if (form.start_date < todayISO()) {
        setFormError('Ngày bắt đầu không được ở quá khứ.');
        return;
      }
      if (form.end_date < todayISO()) {
        setFormError('Ngày kết thúc không được ở quá khứ.');
        return;
      }
      if (form.end_date <= form.start_date) {
        setFormError('Ngày kết thúc phải sau ngày bắt đầu.');
        return;
      }
    }
    setFormBusy(true);
    const payload = {
      title: form.title.trim(),
      description: form.description,
      cover_emoji: form.cover_emoji || '🌱',
      cover_image_url: form.cover_image_url.trim() || null,
    };
    if (isOwner) {
      payload.category_id = form.category_id;
      payload.goal_amount = Number(form.goal_amount);
      payload.start_date = form.start_date;
      payload.end_date = form.end_date;
    }
    try {
      await api.patch(`/projects/${id}`, payload);
      toast('Đã cập nhật dự án.', 'success');
      await load();
    } catch (err) {
      setFormError(err.message);
    } finally {
      setFormBusy(false);
    }
  };

  const pickUpdateImages = async (event) => {
    const files = Array.from(event.target.files || []);
    event.target.value = '';
    if (!files.length) return;
    const room = 6 - updateForm.images.length;
    if (room <= 0) {
      toast('Mỗi bản tin chỉ đính kèm tối đa 6 ảnh.', 'warning');
      return;
    }
    setUpdateImageBusy(true);
    try {
      const added = [];
      for (const file of files.slice(0, room)) {
        const { dataUrl } = await readImageFile(file, { maxBytes: 2 * 1024 * 1024, maxWidth: 1600, maxHeight: 1600 });
        added.push(dataUrl);
      }
      setUpdateForm((value) => ({ ...value, images: [...value.images, ...added] }));
      if (files.length > room) toast(`Chỉ thêm được ${room} ảnh để đủ giới hạn 6 ảnh.`, 'warning');
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setUpdateImageBusy(false);
    }
  };

  const postUpdate = async (e) => {
    e?.preventDefault();
    if (updateForm.title.trim().length < 3 || richTextToPlain(updateForm.content).length < 10) {
      toast('Tiêu đề tối thiểu 3 ký tự và nội dung tối thiểu 10 ký tự.', 'warning');
      return;
    }
    setUpdateBusy(true);
    try {
      const data = await api.post(`/projects/${id}/updates`, {
        title: updateForm.title.trim(),
        content: updateForm.content,
        image_urls: updateForm.images,
      });
      setProject((p) => ({ ...p, updates: [data.update, ...p.updates] }));
      setUpdateForm({ title: '', content: '', images: [] });
      toast('Đã đăng bản tin, người theo dõi sẽ nhận thông báo.', 'success');
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setUpdateBusy(false);
    }
  };

  const addReward = async (e) => {
    e?.preventDefault();
    if (rewardForm.title.trim().length < 3) {
      toast('Tên gói tối thiểu 3 ký tự.', 'warning');
      return;
    }
    if (Number(rewardForm.min_amount) <= 0) {
      toast('Mức tối thiểu phải lớn hơn 0.', 'warning');
      return;
    }
    setRewardBusy(true);
    try {
      const data = await api.post(`/projects/${id}/rewards`, {
        title: rewardForm.title.trim(),
        description: rewardForm.description.trim() || null,
        min_amount: Number(rewardForm.min_amount),
        quantity_available: Number(rewardForm.quantity_available),
      });
      setProject((p) => ({ ...p, rewards: [...p.rewards, data.reward] }));
      setRewardForm({ title: '', description: '', min_amount: '100000', quantity_available: '100' });
      toast('Đã thêm gói tri ân.', 'success');
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setRewardBusy(false);
    }
  };

  const deleteReward = async (reward) => {
    if (!window.confirm(`Xóa gói “${reward.title}”?`)) return;
    try {
      await api.del(`/projects/${id}/rewards/${reward.id}`);
      setProject((p) => ({ ...p, rewards: p.rewards.filter((r) => r.id !== reward.id) }));
      toast('Đã xóa gói tri ân.', 'success');
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  const invite = async (e) => {
    e?.preventDefault();
    if (!inviteForm.email.trim()) return;
    setInviteBusy(true);
    try {
      const data = await api.post(`/projects/${id}/collaborators`, {
        email: inviteForm.email.trim(),
        role: inviteForm.role,
      });
      setProject((p) => ({ ...p, collaborators: [...p.collaborators, data.invitation] }));
      setInviteForm({ email: '', role: 'editor' });
      toast('Đã gửi lời mời cộng tác.', 'success');
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setInviteBusy(false);
    }
  };

  const removeCollaborator = async (userId, pending = false) => {
    const confirmed = pending
      ? window.confirm('Hủy lời mời cộng tác này? Người được mời sẽ không thể chấp nhận lời mời nữa.')
      : window.confirm('Mời cộng tác viên này ra khỏi dự án? Chủ dự án, các cộng tác viên còn lại, quản trị viên và nhà tài trợ sẽ được thông báo.');
    if (!confirmed) return;
    try {
      await api.del(`/projects/${id}/collaborators/${userId}`);
      setProject((p) => ({ ...p, collaborators: p.collaborators.filter((c) => c.user_id !== userId) }));
      toast(pending ? 'Đã hủy lời mời cộng tác.' : 'Đã mời cộng tác viên ra khỏi dự án.', 'success');
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  const leaveProject = async () => {
    if (!window.confirm('Bạn có chắc chắn muốn rời dự án này? Chủ dự án, các cộng tác viên còn lại, quản trị viên và nhà tài trợ sẽ được thông báo.')) return;
    setLeaveBusy(true);
    try {
      const data = await api.del(`/projects/${id}/collaborators/me`);
      toast(data?.message || 'Đã rời dự án.', 'success');
      await refreshSession();
      nav('/du-an-cua-toi');
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setLeaveBusy(false);
    }
  };

  const requestPayout = async (e) => {
    e?.preventDefault();
    setPayoutBusy(true);
    try {
      const data = await api.post(`/projects/${id}/payouts`, { amount: Number(payoutAmount) });
      toast(data.message || 'Đã gửi yêu cầu giải ngân.', 'success');
      await load();
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setPayoutBusy(false);
    }
  };

  const startImplementation = async () => {
    if (
      !window.confirm(
        'Bắt đầu triển khai dự án? Nhà tài trợ, người theo dõi, cộng tác viên và quản trị viên sẽ được thông báo.',
      )
    ) {
      return;
    }
    setStartBusy(true);
    try {
      const data = await api.post(`/projects/${id}/start-implementation`);
      toast(data.message || 'Dự án đã chuyển sang trạng thái “Đang triển khai”.', 'success');
      await load();
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setStartBusy(false);
    }
  };

  const closeProject = async () => {
    setCloseBusy(true);
    try {
      const data = await api.post(`/projects/${id}/close`, { outcome: closeOutcome });
      setCloseOpen(false);
      toast(data?.message || 'Đã cập nhật trạng thái chiến dịch.', 'success');
      await Promise.all([load(), refreshSession()]);
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setCloseBusy(false);
    }
  };

  const isSuccessReached = Boolean(project.is_success_reached);
  const successTarget = Number(
    project.success_target_amount || Math.round(Number(project.goal_amount) * 1.5),
  );
  const payment = project.payment || {};
  const outstanding = Number(
    payment.outstanding_amount ?? Math.max(0, Number(project.committed_amount || 0) - Number(project.paid_amount || 0)),
  );
  const preview = { ...project, ...form };

  return (
    <div className="space-y-4">
      <PageHeader
        title={project.title}
        subtitle={`${isOwner ? 'Chủ dự án' : 'Cộng tác viên'} · ${daysLeft(project.end_date)}`}
        action={
          <div className="flex flex-wrap items-center gap-2">
            <Link to={`/du-an/${project.id}`} className="btn-ghost text-sm">Xem công khai</Link>
            {!isOwner && (
              <button
                className="btn-ghost border-red-300 text-sm text-red-700 disabled:opacity-60"
                disabled={leaveBusy}
                onClick={leaveProject}
              >
                {leaveBusy ? <><Spinner className="mr-1 h-3 w-3" /> Đang rời…</> : 'Rời dự án'}
              </button>
            )}
            <StatusBadge status={project.status} />
          </div>
        }
      />

      <div className="flex flex-wrap gap-2">
        {MANAGE_TABS.map(([key, label]) => (
          <button
            key={key}
            className={`rounded-xl px-3 py-1.5 text-sm font-medium ${tab === key ? 'bg-slate-800 text-white' : 'bg-white text-slate-600 hover:bg-slate-100'}`}
            onClick={() => setTab(key)}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === 'tong-quan' && (
        <div className="grid gap-4 md:grid-cols-3">
          <div className="space-y-4 md:col-span-2">
            <form className="card space-y-3 p-5" onSubmit={saveProject}>
              <h2 className="font-bold">Chỉnh sửa thông tin</h2>
              {!isOwner && (
                <div className="rounded-xl bg-slate-50 p-2 text-xs text-slate-500">
                  Cộng tác viên chỉ được sửa tên, mô tả, ảnh và biểu tượng. Danh mục, mục tiêu, thời gian do chủ dự án quản lý.
                </div>
              )}
              <div>
                <label className="text-xs font-semibold">Tên chiến dịch</label>
                <input className="input mt-1" value={form.title} onChange={setField('title')} />
              </div>
              <div>
                <label className="text-xs font-semibold">Mô tả</label>
                <div className="mt-1">
                  <RichTextEditor
                    value={form.description}
                    onChange={(html) => setForm((f) => ({ ...f, description: html }))}
                    minHeight={220}
                  />
                </div>
                <div className="mt-1 text-[11px] text-slate-500">
                  {richTextToPlain(form.description).length}/5000 ký tự (tối thiểu 30) · chèn ảnh/video bằng URL.
                </div>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="text-xs font-semibold">Biểu tượng</label>
                  <input className="input mt-1" value={form.cover_emoji} onChange={setField('cover_emoji')} maxLength={8} />
                </div>
                <div>
                  <label className="text-xs font-semibold">Ảnh bìa (URL)</label>
                  <input className="input mt-1" value={form.cover_image_url} onChange={setField('cover_image_url')} placeholder="https://…" />
                </div>
                {isOwner && (
                  <>
                    <div>
                      <label className="text-xs font-semibold">Danh mục</label>
                      <select className="input mt-1" value={form.category_id} onChange={setField('category_id')}>
                        {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                      </select>
                    </div>
                    <div>
                      <label className="text-xs font-semibold">Mục tiêu (đ)</label>
                      <MoneyInput
                        className="input mt-1"
                        value={form.goal_amount}
                        onChange={(value) => setForm((f) => ({ ...f, goal_amount: value }))}
                        aria-label="Mục tiêu gây quỹ"
                      />
                    </div>
                    <div>
                      <label className="text-xs font-semibold">Ngày bắt đầu</label>
                      <input type="date" className="input mt-1" min={todayISO()} value={form.start_date} onChange={setField('start_date')} />
                    </div>
                    <div>
                      <label className="text-xs font-semibold">Ngày kết thúc</label>
                      <input type="date" className="input mt-1" min={form.start_date || todayISO()} value={form.end_date} onChange={setField('end_date')} />
                    </div>
                  </>
                )}
              </div>
              {isOwner && (
                <div className="rounded-xl border border-sky-200 bg-sky-50 p-3 text-xs text-sky-800">
                  Ngưỡng thành công là <b>{project.success_threshold_percent || 150}% mục tiêu</b>:{' '}
                  <b>{vnd(successTarget)}</b> tổng cam kết. Nhà tài trợ chỉ thanh toán sau khi dự án thành công và hết
                  thời gian gây quỹ.
                </div>
              )}
              {formError && <div className="rounded-xl border border-red-200 bg-red-50 p-2 text-sm text-red-700">{formError}</div>}
              <button className="btn-primary text-sm disabled:opacity-60" type="submit" disabled={formBusy}>
                {formBusy ? <><Spinner className="mr-1 h-3 w-3" /> Đang lưu…</> : 'Lưu thay đổi'}
              </button>
            </form>

            <div className="card p-5">
              <h2 className="font-bold">Xem trước</h2>
              <div className="mt-2 flex gap-3">
                <ProjectCover project={preview} className="h-20 w-28 shrink-0" emojiClass="text-3xl" />
                <div className="min-w-0">
                  <b>{preview.title}</b>
                  <div className="mt-1"><Progress project={{ ...preview, current_amount: project.current_amount }} compact /></div>
                  <div className="mt-1 text-xs text-slate-500">{formatDate(preview.start_date)} → {formatDate(preview.end_date)}</div>
                </div>
              </div>
            </div>
          </div>

          <div className="space-y-4">
            <div className="card p-5">
              <h2 className="font-bold">Tình hình chiến dịch</h2>
              <div className="mt-2 space-y-1 text-sm">
                <div className="flex justify-between"><span className="text-slate-500">Trạng thái</span><StatusBadge status={project.status} /></div>
                <div className="flex justify-between"><span className="text-slate-500">Đã cam kết</span><b>{vnd(project.committed_amount)}</b></div>
                <div className="flex justify-between"><span className="text-slate-500">Đã thanh toán</span><b className="text-emerald-700">{vnd(project.paid_amount)}</b></div>
                <div className="flex justify-between"><span className="text-slate-500">Ngưỡng thành công</span><b>{vnd(successTarget)}</b></div>
                <div className="flex justify-between"><span className="text-slate-500">Mục tiêu</span><b>{vnd(project.goal_amount)}</b></div>
                <div className="flex justify-between"><span className="text-slate-500">Nhà tài trợ</span><b>{project.backer_count}</b></div>
                <div className="flex justify-between"><span className="text-slate-500">Theo dõi</span><b>{project.follower_count}</b></div>
                <div className="flex justify-between"><span className="text-slate-500">Còn lại</span><b>{daysLeft(project.end_date)}</b></div>
              </div>
              <div className="mt-3"><Progress project={project} /></div>
              <div className={`mt-2 rounded-xl p-2 text-xs ${isSuccessReached ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-800'}`}>
                {isSuccessReached
                  ? `✓ Đã đạt ngưỡng ${project.success_threshold_percent || 150}% — có thể chốt thành công sớm.`
                  : `Còn ${vnd(Math.max(0, successTarget - Number(project.committed_amount || 0)))} cam kết để đạt ngưỡng thành công.`}
              </div>
              {project.status === 'payment_collection' && (
                <div className="mt-2 space-y-1 rounded-xl border border-sky-200 bg-sky-50 p-2 text-xs text-sky-800">
                  <div>Đang nhận tiền đến <b>{formatDate(payment.deadline)}</b>.</div>
                  <div>Đã thu <b>{vnd(payment.paid_amount)}</b> / {vnd(payment.committed_amount)} cam kết.</div>
                  <div>Còn phải thu <b>{vnd(outstanding)}</b>.</div>
                </div>
              )}
            </div>

            <PredictionExplain prediction={project.prediction} fallbackScore={project.ai_success_score} compact />

            <FraudEvidenceCard
              flags={project.fraud_flags}
              riskScore={project.fraud_risk_score}
              title="Kiểm chứng gian lận"
            />

            {isOwner && project.status === 'active' && (
              <div className="card border-amber-200 p-5">
                <h2 className="font-bold text-amber-800">Kết thúc gây quỹ</h2>
                {isSuccessReached ? (
                  <>
                    <p className="mt-1 text-xs text-slate-600">
                      Dự án đã đạt ngưỡng thành công <b>{vnd(successTarget)}</b>. Bạn có thể chốt sớm để chuyển sang
                      giai đoạn nhận tiền; email hướng dẫn thanh toán sẽ được gửi ngay cho nhà tài trợ.
                    </p>
                    <button
                      className="btn-primary mt-3 w-full text-sm"
                      onClick={() => { setCloseOutcome('successful'); setCloseOpen(true); }}
                    >
                      Chốt thành công &amp; nhận tiền
                    </button>
                  </>
                ) : (
                  <p className="mt-1 text-xs text-slate-600">
                    Chưa đạt ngưỡng thành công. Khi hết thời gian gây quỹ, hệ thống tự động xét: đạt ngưỡng thì chuyển
                    sang nhận tiền, chưa đạt thì dự án thất bại và các cam kết được hủy.
                  </p>
                )}
                <button
                  className="btn-ghost mt-2 w-full border-red-300 text-sm text-red-700"
                  onClick={() => { setCloseOutcome('canceled'); setCloseOpen(true); }}
                >
                  Dừng chiến dịch
                </button>
                <p className="mt-2 text-[11px] text-slate-500">
                  Dừng chiến dịch sẽ hủy toàn bộ cam kết; nhà tài trợ không phải thanh toán.
                </p>
              </div>
            )}
          </div>
        </div>
      )}

      {tab === 'tin-tuc' && (
        <div className="grid gap-4 md:grid-cols-3">
          <form className="card space-y-3 p-5" onSubmit={postUpdate}>
            <h2 className="font-bold">Đăng bản tin tiến độ</h2>
            <div>
              <label className="text-xs font-semibold">Tiêu đề</label>
              <input className="input mt-1" placeholder="VD: Đã dọn 3km đầu tiên" value={updateForm.title} onChange={(e) => setUpdateForm({ ...updateForm, title: e.target.value })} />
            </div>
            <div>
              <label className="text-xs font-semibold">Nội dung</label>
              <div className="mt-1">
                <RichTextEditor
                  value={updateForm.content}
                  onChange={(html) => setUpdateForm((value) => ({ ...value, content: html }))}
                  minHeight={180}
                  placeholder="Cập nhật kết quả, hình ảnh, cảm ơn nhà tài trợ… (chèn ảnh/video bằng URL)"
                />
              </div>
              <p className="mt-1 text-[11px] text-slate-500">Hỗ trợ in đậm/nghiêng, chèn ảnh và video YouTube/Vimeo bằng URL.</p>
            </div>
            <div>
              <label className="text-xs font-semibold">Hình ảnh đính kèm (tối đa 6)</label>
              <input
                type="file"
                accept="image/jpeg,image/png"
                multiple
                className="input mt-1 text-xs"
                onChange={pickUpdateImages}
                disabled={updateImageBusy || updateForm.images.length >= 6}
              />
              {updateImageBusy && <p className="mt-1 text-xs text-slate-500"><Spinner className="mr-1 h-3 w-3" /> Đang nén ảnh…</p>}
              {updateForm.images.length > 0 && (
                <div className="mt-2 grid grid-cols-3 gap-2">
                  {updateForm.images.map((src, index) => (
                    <div key={`${index}-${src.slice(-16)}`} className="relative">
                      <img src={src} alt={`Ảnh đính kèm ${index + 1}`} className="h-20 w-full rounded-lg border object-cover" />
                      <button
                        type="button"
                        className="absolute right-1 top-1 rounded-full bg-white/95 px-1.5 text-xs font-bold text-red-600 shadow"
                        onClick={() => setUpdateForm((value) => ({ ...value, images: value.images.filter((_, i) => i !== index) }))}
                        aria-label="Xóa ảnh"
                      >
                        ✕
                      </button>
                    </div>
                  ))}
                </div>
              )}
              <p className="mt-1 text-[11px] text-slate-500">Ảnh JPEG/PNG, tự động nén tối đa 2MB mỗi ảnh.</p>
            </div>
            <button className="btn-primary w-full text-sm disabled:opacity-60" type="submit" disabled={updateBusy || updateImageBusy}>
              {updateBusy ? <><Spinner className="mr-1 h-3 w-3" /> Đang đăng…</> : 'Đăng bản tin'}
            </button>
            <p className="text-xs text-slate-500">Người theo dõi, nhà tài trợ và cộng tác viên sẽ nhận thông báo.</p>
          </form>

          <div className="card space-y-2 p-5 md:col-span-2">
            <h2 className="font-bold">Bản tin đã đăng ({project.updates.length})</h2>
            {project.updates.length === 0 && <p className="text-sm text-slate-500">Chưa có bản tin nào.</p>}
            {project.updates.map((u) => {
              const images = parseImageList(u.image_urls);
              return (
                <div key={u.id} className="rounded-xl border border-slate-200 p-3">
                  <b>{u.title}</b>
                  <RichText html={u.content} className="mt-1" />
                  {images.length > 0 && (
                    <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-3">
                      {images.map((src, index) => (
                        <a key={`${u.id}-${index}`} href={src} target="_blank" rel="noreferrer">
                          <img src={src} alt={`${u.title} - ảnh ${index + 1}`} className="h-24 w-full rounded-lg border object-cover" />
                        </a>
                      ))}
                    </div>
                  )}
                  <div className="mt-2 text-xs text-slate-400">{u.author_name || 'Ban tổ chức'} · {formatDateTime(u.created_at)}</div>
                </div>
              );
            })}
            <div className="border-t pt-3">
              <h3 className="text-sm font-bold">Bình luận gần đây ({project.comments.length})</h3>
              {project.comments.slice(-5).reverse().map((c) => (
                <div key={c.id} className="border-b py-1 text-sm last:border-0">
                  <b>{c.user_name}</b>
                  {c.user_role === 'collaborator' && <span className="badge ml-1 bg-indigo-100 text-indigo-700">Cộng tác viên</span>}
                  {c.user_role === 'owner' && <span className="badge ml-1 bg-emerald-100 text-emerald-700">Chủ dự án</span>}
                  : {c.content}
                </div>
              ))}
              <Link to={`/du-an/${project.id}`} className="link mt-2 inline-block text-xs">Trả lời trên trang dự án →</Link>
            </div>
          </div>
        </div>
      )}

      {tab === 'goi' && (
        <div className="grid gap-4 md:grid-cols-3">
          {isOwner ? (
            <form className="card space-y-3 p-5" onSubmit={addReward}>
              <h2 className="font-bold">Thêm gói tri ân</h2>
              <input className="input" placeholder="Tên gói" value={rewardForm.title} onChange={(e) => setRewardForm({ ...rewardForm, title: e.target.value })} />
              <textarea className="input" rows="2" placeholder="Mô tả quà tặng" value={rewardForm.description} onChange={(e) => setRewardForm({ ...rewardForm, description: e.target.value })} />
              <div>
                <label className="text-xs font-semibold">Mức tối thiểu (đ)</label>
                <MoneyInput
                  className="input mt-1"
                  value={rewardForm.min_amount}
                  onChange={(value) => setRewardForm({ ...rewardForm, min_amount: value })}
                  placeholder="100.000"
                  aria-label="Mức tối thiểu gói tri ân"
                />
              </div>
              <div>
                <label className="text-xs font-semibold">Số suất</label>
                <input type="number" min="0" className="input mt-1" value={rewardForm.quantity_available} onChange={(e) => setRewardForm({ ...rewardForm, quantity_available: e.target.value })} />
              </div>
              <button className="btn-primary w-full text-sm disabled:opacity-60" type="submit" disabled={rewardBusy}>
                {rewardBusy ? <><Spinner className="mr-1 h-3 w-3" /> Đang thêm…</> : 'Thêm gói'}
              </button>
            </form>
          ) : (
            <div className="card space-y-2 p-5">
              <h2 className="font-bold">Gói tri ân</h2>
              <p className="rounded-xl bg-amber-50 p-3 text-xs text-amber-800">
                Chỉ chủ dự án được thêm, sửa hoặc xóa gói tri ân. Cộng tác viên vẫn có thể xem danh sách gói bên cạnh.
              </p>
            </div>
          )}

          <div className="card space-y-2 p-5 md:col-span-2">
            <h2 className="font-bold">Gói hiện tại ({project.rewards.length})</h2>
            {project.rewards.length === 0 && <p className="text-sm text-slate-500">Chưa có gói tri ân.</p>}
            {project.rewards.map((r) => (
              <div key={r.id} className="flex flex-wrap items-start justify-between gap-2 rounded-xl border border-slate-200 p-3">
                <div className="min-w-0">
                  <b>{r.title}</b>
                  {r.description && <div className="text-xs text-slate-500">{r.description}</div>}
                  <div className="mt-1 text-xs text-slate-500">Tối thiểu {vnd(r.min_amount)} · đã nhận {r.quantity_claimed}/{r.quantity_available}</div>
                </div>
                {isOwner && (
                  <button className="text-xs text-red-500 hover:underline disabled:opacity-40" disabled={r.quantity_claimed > 0} title={r.quantity_claimed > 0 ? 'Không thể xóa gói đã có người nhận' : 'Xóa gói'} onClick={() => deleteReward(r)}>
                    Xóa
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {tab === 'cong-tac' && (
        <div className="grid gap-4 md:grid-cols-3">
          <div className="card space-y-3 p-5">
            <h2 className="font-bold">Mời cộng tác viên</h2>
            {isOwner ? (
              <form className="space-y-2" onSubmit={invite}>
                <input className="input" type="email" placeholder="Email người được mời" value={inviteForm.email} onChange={(e) => setInviteForm({ ...inviteForm, email: e.target.value })} />
                <select className="input" value={inviteForm.role} onChange={(e) => setInviteForm({ ...inviteForm, role: e.target.value })}>
                  <option value="editor">Biên tập viên</option>
                  <option value="moderator">Quản trị nội dung</option>
                </select>
                <button className="btn-primary w-full text-sm disabled:opacity-60" type="submit" disabled={inviteBusy}>
                  {inviteBusy ? <><Spinner className="mr-1 h-3 w-3" /> Đang gửi…</> : 'Gửi lời mời'}
                </button>
                <p className="text-xs text-slate-500">Người được mời cần có tài khoản trên nền tảng và sẽ nhận thông báo trong ứng dụng.</p>
              </form>
            ) : (
              <p className="text-sm text-slate-500">🔒 Chỉ chủ dự án được mời cộng tác viên.</p>
            )}
          </div>

          <div className="card space-y-4 p-5 md:col-span-2">
            <div className="space-y-2">
              <h2 className="font-bold">Cộng tác viên ({activeCollaborators.length})</h2>
              {activeCollaborators.length === 0 && <p className="text-sm text-slate-500">Chưa có cộng tác viên đã chấp nhận lời mời.</p>}
              {activeCollaborators.map((c) => (
                <div key={c.user_id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 p-3 text-sm">
                  <div>
                    <b>{c.full_name}</b>
                    <div className="text-xs text-slate-500">{c.email} · {c.role === 'moderator' ? 'Quản trị nội dung' : 'Biên tập viên'}</div>
                    <div className="text-xs text-emerald-700">Đã chấp nhận {formatDate(c.accepted_at)}</div>
                  </div>
                  {isOwner && (
                    <button className="text-xs text-red-500 hover:underline" onClick={() => removeCollaborator(c.user_id)}>Mời ra</button>
                  )}
                </div>
              ))}
            </div>

            <div className="space-y-2 border-t border-slate-200 pt-4">
              <h2 className="font-bold">Đang chờ chấp nhận lời mời ({pendingInvitations.length})</h2>
              {pendingInvitations.length === 0 && <p className="text-sm text-slate-500">Không có lời mời nào đang chờ.</p>}
              {pendingInvitations.map((c) => (
                <div key={c.user_id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm">
                  <div>
                    <b>{c.full_name}</b>
                    <div className="text-xs text-slate-500">{c.email} · {c.role === 'moderator' ? 'Quản trị nội dung' : 'Biên tập viên'}</div>
                    <div className="text-xs text-amber-700">Đã mời {formatDate(c.invited_at)}</div>
                  </div>
                  {isOwner && (
                    <button className="text-xs text-red-500 hover:underline" onClick={() => removeCollaborator(c.user_id, true)}>Hủy lời mời</button>
                  )}
                </div>
              ))}
            </div>
          </div>

          {!isOwner && (
            <div className="card border-red-200 p-5 md:col-span-3">
              <h2 className="font-bold text-red-700">Rời dự án cộng tác</h2>
              <p className="mt-1 text-xs text-slate-500">
                Khi bạn rời dự án, chủ dự án, quản trị viên và toàn bộ nhà tài trợ sẽ nhận được thông báo.
              </p>
              <button
                className="btn-ghost mt-2 border-red-300 text-sm text-red-700 disabled:opacity-60"
                disabled={leaveBusy}
                onClick={leaveProject}
              >
                {leaveBusy ? <><Spinner className="mr-1 h-3 w-3" /> Đang rời…</> : 'Rời dự án'}
              </button>
            </div>
          )}
        </div>
      )}

      {tab === 'tai-chinh' && (
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="card p-4">
              <div className="text-xs text-slate-500">Đã cam kết</div>
              <div className="text-2xl font-bold text-indigo-700">{vnd(project.committed_amount)}</div>
              <div className="mt-1 text-xs text-slate-500">{percent(project)}% mục tiêu</div>
            </div>
            <div className="card p-4">
              <div className="text-xs text-slate-500">Đã thanh toán</div>
              <div className="text-2xl font-bold text-emerald-700">{vnd(project.paid_amount)}</div>
              <div className="mt-1 text-xs text-slate-500">
                {Number(project.committed_amount || 0) > 0
                  ? `${Math.round((Number(project.paid_amount || 0) / Number(project.committed_amount)) * 100)}% cam kết`
                  : 'Chưa có cam kết'}
              </div>
            </div>
            <div className="card p-4">
              <div className="text-xs text-slate-500">Còn phải thu</div>
              <div className="text-2xl font-bold text-amber-700">{vnd(outstanding)}</div>
              <div className="mt-1 text-xs text-slate-500">
                {payment.deadline ? `Hạn ${formatDate(payment.deadline)}` : 'Chưa mở đợt thu tiền'}
              </div>
            </div>
            <div className="card p-4">
              <div className="text-xs text-slate-500">Ngưỡng thành công</div>
              <div className="text-2xl font-bold">{vnd(successTarget)}</div>
              <div className={`mt-1 text-xs font-medium ${isSuccessReached ? 'text-emerald-700' : 'text-amber-700'}`}>
                {isSuccessReached ? '✓ Đã đạt ngưỡng' : 'Chưa đạt ngưỡng'}
              </div>
            </div>
            <div className="card p-4">
              <div className="text-xs text-slate-500">Đã giải ngân</div>
              <div className="text-2xl font-bold text-blue-700">{vnd(project.disbursement?.amount || 0)}</div>
              <div className="mt-1 text-xs text-slate-500">{disbursementStatusVi[project.disbursement?.status] || 'Chưa giải ngân'}</div>
            </div>
            <div className="card p-4">
              <div className="text-xs text-slate-500">Khả dụng để giải ngân</div>
              <div className="text-2xl font-bold">{vnd(project.available_for_payout)}</div>
              <div className="mt-1 text-xs text-slate-500">Tính trên tiền đã thanh toán</div>
            </div>
            <div className="card p-4">
              <div className="text-xs text-slate-500">Nhà tài trợ</div>
              <div className="text-2xl font-bold">{project.backer_count}</div>
            </div>
            <div className="card p-4">
              <div className="text-xs text-slate-500">Mục tiêu gốc</div>
              <div className="text-2xl font-bold">{vnd(project.goal_amount)}</div>
              <div className="mt-1 text-xs text-slate-500">Tiến độ hiển thị tối đa 100%</div>
            </div>
          </div>

          {project.status === 'payment_collection' && (
            <div className="card border-sky-200 bg-sky-50 p-4 text-sm text-sky-900">
              <b>Đang nhận tiền từ nhà tài trợ</b>
              <div className="mt-1 text-xs">
                Hạn thanh toán <b>{formatDate(payment.deadline)}</b> · Đã thu <b>{vnd(payment.paid_amount)}</b> /{' '}
                {vnd(payment.committed_amount)} · Còn <b>{vnd(outstanding)}</b>.
              </div>
              <div className="mt-1 text-xs text-sky-700">
                Hệ thống nhắc nhở sau 2 ngày; quá hạn trừ 10 điểm tín nhiệm mỗi cam kết. Sau khi hết hạn thu tiền mới có
                thể giải ngân.
              </div>
            </div>
          )}

          {project.disbursement?.is_disbursed && (
            <div className="card flex flex-wrap items-center justify-between gap-2 p-4 text-sm">
              <div>
                <b>Đã giải ngân {vnd(project.disbursement.latest_amount)}</b>
                <div className="text-xs text-slate-500">
                  Ngày giải ngân {formatDateTime(project.disbursement.disbursed_at)} · Người giải ngân{' '}
                  <b>{project.disbursement.disbursed_by_name || 'Quản trị viên'}</b>
                </div>
              </div>
              {project.disbursement.pending_amount > 0 && (
                <span className="badge bg-amber-100 text-amber-700">Còn {vnd(project.disbursement.pending_amount)} chờ duyệt</span>
              )}
            </div>
          )}

          {isOwner && project.status === 'disbursed' && (
            <div className="card flex flex-wrap items-center justify-between gap-3 border-teal-200 bg-teal-50 p-4">
              <div>
                <b>Dự án đã được giải ngân</b>
                <p className="text-xs text-slate-600">
                  Khi sẵn sàng, bấm “Bắt đầu triển khai” để chuyển dự án sang trạng thái “Đang triển khai” và thông báo cho các bên liên quan.
                </p>
              </div>
              <button className="btn-primary text-sm disabled:opacity-60" disabled={startBusy} onClick={startImplementation}>
                {startBusy ? <><Spinner className="mr-1 h-3 w-3" /> Đang chuyển…</> : 'Bắt đầu triển khai'}
              </button>
            </div>
          )}

          <div className="grid gap-4 md:grid-cols-3">
            {isOwner && (
              <div className="card space-y-3 p-5">
                <h2 className="font-bold">Yêu cầu giải ngân</h2>
                {project.can_request_payout ? (
                  <form className="space-y-3" onSubmit={requestPayout}>
                    <p className="text-xs text-slate-500">Tối đa {vnd(project.available_for_payout)}. Admin sẽ duyệt trước khi chuyển tiền.</p>
                    <MoneyInput
                      className="input"
                      value={payoutAmount}
                      onChange={setPayoutAmount}
                      placeholder="1.000.000"
                      aria-label="Số tiền yêu cầu giải ngân"
                    />
                    <button className="btn-primary w-full text-sm disabled:opacity-60" type="submit" disabled={payoutBusy}>
                      {payoutBusy ? <><Spinner className="mr-1 h-3 w-3" /> Đang gửi…</> : 'Gửi yêu cầu'}
                    </button>
                  </form>
                ) : (
                  <p className="rounded-xl bg-amber-50 p-3 text-xs text-amber-700">
                    {project.disbursement?.pending_amount > 0
                      ? `Yêu cầu giải ngân ${vnd(project.disbursement.pending_amount)} đã được tạo tự động. Admin chỉ có thể duyệt từ ngày ${formatDate(project.disbursement.due_date)}.`
                      : project.disbursement?.block_reason || 'Chưa thể yêu cầu giải ngân.'}
                  </p>
                )}
                <p className="text-[11px] text-slate-400">
                  Chỉ giải ngân trên số tiền nhà tài trợ đã thanh toán thực tế, sau khi kết thúc thời gian thu tiền. Sau
                  khi admin duyệt, dự án chuyển sang “Đã giải ngân”; chủ dự án bấm “Bắt đầu triển khai” khi sẵn sàng.
                </p>
              </div>
            )}

            <div className={`card space-y-2 p-5 ${isOwner ? 'md:col-span-2' : 'md:col-span-3'}`}>
              <h2 className="font-bold">Lịch sử giải ngân</h2>
              {project.payouts.length === 0 && <p className="text-sm text-slate-500">Chưa có yêu cầu giải ngân.</p>}
              {project.payouts.map((t) => (
                <div key={t.id} className="flex flex-wrap items-center justify-between gap-2 border-b py-2 text-sm last:border-0">
                  <div>
                    <b>{vnd(t.amount)}</b>
                    <div className="text-xs text-slate-500">{t.gateway_ref} · {formatDate(t.created_at)}</div>
                    {t.processed_at && (
                      <div className="text-xs text-slate-500">
                        Xử lý bởi {t.processed_by_name || 'Quản trị viên'} · {formatDateTime(t.processed_at)}
                      </div>
                    )}
                  </div>
                  <span className={`badge ${t.status === 'success' ? 'bg-emerald-100 text-emerald-700' : t.status === 'pending' ? 'bg-amber-100 text-amber-700' : 'bg-red-100 text-red-700'}`}>
                    {transactionStatusVi[t.status] || t.status}
                  </span>
                </div>
              ))}
            </div>
          </div>

          <div className="card p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-bold">Nhà tài trợ ({pledges.length})</h2>
              <button className="btn-ghost text-xs" onClick={load}>Làm mới</button>
            </div>
            {pledges.length === 0 && <p className="mt-2 text-sm text-slate-500">Chưa có khoản tài trợ nào.</p>}
            {pledges.length > 0 && (
              <div className="mt-2 overflow-x-auto">
                <table className="w-full min-w-[760px] text-left text-sm">
                  <thead className="text-xs text-slate-500">
                    <tr className="border-b">
                      <th className="py-2">Nhà tài trợ</th>
                      <th className="py-2">Số tiền</th>
                      <th className="py-2">Gói</th>
                      <th className="py-2">Trạng thái</th>
                      <th className="py-2">Hạn thanh toán</th>
                      <th className="py-2">Thời gian</th>
                    </tr>
                  </thead>
                  <tbody>
                    {pledges.map((p) => (
                      <tr key={p.id} className="border-b last:border-0">
                        <td className="py-2">
                          <div className="font-medium">{p.backer_name}</div>
                          <div className="text-xs text-slate-500">{p.backer_email || 'Ẩn danh'}</div>
                        </td>
                        <td className="py-2 font-semibold">{vnd(p.amount)}</td>
                        <td className="py-2 text-xs">{p.reward_title || 'Tự do'}</td>
                        <td className="py-2">
                          <span className={`badge ${pledgeStatusColor(p.status)}`}>
                            {pledgeStatusVi[p.status] || p.status}
                          </span>
                        </td>
                        <td className="py-2 text-xs text-slate-500">
                          {p.paid_at
                            ? `Đã trả ${formatDate(p.paid_at)}`
                            : p.payment_due_at
                              ? formatDate(p.payment_due_at)
                              : '—'}
                        </td>
                        <td className="py-2 text-xs text-slate-500">{formatDateTime(p.created_at)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      <Modal
        open={closeOpen}
        title="Xác nhận đóng chiến dịch"
        onClose={() => setCloseOpen(false)}
        footer={
          <>
            <button className="btn-ghost text-sm" onClick={() => setCloseOpen(false)}>Hủy</button>
            <button className="btn-primary text-sm disabled:opacity-60" disabled={closeBusy} onClick={closeProject}>
              {closeBusy ? <><Spinner className="mr-1 h-3 w-3" /> Đang xử lý…</> : 'Xác nhận đóng'}
            </button>
          </>
        }
      >
        {closeOutcome === 'successful' ? (
          <div className="space-y-2 text-sm text-slate-600">
            <p>
              Dự án đã đạt ngưỡng <b>{vnd(successTarget)}</b>. Khi xác nhận, hệ thống chuyển dự án sang{' '}
              <b>Đang nhận tiền</b> và gửi email hướng dẫn thanh toán cho toàn bộ nhà tài trợ.
            </p>
            <p className="rounded-xl bg-amber-50 p-2 text-xs text-amber-800">
              Nhà tài trợ có <b>5 ngày</b> để thanh toán, nhắc nhở sau 2 ngày. Quá hạn bị trừ 10 điểm tín nhiệm. Sau khi
              hết thời gian thu tiền, bạn mới có thể yêu cầu giải ngân.
            </p>
          </div>
        ) : (
          <div className="space-y-2 text-sm text-slate-600">
            <p>
              Chiến dịch sẽ dừng và chuyển sang trạng thái <b>Đã dừng</b>. Toàn bộ cam kết được hủy tự động.
            </p>
            <p className="rounded-xl bg-slate-50 p-2 text-xs text-slate-600">
              Nhà tài trợ, người theo dõi, cộng tác viên và quản trị viên sẽ nhận thông báo. Nhà tài trợ không phải thanh
              toán.
            </p>
          </div>
        )}
      </Modal>
    </div>
  );
}
