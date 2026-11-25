import { useCallback, useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { api } from '../lib/api';
import { useApp } from '../context/AppContext';
import {
  asArray,
  daysLeft,
  disbursementStatusVi,
  formatDate,
  formatDateTime,
  pledgeStatusVi,
  stripHtml,
  todayISO,
  transactionStatusVi,
  vnd,
} from '../lib/format';
import { pickContentImages } from '../lib/images';
import { colors } from '../theme';
import {
  Badge,
  Button,
  Card,
  ContentImages,
  EmptyState,
  ErrorState,
  FraudRiskCard,
  Input,
  Loading,
  PredictionExplain,
  ProjectCover,
  Screen,
  SectionHeader,
  StatusBadge,
  confirmAction,
} from '../components/ui';

const TABS = [
  ['overview', 'Tổng quan'],
  ['updates', 'Bản tin'],
  ['rewards', 'Gói tri ân'],
  ['collab', 'Cộng tác'],
  ['finance', 'Tài chính'],
];

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export default function ManageProjectScreen({ navigation, route }) {
  const { id } = route.params;
  const { categories, currentUser, toast, refreshSession } = useApp();
  const [project, setProject] = useState(null);
  const [pledges, setPledges] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [tab, setTab] = useState('overview');
  const [form, setForm] = useState(null);
  const [formBusy, setFormBusy] = useState(false);
  const [formError, setFormError] = useState('');
  const [updateForm, setUpdateForm] = useState({ title: '', content: '' });
  const [updateImages, setUpdateImages] = useState([]);
  const [updateImageBusy, setUpdateImageBusy] = useState(false);
  const [updateBusy, setUpdateBusy] = useState(false);
  const [rewardForm, setRewardForm] = useState({ title: '', description: '', min_amount: '100000', quantity_available: '100' });
  const [rewardBusy, setRewardBusy] = useState(false);
  const [inviteForm, setInviteForm] = useState({ email: '', role: 'editor' });
  const [inviteBusy, setInviteBusy] = useState(false);
  const [payoutAmount, setPayoutAmount] = useState('1000000');
  const [payoutBusy, setPayoutBusy] = useState(false);
  const [startBusy, setStartBusy] = useState(false);
  const [closeOutcome, setCloseOutcome] = useState('successful');
  const [closeBusy, setCloseBusy] = useState(false);
  const [leaveBusy, setLeaveBusy] = useState(false);
  const isOwner = project?.my_role === 'owner';
  const activeCollaborators = (project?.collaborators || []).filter((c) => c.accepted_at);
  const pendingInvitations = (project?.collaborators || []).filter((c) => !c.accepted_at);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const data = await api.get(`/projects/${id}`);
      setProject(data);
      setCloseOutcome(data.is_success_reached ? 'successful' : 'failed');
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
  }, [load]);

  const setField = (key, value) => setForm((f) => ({ ...f, [key]: value }));

  const saveProject = async () => {
    if (form.title.trim().length < 10) {
      setFormError('Tên chiến dịch tối thiểu 10 ký tự.');
      return;
    }
    if (form.description.trim().length < 30) {
      setFormError('Mô tả tối thiểu 30 ký tự.');
      return;
    }
    if (isOwner) {
      if (!DATE_RE.test(form.start_date) || !DATE_RE.test(form.end_date)) {
        setFormError('Ngày phải có dạng YYYY-MM-DD.');
        return;
      }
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
    setFormError('');
    const payload = {
      title: form.title.trim(),
      description: form.description.trim(),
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

  const addUpdateImages = async () => {
    const room = 6 - updateImages.length;
    if (room <= 0) {
      toast('Mỗi bản tin tối đa 6 ảnh.', 'warning');
      return;
    }
    setUpdateImageBusy(true);
    try {
      const images = await pickContentImages(room);
      if (images.length) setUpdateImages((list) => [...list, ...images].slice(0, 6));
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setUpdateImageBusy(false);
    }
  };

  const postUpdate = async () => {
    if (updateForm.title.trim().length < 3 || updateForm.content.trim().length < 10) {
      toast('Tiêu đề tối thiểu 3 ký tự và nội dung tối thiểu 10 ký tự.', 'warning');
      return;
    }
    setUpdateBusy(true);
    try {
      const data = await api.post(`/projects/${id}/updates`, {
        title: updateForm.title.trim(),
        content: updateForm.content.trim(),
        image_urls: updateImages,
      });
      setProject((p) => ({ ...p, updates: [data.update, ...p.updates] }));
      setUpdateForm({ title: '', content: '' });
      setUpdateImages([]);
      toast('Đã đăng bản tin, người theo dõi sẽ nhận thông báo.', 'success');
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setUpdateBusy(false);
    }
  };

  const addReward = async () => {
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

  const deleteReward = (reward) => {
    confirmAction('Xóa gói tri ân?', `Gói “${reward.title}” sẽ bị xóa khỏi dự án.`, async () => {
      try {
        await api.del(`/projects/${id}/rewards/${reward.id}`);
        setProject((p) => ({ ...p, rewards: p.rewards.filter((r) => r.id !== reward.id) }));
        toast('Đã xóa gói tri ân.', 'success');
      } catch (err) {
        toast(err.message, 'error');
      }
    });
  };

  const invite = async () => {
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

  const removeCollaborator = (userId, pending = false) => {
    confirmAction(
      pending ? 'Hủy lời mời cộng tác?' : 'Mời cộng tác viên ra?',
      pending
        ? 'Người được mời sẽ không thể chấp nhận lời mời này nữa.'
        : 'Cộng tác viên này sẽ không còn quyền quản lý dự án. Chủ dự án, các cộng tác viên còn lại, quản trị viên và nhà tài trợ sẽ được thông báo.',
      async () => {
        try {
          await api.del(`/projects/${id}/collaborators/${userId}`);
          setProject((p) => ({ ...p, collaborators: p.collaborators.filter((c) => c.user_id !== userId) }));
          toast(pending ? 'Đã hủy lời mời cộng tác.' : 'Đã mời cộng tác viên ra khỏi dự án.', 'success');
        } catch (err) {
          toast(err.message, 'error');
        }
      },
    );
  };

  const leaveProject = () => {
    confirmAction(
      'Rời dự án?',
      'Bạn có chắc chắn muốn rời dự án này? Chủ dự án, các cộng tác viên còn lại, quản trị viên và nhà tài trợ sẽ được thông báo.',
      async () => {
        setLeaveBusy(true);
        try {
          const data = await api.del(`/projects/${id}/collaborators/me`);
          toast(data?.message || 'Đã rời dự án.', 'success');
          await refreshSession();
          navigation.navigate('MyProjects');
        } catch (err) {
          toast(err.message, 'error');
        } finally {
          setLeaveBusy(false);
        }
      },
    );
  };

  const requestPayout = async () => {
    if (!Number(payoutAmount)) {
      toast('Vui lòng nhập số tiền giải ngân.', 'warning');
      return;
    }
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

  const startImplementation = () => {
    confirmAction(
      'Bắt đầu triển khai?',
      'Dự án sẽ chuyển sang trạng thái “Đang triển khai”. Nhà tài trợ, người theo dõi, cộng tác viên và quản trị viên sẽ được thông báo.',
      async () => {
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
      },
    );
  };

  const closeProject = () => {
    confirmAction(
      'Kết thúc chiến dịch?',
      closeOutcome === 'successful'
        ? 'Dự án đã đạt ngưỡng 150%. Hệ thống sẽ chuyển sang giai đoạn “Đang nhận tiền” và gửi email kèm mã QR thanh toán cho nhà tài trợ.'
        : closeOutcome === 'failed'
          ? 'Dự án sẽ được đánh dấu thất bại. Toàn bộ cam kết bị hủy và nhà tài trợ không phải thanh toán.'
          : 'Dự án sẽ bị dừng. Toàn bộ cam kết bị hủy và nhà tài trợ không phải thanh toán.',
      async () => {
        setCloseBusy(true);
        try {
          const data = await api.post(`/projects/${id}/close`, { outcome: closeOutcome });
          toast(data?.message || 'Đã cập nhật trạng thái chiến dịch.', 'success');
          await Promise.all([load(), refreshSession()]);
        } catch (err) {
          toast(err.message, 'error');
        } finally {
          setCloseBusy(false);
        }
      },
    );
  };

  if (loading) return <Screen><Loading text="Đang tải dự án…" /></Screen>;
  if (error) return <Screen><ErrorState message={error} onRetry={load} /></Screen>;
  if (!project) return null;

  if (!project.can_manage) {
    return (
      <Screen>
        <Card style={{ padding: 22, alignItems: 'center' }}>
          <Text style={{ fontSize: 42 }}>⛔</Text>
          <Text style={{ fontSize: 18, fontWeight: '900', marginTop: 8 }}>Bạn không có quyền quản lý dự án này</Text>
          <Text style={{ fontSize: 12, color: colors.muted, textAlign: 'center', marginTop: 5 }}>
            Chỉ chủ dự án hoặc cộng tác viên đã chấp nhận lời mời mới được quản lý.
          </Text>
          <Button
            title="Về dự án của tôi"
            onPress={() => navigation.navigate('MyProjects')}
            style={{ marginTop: 14, width: '100%' }}
          />
        </Card>
      </Screen>
    );
  }

  if (project.status === 'suspended' && currentUser?.role !== 'admin') {
    return (
      <Screen>
        <Card style={{ padding: 12, marginBottom: 10 }}>
          <View style={{ flexDirection: 'row', alignItems: 'flex-start' }}>
            <ProjectCover project={project} height={70} style={{ width: 100, marginRight: 10 }} />
            <View style={{ flex: 1 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap' }}>
                <StatusBadge status={project.status} />
                <Badge
                  label={isOwner ? 'Chủ dự án' : 'Cộng tác viên'}
                  tone="indigo"
                  style={{ marginLeft: 5 }}
                />
              </View>
              <Text style={{ fontWeight: '800', fontSize: 14, marginTop: 5 }} numberOfLines={2}>
                {project.title}
              </Text>
              <Text style={{ fontSize: 10, color: colors.muted, marginTop: 2 }}>
                {vnd(project.current_amount)} / {vnd(project.goal_amount)}
              </Text>
            </View>
          </View>
        </Card>

        <Card style={{ padding: 16, borderColor: '#fdba74', backgroundColor: '#fff7ed', marginBottom: 10 }}>
          <Text style={{ fontWeight: '900', fontSize: 15, color: '#9a3412' }}>⏸ Dự án đang tạm ngưng</Text>
          <Text style={{ fontSize: 12, color: '#9a3412', lineHeight: 18, marginTop: 5 }}>
            Chủ dự án bị khóa tài khoản. Toàn bộ thao tác quản lý đang tạm khóa, bao gồm chỉnh sửa thông tin, đăng bản tin,
            thay đổi gói tri ân, mời hoặc mời ra cộng tác viên, giải ngân và đóng chiến dịch.
          </Text>
          <Text style={{ fontSize: 11, color: '#b45309', marginTop: 6 }}>
            Các thao tác sẽ được mở lại khi quản trị viên mở khóa tài khoản chủ dự án.
          </Text>
        </Card>

        <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginBottom: 10 }}>
          <View style={{ width: '50%', padding: 3 }}>
            <View style={{ backgroundColor: colors.white, borderRadius: 10, borderWidth: 1, borderColor: colors.border, padding: 10 }}>
              <Text style={{ fontSize: 10, color: colors.muted }}>Đã cam kết</Text>
              <Text style={{ fontSize: 16, fontWeight: '900', color: colors.primary, marginTop: 2 }}>
                {vnd(project.committed_amount ?? project.current_amount)}
              </Text>
            </View>
          </View>
          <View style={{ width: '50%', padding: 3 }}>
            <View style={{ backgroundColor: colors.white, borderRadius: 10, borderWidth: 1, borderColor: colors.border, padding: 10 }}>
              <Text style={{ fontSize: 10, color: colors.muted }}>Mục tiêu</Text>
              <Text style={{ fontSize: 16, fontWeight: '900', marginTop: 2 }}>{vnd(project.goal_amount)}</Text>
            </View>
          </View>
          <View style={{ width: '50%', padding: 3 }}>
            <View style={{ backgroundColor: colors.white, borderRadius: 10, borderWidth: 1, borderColor: colors.border, padding: 10 }}>
              <Text style={{ fontSize: 10, color: colors.muted }}>Nhà tài trợ</Text>
              <Text style={{ fontSize: 16, fontWeight: '900', marginTop: 2 }}>{project.backer_count || 0}</Text>
            </View>
          </View>
          <View style={{ width: '50%', padding: 3 }}>
            <View style={{ backgroundColor: colors.white, borderRadius: 10, borderWidth: 1, borderColor: colors.border, padding: 10 }}>
              <Text style={{ fontSize: 10, color: colors.muted }}>Theo dõi</Text>
              <Text style={{ fontSize: 16, fontWeight: '900', marginTop: 2 }}>{project.follower_count || 0}</Text>
            </View>
          </View>
        </View>

        <Button
          title="Xem trang dự án"
          icon="eye-outline"
          onPress={() => navigation.navigate('ProjectDetail', { id })}
        />
        <Button
          title="Về danh sách dự án của tôi"
          variant="ghost"
          onPress={() => navigation.navigate('MyProjects')}
          style={{ marginTop: 8 }}
        />
      </Screen>
    );
  }

  const canClose = isOwner && project.status === 'active';
  const isSuccessReached = Boolean(project.is_success_reached);
  const successTarget = Number(
    project.success_target_amount || Math.round(Number(project.goal_amount) * 1.5),
  );
  const outstanding = Number(
    project.payment?.outstanding_amount ??
      Math.max(0, Number(project.committed_amount || 0) - Number(project.paid_amount || 0)),
  );

  return (
    <Screen>
      <Card style={{ padding: 12, marginBottom: 10 }}>
        <View style={{ flexDirection: 'row', alignItems: 'flex-start' }}>
          <ProjectCover project={project} height={70} style={{ width: 100, marginRight: 10 }} />
          <View style={{ flex: 1 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap' }}>
              <StatusBadge status={project.status} />
              <Badge label={isOwner ? 'Chủ dự án' : 'Cộng tác viên'} tone="indigo" style={{ marginLeft: 5 }} />
            </View>
            <Text style={{ fontWeight: '800', fontSize: 14, marginTop: 5 }} numberOfLines={2}>{project.title}</Text>
            <Text style={{ fontSize: 10, color: colors.muted, marginTop: 2 }}>
              {daysLeft(project.end_date)} · {vnd(project.committed_amount ?? project.current_amount)} / {vnd(project.goal_amount)}
            </Text>
          </View>
        </View>
        <Button
          title="Xem công khai"
          variant="ghost"
          icon="eye-outline"
          onPress={() => navigation.navigate('ProjectDetail', { id })}
          style={{ marginTop: 8 }}
        />
      </Card>

      <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginBottom: 10 }}>
        {TABS.map(([key, label]) => (
          <Pressable
            key={key}
            onPress={() => setTab(key)}
            style={{
              backgroundColor: tab === key ? '#1e293b' : colors.white,
              borderRadius: 9,
              paddingHorizontal: 11,
              paddingVertical: 7,
              marginRight: 5,
              marginBottom: 5,
            }}
          >
            <Text style={{ fontSize: 11, fontWeight: '700', color: tab === key ? '#fff' : colors.muted }}>{label}</Text>
          </Pressable>
        ))}
      </View>

      {tab === 'overview' ? (
        <View>
          <Card style={{ padding: 14 }}>
            <SectionHeader title="Chỉnh sửa thông tin" subtitle={isOwner ? 'Bạn có thể sửa mục tiêu và thời gian' : 'Cộng tác viên chỉ sửa nội dung'} />
            <Input label="Tên chiến dịch" value={form.title} onChangeText={(v) => setField('title', v)} />
            <Input label="Mô tả" value={form.description} onChangeText={(v) => setField('description', v)} multiline />
            <Input
              label="Ảnh bìa (URL)"
              value={form.cover_image_url}
              onChangeText={(v) => setField('cover_image_url', v)}
              autoCapitalize="none"
              placeholder="https://…"
            />
            <Text style={{ fontSize: 11, fontWeight: '800', color: '#334155', marginBottom: 5 }}>Biểu tượng</Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginBottom: 8 }}>
              {['🌱', '🌊', '🎒', '💧', '🏮', '📚', '🚑', '🧵', '🌾', '❤️', '🏫', '🐾'].map((emoji) => (
                <Pressable
                  key={emoji}
                  onPress={() => setField('cover_emoji', emoji)}
                  style={{
                    borderWidth: 1,
                    borderColor: form.cover_emoji === emoji ? colors.primary : colors.border,
                    backgroundColor: form.cover_emoji === emoji ? colors.primaryPale : colors.white,
                    borderRadius: 8,
                    padding: 5,
                    marginRight: 4,
                    marginBottom: 4,
                  }}
                >
                  <Text style={{ fontSize: 18 }}>{emoji}</Text>
                </Pressable>
              ))}
            </View>
            {isOwner ? (
              <>
                <Text style={{ fontSize: 11, fontWeight: '800', color: '#334155', marginBottom: 5 }}>Danh mục</Text>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginBottom: 8 }}>
                  {categories.map((c) => (
                    <Pressable
                      key={c.id}
                      onPress={() => setField('category_id', c.id)}
                      style={{
                        borderWidth: 1,
                        borderColor: form.category_id === c.id ? colors.primary : colors.border,
                        backgroundColor: form.category_id === c.id ? colors.primary : colors.white,
                        borderRadius: 99,
                        paddingHorizontal: 10,
                        paddingVertical: 6,
                        marginRight: 4,
                        marginBottom: 4,
                      }}
                    >
                      <Text style={{ fontSize: 10, fontWeight: '700', color: form.category_id === c.id ? '#fff' : '#334155' }}>
                        {c.name}
                      </Text>
                    </Pressable>
                  ))}
                </View>
                <Input
                  label="Mục tiêu (đ)"
                  value={form.goal_amount}
                  onChangeText={(v) => setField('goal_amount', v.replace(/[^0-9]/g, ''))}
                  keyboardType="number-pad"
                />
                <View style={{ flexDirection: 'row' }}>
                  <Input
                    label="Bắt đầu"
                    value={form.start_date}
                    onChangeText={(v) => setField('start_date', v)}
                    placeholder="YYYY-MM-DD"
                    style={{ flex: 1, marginRight: 6 }}
                  />
                  <Input
                    label="Kết thúc"
                    value={form.end_date}
                    onChangeText={(v) => setField('end_date', v)}
                    placeholder="YYYY-MM-DD"
                    style={{ flex: 1 }}
                  />
                </View>
              </>
            ) : null}
            {formError ? <Text style={{ fontSize: 11, color: colors.red, marginBottom: 6 }}>{formError}</Text> : null}
            <Button title="Lưu thay đổi" onPress={saveProject} loading={formBusy} />
          </Card>

          <View style={{ height: 10 }} />
          <PredictionExplain prediction={project.prediction} fallbackScore={project.ai_success_score} />
          <View style={{ height: 10 }} />
          <FraudRiskCard flags={project.fraud_flags || []} riskScore={project.fraud_risk_score} threshold={60} />
        </View>
      ) : null}

      {tab === 'updates' ? (
        <View>
          <Card style={{ padding: 14 }}>
            <SectionHeader title="Đăng bản tin mới" subtitle="Người theo dõi sẽ nhận thông báo" />
            <Input label="Tiêu đề" value={updateForm.title} onChangeText={(v) => setUpdateForm((f) => ({ ...f, title: v }))} />
            <Input
              label="Nội dung"
              value={updateForm.content}
              onChangeText={(v) => setUpdateForm((f) => ({ ...f, content: v }))}
              multiline
            />

            <Text style={{ fontSize: 11, fontWeight: '800', color: '#334155', marginBottom: 4 }}>
              Ảnh đính kèm ({updateImages.length}/6)
            </Text>
            <ContentImages
              images={updateImages}
              onRemove={(index) => setUpdateImages((list) => list.filter((_, i) => i !== index))}
            />
            <Button
              title="Thêm ảnh tiến độ"
              variant="soft"
              icon="image-outline"
              loading={updateImageBusy}
              disabled={updateImages.length >= 6}
              onPress={addUpdateImages}
              style={{ marginBottom: 10 }}
            />
            <Button title="Đăng bản tin" onPress={postUpdate} loading={updateBusy} />
          </Card>
          <SectionHeader title="Bản tin đã đăng" subtitle={`${project.updates?.length || 0} bản tin`} />
          {(project.updates || []).length === 0 ? (
            <EmptyState icon="📣" title="Chưa có bản tin" />
          ) : (
            project.updates.map((u) => (
              <Card key={u.id} style={{ padding: 12, marginBottom: 8 }}>
                <Text style={{ fontWeight: '800' }}>{u.title}</Text>
                <Text style={{ fontSize: 10, color: colors.soft, marginTop: 2 }}>{formatDateTime(u.created_at)}</Text>
                <Text style={{ fontSize: 12, color: '#334155', marginTop: 5, lineHeight: 18 }}>{stripHtml(u.content)}</Text>
                <ContentImages images={asArray(u.image_urls)} />
              </Card>
            ))
          )}
        </View>
      ) : null}

      {tab === 'rewards' ? (
        <View>
          {isOwner ? (
            <Card style={{ padding: 14 }}>
              <SectionHeader title="Thêm gói tri ân" />
              <Input label="Tên gói" value={rewardForm.title} onChangeText={(v) => setRewardForm((f) => ({ ...f, title: v }))} />
              <Input
                label="Mô tả"
                value={rewardForm.description}
                onChangeText={(v) => setRewardForm((f) => ({ ...f, description: v }))}
              />
              <View style={{ flexDirection: 'row' }}>
                <Input
                  label="Tối thiểu (đ)"
                  value={rewardForm.min_amount}
                  onChangeText={(v) => setRewardForm((f) => ({ ...f, min_amount: v.replace(/[^0-9]/g, '') }))}
                  keyboardType="number-pad"
                  style={{ flex: 1, marginRight: 6 }}
                />
                <Input
                  label="Số suất"
                  value={rewardForm.quantity_available}
                  onChangeText={(v) => setRewardForm((f) => ({ ...f, quantity_available: v.replace(/[^0-9]/g, '') }))}
                  keyboardType="number-pad"
                  style={{ flex: 1 }}
                />
              </View>
              <Button title="Thêm gói" onPress={addReward} loading={rewardBusy} />
            </Card>
          ) : (
            <Card style={{ padding: 14 }}>
              <SectionHeader title="Gói tri ân" />
              <Text style={{ fontSize: 11, color: colors.amber, lineHeight: 17 }}>
                Chỉ chủ dự án được thêm, sửa hoặc xóa gói tri ân. Cộng tác viên vẫn có thể xem danh sách gói bên dưới.
              </Text>
            </Card>
          )}
          <SectionHeader title="Gói hiện có" subtitle={`${project.rewards?.length || 0} gói`} />
          {(project.rewards || []).map((r) => (
            <Card key={r.id} style={{ padding: 12, marginBottom: 8 }}>
              <View style={{ flexDirection: 'row', alignItems: 'flex-start' }}>
                <View style={{ flex: 1 }}>
                  <Text style={{ fontWeight: '800' }}>{r.title}</Text>
                  <Text style={{ fontSize: 11, color: colors.muted, marginTop: 2 }}>
                    Từ {vnd(r.min_amount)} · còn {r.remaining}/{r.quantity_available} suất
                  </Text>
                  {r.description ? <Text style={{ fontSize: 11, color: colors.muted, marginTop: 2 }}>{r.description}</Text> : null}
                </View>
                {isOwner ? (
                  <Pressable onPress={() => deleteReward(r)} hitSlop={8}>
                    <Ionicons name="trash-outline" size={18} color={colors.red} />
                  </Pressable>
                ) : null}
              </View>
            </Card>
          ))}
        </View>
      ) : null}

      {tab === 'collab' ? (
        <View>
          {isOwner ? (
            <Card style={{ padding: 14 }}>
              <SectionHeader title="Mời cộng tác viên" subtitle="Nhập email người dùng đã đăng ký" />
              <Input
                label="Email"
                value={inviteForm.email}
                onChangeText={(v) => setInviteForm((f) => ({ ...f, email: v }))}
                keyboardType="email-address"
                autoCapitalize="none"
              />
              <Text style={{ fontSize: 11, fontWeight: '800', color: '#334155', marginBottom: 5 }}>Vai trò</Text>
              <View style={{ flexDirection: 'row', marginBottom: 10 }}>
                {[
                  ['editor', 'Biên tập'],
                  ['moderator', 'Quản trị nội dung'],
                ].map(([key, label]) => (
                  <Pressable
                    key={key}
                    onPress={() => setInviteForm((f) => ({ ...f, role: key }))}
                    style={{
                      borderWidth: 1,
                      borderColor: inviteForm.role === key ? colors.primary : colors.border,
                      backgroundColor: inviteForm.role === key ? colors.primaryPale : colors.white,
                      borderRadius: 9,
                      paddingHorizontal: 12,
                      paddingVertical: 7,
                      marginRight: 6,
                    }}
                  >
                    <Text style={{ fontSize: 11, fontWeight: '700', color: inviteForm.role === key ? colors.primaryDark : '#475569' }}>
                      {label}
                    </Text>
                  </Pressable>
                ))}
              </View>
              <Button title="Gửi lời mời" onPress={invite} loading={inviteBusy} />
            </Card>
          ) : null}
          <SectionHeader title="Cộng tác viên" subtitle={`${activeCollaborators.length} người đã chấp nhận`} />
          {activeCollaborators.length === 0 ? (
            <Text style={{ fontSize: 12, color: colors.muted, marginBottom: 10 }}>
              Chưa có cộng tác viên đã chấp nhận lời mời.
            </Text>
          ) : null}
          {activeCollaborators.map((c) => (
            <Card key={`${c.user_id}-${c.role}`} style={{ padding: 12, marginBottom: 8 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                <View style={{ flex: 1 }}>
                  <Text style={{ fontWeight: '800', fontSize: 13 }}>{c.full_name}</Text>
                  <Text style={{ fontSize: 10, color: colors.muted }}>
                    {c.email} · {c.role === 'moderator' ? 'Quản trị nội dung' : 'Biên tập viên'}
                  </Text>
                  <Text style={{ fontSize: 10, color: colors.primary, marginTop: 2 }}>
                    Đã chấp nhận {formatDate(c.accepted_at)}
                  </Text>
                </View>
                {isOwner ? (
                  <Pressable onPress={() => removeCollaborator(c.user_id)} hitSlop={8}>
                    <Ionicons name="person-remove-outline" size={18} color={colors.red} />
                  </Pressable>
                ) : null}
              </View>
            </Card>
          ))}

          <SectionHeader
            title="Đang chờ chấp nhận lời mời"
            subtitle={`${pendingInvitations.length} lời mời`}
          />
          {pendingInvitations.length === 0 ? (
            <Text style={{ fontSize: 12, color: colors.muted, marginBottom: 10 }}>
              Không có lời mời nào đang chờ.
            </Text>
          ) : null}
          {pendingInvitations.map((c) => (
            <Card key={`${c.user_id}-${c.role}`} style={{ padding: 12, marginBottom: 8, borderColor: '#fcd34d' }}>
              <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                <View style={{ flex: 1 }}>
                  <Text style={{ fontWeight: '800', fontSize: 13 }}>{c.full_name}</Text>
                  <Text style={{ fontSize: 10, color: colors.muted }}>
                    {c.email} · {c.role === 'moderator' ? 'Quản trị nội dung' : 'Biên tập viên'}
                  </Text>
                  <Text style={{ fontSize: 10, color: colors.amber, marginTop: 2 }}>
                    Đã mời {formatDate(c.invited_at)}
                  </Text>
                </View>
                {isOwner ? (
                  <Pressable onPress={() => removeCollaborator(c.user_id, true)} hitSlop={8}>
                    <Text style={{ fontSize: 11, color: colors.red, fontWeight: '800' }}>Hủy lời mời</Text>
                  </Pressable>
                ) : null}
              </View>
            </Card>
          ))}

          {!isOwner ? (
            <Card style={{ padding: 14, marginTop: 8, borderColor: '#fecaca' }}>
              <Text style={{ fontWeight: '800', fontSize: 14, color: colors.red }}>Rời dự án cộng tác</Text>
              <Text style={{ fontSize: 11, color: colors.muted, marginTop: 4, lineHeight: 17 }}>
                Khi bạn rời dự án, chủ dự án, các cộng tác viên còn lại, quản trị viên và toàn bộ nhà tài trợ sẽ nhận được
                thông báo.
              </Text>
              <Button
                title="Rời dự án"
                variant="danger"
                icon="exit-outline"
                loading={leaveBusy}
                onPress={leaveProject}
                style={{ marginTop: 10 }}
              />
            </Card>
          ) : null}
        </View>
      ) : null}

      {tab === 'finance' ? (
        <View>
          {isOwner && project.status === 'disbursed' ? (
            <Card style={{ padding: 14, marginBottom: 10, borderColor: colors.primarySoft, backgroundColor: colors.primaryPale }}>
              <SectionHeader title="Dự án đã được giải ngân" subtitle="Bắt đầu triển khai khi bạn sẵn sàng." />
              <Button
                title="Bắt đầu triển khai"
                icon="rocket-outline"
                loading={startBusy}
                onPress={startImplementation}
              />
            </Card>
          ) : null}
          {project.status === 'payment_collection' ? (
            <Card style={{ padding: 14, marginBottom: 10, borderColor: '#bae6fd', backgroundColor: '#f0f9ff' }}>
              <Text style={{ fontWeight: '900', fontSize: 14, color: '#075985' }}>Đang nhận tiền từ nhà tài trợ</Text>
              <Text style={{ fontSize: 12, color: '#075985', marginTop: 4, lineHeight: 18 }}>
                Hạn thanh toán {formatDate(project.payment?.deadline)} · Đã thu {vnd(project.paid_amount)} /{' '}
                {vnd(project.committed_amount)} cam kết · Còn phải thu {vnd(outstanding)}.
              </Text>
              <Text style={{ fontSize: 11, color: '#0369a1', marginTop: 4, lineHeight: 16 }}>
                Nhắc nhở sau 2 ngày; quá hạn trừ 10 điểm tín nhiệm mỗi cam kết. Sau khi hết thời gian thu tiền mới có thể
                giải ngân.
              </Text>
            </Card>
          ) : null}
          <Card style={{ padding: 14 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
              <SectionHeader title="Giải ngân" subtitle={`Có thể rút: ${vnd(project.available_for_payout || 0)}`} />
              <Badge
                label={disbursementStatusVi[project.disbursement?.status] || 'Chưa giải ngân'}
                tone={project.disbursement?.is_disbursed ? 'emerald' : 'amber'}
              />
            </View>
            <View style={{ flexDirection: 'row', marginBottom: 10 }}>
              <View style={{ flex: 1, backgroundColor: colors.slateSoft, borderRadius: 9, padding: 9, marginRight: 6 }}>
                <Text style={{ fontSize: 10, color: colors.muted }}>Đã cam kết</Text>
                <Text style={{ fontSize: 14, fontWeight: '800' }}>{vnd(project.committed_amount ?? project.current_amount)}</Text>
              </View>
              <View style={{ flex: 1, backgroundColor: colors.slateSoft, borderRadius: 9, padding: 9 }}>
                <Text style={{ fontSize: 10, color: colors.muted }}>Đã thanh toán</Text>
                <Text style={{ fontSize: 14, fontWeight: '800', color: colors.primary }}>{vnd(project.paid_amount)}</Text>
              </View>
            </View>
            <View style={{ flexDirection: 'row', marginBottom: 10 }}>
              <View style={{ flex: 1, backgroundColor: colors.slateSoft, borderRadius: 9, padding: 9, marginRight: 6 }}>
                <Text style={{ fontSize: 10, color: colors.muted }}>Đã giải ngân</Text>
                <Text style={{ fontSize: 14, fontWeight: '800' }}>{vnd(project.disbursement?.amount || 0)}</Text>
              </View>
              <View style={{ flex: 1, backgroundColor: colors.slateSoft, borderRadius: 9, padding: 9 }}>
                <Text style={{ fontSize: 10, color: colors.muted }}>Chờ duyệt</Text>
                <Text style={{ fontSize: 14, fontWeight: '800' }}>{vnd(project.disbursement?.pending_amount || 0)}</Text>
              </View>
            </View>
            {project.disbursement?.is_disbursed ? (
              <Text style={{ fontSize: 11, color: colors.muted, marginBottom: 10, lineHeight: 16 }}>
                Ngày giải ngân: <Text style={{ fontWeight: '700', color: colors.text }}>{formatDateTime(project.disbursement.disbursed_at)}</Text>
                {'\n'}Người giải ngân: <Text style={{ fontWeight: '700', color: colors.text }}>{project.disbursement.disbursed_by_name || 'Quản trị viên'}</Text>
              </Text>
            ) : null}
            {project.can_request_payout ? (
              <>
                <Input
                  label="Số tiền yêu cầu (đ)"
                  value={payoutAmount}
                  onChangeText={(v) => setPayoutAmount(v.replace(/[^0-9]/g, ''))}
                  keyboardType="number-pad"
                />
                <Button title="Gửi yêu cầu giải ngân" onPress={requestPayout} loading={payoutBusy} />
              </>
            ) : (
              <View style={{ backgroundColor: colors.amberSoft, borderRadius: 9, padding: 9 }}>
                <Text style={{ fontSize: 11, color: colors.amber, lineHeight: 16 }}>
                  {project.disbursement?.pending_amount > 0
                    ? `Yêu cầu giải ngân ${vnd(project.disbursement.pending_amount)} đã được tạo tự động. Admin chỉ có thể duyệt từ ngày ${formatDate(project.disbursement.due_date)}.`
                    : project.disbursement?.block_reason || 'Chưa thể yêu cầu giải ngân.'}
                </Text>
              </View>
            )}
            <Text style={{ fontSize: 10, color: colors.soft, marginTop: 8 }}>
              Chỉ giải ngân trên tiền nhà tài trợ đã thanh toán thực tế, sau khi kết thúc thời gian thu tiền. Sau khi admin
              duyệt, dự án chuyển sang “Đã giải ngân”; bấm “Bắt đầu triển khai” khi sẵn sàng.
            </Text>
          </Card>

          <SectionHeader title="Lịch sử giải ngân" subtitle={`${project.payouts?.length || 0} giao dịch`} />
          {(project.payouts || []).length === 0 ? (
            <Card style={{ padding: 14 }}>
              <Text style={{ fontSize: 12, color: colors.muted }}>Chưa có yêu cầu giải ngân.</Text>
            </Card>
          ) : (
            project.payouts.map((p) => (
              <Card key={p.id} style={{ padding: 10, marginBottom: 6 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                  <View style={{ flex: 1 }}>
                    <Text style={{ fontSize: 12, fontWeight: '700' }}>{vnd(p.amount)} · {p.method}</Text>
                    <Text style={{ fontSize: 10, color: colors.muted }}>{formatDate(p.created_at)} · {p.gateway_ref}</Text>
                    {p.processed_at ? (
                      <Text style={{ fontSize: 10, color: colors.muted }}>
                        Xử lý bởi {p.processed_by_name || 'Quản trị viên'} · {formatDateTime(p.processed_at)}
                      </Text>
                    ) : null}
                  </View>
                  <Badge
                    label={transactionStatusVi[p.status] || p.status}
                    tone={p.status === 'success' ? 'emerald' : p.status === 'failed' ? 'red' : 'amber'}
                  />
                </View>
              </Card>
            ))
          )}

          <SectionHeader title="Nhà tài trợ" subtitle={`${pledges.length} khoản`} />
          {pledges.length === 0 ? (
            <Card style={{ padding: 14 }}>
              <Text style={{ fontSize: 12, color: colors.muted }}>Chưa có nhà tài trợ.</Text>
            </Card>
          ) : (
            pledges.slice(0, 30).map((p) => (
              <Card key={p.id} style={{ padding: 10, marginBottom: 6 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                  <View style={{ flex: 1 }}>
                    <Text style={{ fontSize: 12, fontWeight: '700' }}>{p.backer_name}</Text>
                    <Text style={{ fontSize: 10, color: colors.muted }}>
                      {vnd(p.amount)} · {formatDateTime(p.created_at)}
                      {p.reward_title ? ` · ${p.reward_title}` : ''}
                    </Text>
                  </View>
                  <Badge
                    label={pledgeStatusVi[p.status] || p.status}
                    tone={
                      p.status === 'paid'
                        ? 'emerald'
                        : p.status === 'payment_due'
                          ? 'amber'
                          : ['defaulted', 'failed'].includes(p.status)
                            ? 'red'
                            : 'indigo'
                    }
                  />
                </View>
              </Card>
            ))
          )}

          {canClose ? (
            <Card style={{ padding: 14, marginTop: 10 }}>
              <SectionHeader
                title="Kết thúc gây quỹ"
                subtitle={isSuccessReached ? `Đã đạt ngưỡng ${vnd(successTarget)}` : `Chưa đạt ngưỡng ${vnd(successTarget)}`}
              />
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginBottom: 8 }}>
                {(isSuccessReached
                  ? [
                      ['successful', 'Chốt thành công'],
                      ['canceled', 'Dừng'],
                    ]
                  : [
                      ['failed', 'Thất bại'],
                      ['canceled', 'Dừng'],
                    ]
                ).map(([key, label]) => (
                  <Pressable
                    key={key}
                    onPress={() => setCloseOutcome(key)}
                    style={{
                      borderWidth: 1,
                      borderColor: closeOutcome === key ? colors.red : colors.border,
                      backgroundColor: closeOutcome === key ? colors.redSoft : colors.white,
                      borderRadius: 9,
                      paddingHorizontal: 12,
                      paddingVertical: 7,
                      marginRight: 6,
                      marginBottom: 4,
                    }}
                  >
                    <Text style={{ fontSize: 11, fontWeight: '700', color: closeOutcome === key ? colors.red : '#475569' }}>{label}</Text>
                  </Pressable>
                ))}
              </View>
              <Button title="Kết thúc chiến dịch" variant="danger" loading={closeBusy} onPress={closeProject} />
              <Text style={{ fontSize: 10, color: colors.amber, marginTop: 6, lineHeight: 15 }}>
                {isSuccessReached
                  ? 'Chốt thành công sẽ chuyển dự án sang nhận tiền và gửi email thanh toán kèm mã QR cho nhà tài trợ (hạn 5 ngày).'
                  : 'Hệ thống tự xét khi hết thời gian gây quỹ. Nếu chưa đạt 150%, dự án thất bại và các cam kết được hủy.'}
              </Text>
            </Card>
          ) : null}
        </View>
      ) : null}
    </Screen>
  );
}
