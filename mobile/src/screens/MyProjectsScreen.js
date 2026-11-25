import { useCallback, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { api } from '../lib/api';
import { useApp } from '../context/AppContext';
import { daysLeft, vnd } from '../lib/format';
import { colors } from '../theme';
import {
  Badge,
  Button,
  Card,
  ErrorState,
  Loading,
  Screen,
  SectionHeader,
  StatusBadge,
} from '../components/ui';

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

function ProjectRow({ project, onOpen, onManage, role }) {
  return (
    <Card style={{ padding: 12, marginBottom: 8 }}>
      <View style={{ flexDirection: 'row', alignItems: 'flex-start' }}>
        <Text style={{ fontSize: 26, marginRight: 8 }}>{project.cover_emoji || '🌱'}</Text>
        <View style={{ flex: 1 }}>
          <Text style={{ fontWeight: '800', fontSize: 13 }} numberOfLines={2}>{project.title}</Text>
          <Text style={{ fontSize: 10, color: colors.muted, marginTop: 2 }}>
            {project.category_name || 'Dự án'} · {daysLeft(project.end_date)}
          </Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginTop: 5 }}>
            <StatusBadge status={project.status} />
            {role ? <Badge label={role} tone="indigo" style={{ marginLeft: 5 }} /> : null}
            <Badge label={vnd(project.current_amount)} tone="emerald" style={{ marginLeft: 5 }} />
          </View>
          {project.status === 'suspended' ? (
            <Text style={{ fontSize: 10, color: '#b45309', marginTop: 4 }}>
              Dự án tạm ngưng do tài khoản chủ dự án bị khóa.
            </Text>
          ) : null}
        </View>
      </View>
      <View style={{ flexDirection: 'row', marginTop: 8 }}>
        <Button title="Xem dự án" variant="ghost" onPress={onOpen} style={{ flex: 1, marginRight: 6 }} />
        <Button title="Quản lý" onPress={onManage} style={{ flex: 1 }} />
      </View>
    </Card>
  );
}

export default function MyProjectsScreen({ navigation }) {
  const { currentUser, refreshSession, toast } = useApp();
  const [data, setData] = useState({ owned: [], collaborating: [], invitations: [] });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  const [tab, setTab] = useState('in_progress');

  const load = useCallback(async () => {
    if (!currentUser) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError('');
    try {
      const res = await api.get('/me/projects');
      setData({
        owned: res?.owned || [],
        collaborating: res?.collaborating || [],
        invitations: res?.invitations || [],
      });
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [currentUser]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  const handleInvitation = async (projectId, action) => {
    setBusy(projectId);
    try {
      await api.post(`/me/invitations/${projectId}/${action}`);
      toast(action === 'accept' ? 'Đã chấp nhận lời mời cộng tác.' : 'Đã từ chối lời mời.', action === 'accept' ? 'success' : 'info');
      await Promise.allSettled([load(), refreshSession()]);
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setBusy('');
    }
  };

  if (!currentUser) {
    return (
      <Screen>
        <Card style={{ padding: 22, alignItems: 'center' }}>
          <Text style={{ fontSize: 42 }}>📁</Text>
          <Text style={{ fontSize: 19, fontWeight: '900', marginTop: 8 }}>Đăng nhập để quản lý dự án</Text>
          <Button title="Đăng nhập" onPress={() => navigation.navigate('Auth')} style={{ marginTop: 14, width: '100%' }} />
        </Card>
      </Screen>
    );
  }

  const trustScore = Number(currentUser.trust_score || 0);
  const needsTrust = currentUser.role !== 'admin' && trustScore < 90;
  const needsProjectTrust = currentUser.role !== 'admin' && trustScore < 100;
  const tabCounts = OWNER_TABS.reduce((acc, [key]) => {
    acc[key] =
      data.owned.filter((p) => ownerTabOf(p) === key).length +
      data.collaborating.filter((p) => ownerTabOf(p) === key).length;
    return acc;
  }, {});
  const ownedInTab = data.owned.filter((p) => ownerTabOf(p) === tab);
  const collaboratingInTab = data.collaborating.filter((p) => ownerTabOf(p) === tab);
  const totalProjects = data.owned.length + data.collaborating.length;

  return (
    <Screen>
      <SectionHeader
        title="Dự án của tôi"
        subtitle="Dự án sở hữu, cộng tác và lời mời"
        action={
          <Button
            title="+ Tạo dự án"
            disabled={needsProjectTrust}
            onPress={() => navigation.navigate('CreateProject')}
          />
        }
      />

      {loading ? <Loading text="Đang tải dự án…" /> : null}
      {!loading && error ? <ErrorState message={error} onRetry={load} /> : null}

      {!loading && !error && needsProjectTrust ? (
        <Card style={{ padding: 12, marginBottom: 8, backgroundColor: colors.amberSoft, borderColor: '#fde68a' }}>
          <Text style={{ fontSize: 12, color: '#92400e', lineHeight: 18 }}>
            ⛔ Bạn cần đủ <Text style={{ fontWeight: '900' }}>100 điểm tín nhiệm</Text> để tạo dự án (hiện tại:{' '}
            {trustScore} điểm). Điểm được cộng từ xác thực email (+60), hồ sơ (+15), KYC (+25) và thanh toán cam kết
            thành công (+0,5, tối đa 5 điểm/tháng).
          </Text>
        </Card>
      ) : null}

      {!loading && !error ? (
        <>
          {data.invitations.length > 0 ? (
            <>
              <SectionHeader title="Lời mời cộng tác" subtitle={`${data.invitations.length} lời mời đang chờ`} />
              {needsTrust ? (
                <Card style={{ padding: 12, marginBottom: 8, backgroundColor: colors.amberSoft, borderColor: '#fde68a' }}>
                  <Text style={{ fontSize: 12, color: '#92400e', lineHeight: 18 }}>
                    ⛔ Bạn cần tối thiểu <Text style={{ fontWeight: '900' }}>90 điểm tín nhiệm</Text> để chấp nhận lời
                    mời cộng tác (hiện tại: {trustScore} điểm). Bạn vẫn có thể từ chối lời mời.
                  </Text>
                </Card>
              ) : null}
              {data.invitations.map((inv) => (
                <Card key={inv.id} style={{ padding: 12, marginBottom: 8 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'flex-start' }}>
                    <Text style={{ fontSize: 24, marginRight: 8 }}>{inv.cover_emoji || '🤝'}</Text>
                    <View style={{ flex: 1 }}>
                      <Text style={{ fontWeight: '800', fontSize: 13 }}>{inv.title}</Text>
                      <Text style={{ fontSize: 10, color: colors.muted, marginTop: 2 }}>
                        {inv.owner_name} · {inv.category_name} · vai trò {inv.collab_role}
                      </Text>
                    </View>
                  </View>
                  <View style={{ flexDirection: 'row', marginTop: 8 }}>
                    <Button
                      title="Từ chối"
                      variant="ghost"
                      loading={busy === inv.id}
                      onPress={() => handleInvitation(inv.id, 'decline')}
                      style={{ flex: 1, marginRight: 6 }}
                    />
                    <Button
                      title="Chấp nhận"
                      loading={busy === inv.id}
                      disabled={needsTrust}
                      onPress={() => handleInvitation(inv.id, 'accept')}
                      style={{ flex: 1 }}
                    />
                  </View>
                </Card>
              ))}
            </>
          ) : null}

          {totalProjects > 0 ? (
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginBottom: 8 }}>
              {OWNER_TABS.map(([key, label]) => (
                <Pressable
                  key={key}
                  onPress={() => setTab(key)}
                  style={{
                    backgroundColor: tab === key ? '#1e293b' : colors.white,
                    borderRadius: 10,
                    paddingHorizontal: 10,
                    paddingVertical: 6,
                    marginRight: 6,
                    marginBottom: 6,
                  }}
                >
                  <Text style={{ fontSize: 11, fontWeight: '700', color: tab === key ? '#fff' : colors.muted }}>
                    {label} ({tabCounts[key] || 0})
                  </Text>
                </Pressable>
              ))}
            </View>
          ) : null}

          <SectionHeader title={`Dự án sở hữu · ${OWNER_TABS.find(([key]) => key === tab)?.[1]}`} subtitle={`${ownedInTab.length} dự án`} />
          {ownedInTab.length === 0 ? (
            <Card style={{ padding: 14, marginBottom: 8 }}>
              <Text style={{ fontSize: 12, color: colors.muted }}>Không có dự án ở mục này.</Text>
            </Card>
          ) : (
            ownedInTab.map((p) => (
              <ProjectRow
                key={p.id}
                project={p}
                role="Chủ dự án"
                onOpen={() => navigation.navigate('ProjectDetail', { id: p.id })}
                onManage={() => navigation.navigate('ManageProject', { id: p.id })}
              />
            ))
          )}

          <SectionHeader title="Dự án cộng tác" subtitle={`${collaboratingInTab.length} dự án`} />
          {collaboratingInTab.length === 0 ? (
            <Card style={{ padding: 14 }}>
              <Text style={{ fontSize: 12, color: colors.muted }}>Không có dự án cộng tác ở mục này.</Text>
            </Card>
          ) : (
            collaboratingInTab.map((p) => (
              <ProjectRow
                key={p.id}
                project={p}
                role={p.collab_role === 'editor' ? 'Biên tập' : p.collab_role === 'moderator' ? 'Quản trị nội dung' : p.collab_role}
                onOpen={() => navigation.navigate('ProjectDetail', { id: p.id })}
                onManage={() => navigation.navigate('ManageProject', { id: p.id })}
              />
            ))
          )}
        </>
      ) : null}
    </Screen>
  );
}
