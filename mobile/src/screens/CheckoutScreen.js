import { useCallback, useEffect, useMemo, useState } from 'react';
import { Linking, Pressable, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { api } from '../lib/api';
import { useApp } from '../context/AppContext';
import { daysLeft, formatDate, percent, pledgeStatusVi, vnd } from '../lib/format';
import { colors } from '../theme';
import {
  AIBox,
  Badge,
  Button,
  Card,
  ErrorState,
  Input,
  Loading,
  ProjectCover,
  Screen,
  StatusBadge,
} from '../components/ui';

const MIN_AMOUNT = 10000;
const QUICK_AMOUNTS = [100000, 200000, 500000, 2000000];

const STEPS = [
  [1, '1. Chọn mức'],
  [2, '2. Cam kết'],
  [3, '3. Hoàn tất'],
];

export default function CheckoutScreen({ navigation, route }) {
  const { id, rewardId } = route.params;
  const { currentUser, toast } = useApp();
  const [project, setProject] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [amount, setAmount] = useState(String(MIN_AMOUNT));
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
    if (!project || !rewardId) return null;
    return (project.rewards || []).find((r) => r.id === rewardId) || null;
  }, [project, rewardId]);

  useEffect(() => {
    if (preset) setAmount(String(Number(preset.min_amount)));
  }, [preset]);

  const minAmount = preset ? Number(preset.min_amount) : MIN_AMOUNT;
  const amountNumber = Number(amount) || 0;
  const validAmount = amountNumber >= minAmount;

  if (loading) return <Screen><Loading text="Đang chuẩn bị trang cam kết…" /></Screen>;
  if (loadError) return <Screen><ErrorState message={loadError} onRetry={load} /></Screen>;
  if (!project) return null;

  const successTarget = Number(
    project.success_target_amount || Math.round(Number(project.goal_amount) * 1.5),
  );
  const myPledge = project.my_pledge;
  const soldOut = preset && preset.remaining <= 0;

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

  const openPayment = (url) => {
    if (!url) return;
    Linking.openURL(url).catch(() => setError('Không mở được cổng thanh toán VNPay.'));
  };

  return (
    <Screen>
      <Card style={{ padding: 12, marginBottom: 12 }}>
        <View style={{ flexDirection: 'row' }}>
          <ProjectCover project={project} height={70} style={{ width: 100, marginRight: 10 }} />
          <View style={{ flex: 1 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap' }}>
              <StatusBadge status={project.status} />
              <Text style={{ fontSize: 10, color: colors.muted, marginLeft: 6 }}>{daysLeft(project.end_date)}</Text>
            </View>
            <Text style={{ fontWeight: '800', fontSize: 13, marginTop: 4 }} numberOfLines={2}>{project.title}</Text>
            <Text style={{ fontSize: 10, color: colors.muted, marginTop: 2 }}>
              {percent(project)}% · {vnd(project.committed_amount ?? project.current_amount)} / {vnd(project.goal_amount)}
            </Text>
            <Text style={{ fontSize: 10, color: colors.muted, marginTop: 1 }}>
              Ngưỡng thành công {vnd(successTarget)} (150%)
            </Text>
          </View>
        </View>
      </Card>

      <Card style={{ padding: 14 }}>
        <Text style={{ fontSize: 19, fontWeight: '900' }}>Cam kết tài trợ</Text>
        <View style={{ flexDirection: 'row', marginTop: 10, marginBottom: 12 }}>
          {STEPS.map(([n, label]) => (
            <View
              key={n}
              style={{
                flex: 1,
                backgroundColor: step === n ? '#1e293b' : colors.slateSoft,
                borderRadius: 8,
                paddingVertical: 5,
                marginRight: n < 3 ? 4 : 0,
              }}
            >
              <Text style={{ textAlign: 'center', fontSize: 10, fontWeight: '700', color: step === n ? '#fff' : colors.muted }}>
                {label}
              </Text>
            </View>
          ))}
        </View>

        {!project.can_pledge ? (
          <View style={{ backgroundColor: colors.amberSoft, borderRadius: 10, padding: 10, marginBottom: 10 }}>
            <Text style={{ fontSize: 12, color: colors.amber, lineHeight: 18 }}>⛔ {blockedMessage}</Text>
            {myPledge ? (
              <Text style={{ fontSize: 11, color: '#92400e', marginTop: 4 }}>
                Cam kết hiện tại: {vnd(myPledge.amount)} · {pledgeStatusVi[myPledge.status] || myPledge.status}
              </Text>
            ) : null}
            {myPledge?.status === 'payment_due' && myPledge.payment_url ? (
              <>
                <Text style={{ fontSize: 11, color: '#92400e', marginTop: 2 }}>
                  Hạn thanh toán: {formatDate(myPledge.payment_due_at || project.payment?.deadline)}
                </Text>
                <Button
                  title="Thanh toán qua VNPay"
                  onPress={() => openPayment(myPledge.payment_url)}
                  style={{ marginTop: 8 }}
                />
              </>
            ) : null}
            <Button
              title="Về trang dự án"
              variant="ghost"
              onPress={() => navigation.goBack()}
              style={{ marginTop: 8 }}
            />
          </View>
        ) : null}

        {error ? (
          <View style={{ backgroundColor: colors.redSoft, borderRadius: 10, padding: 10, marginBottom: 10 }}>
            <Text style={{ fontSize: 12, color: '#991b1b' }}>{error}</Text>
          </View>
        ) : null}

        {step === 1 ? (
          <View>
            <Input
              label="Số tiền cam kết (đ)"
              value={amount}
              onChangeText={(v) => setAmount(v.replace(/[^0-9]/g, ''))}
              keyboardType="number-pad"
              hint={`Tối thiểu ${vnd(minAmount)}`}
            />
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginBottom: 8 }}>
              {QUICK_AMOUNTS.filter((m) => m >= minAmount).map((m) => (
                <Pressable
                  key={m}
                  onPress={() => setAmount(String(m))}
                  style={{
                    borderWidth: 1,
                    borderColor: amountNumber === m ? colors.primary : colors.border,
                    backgroundColor: amountNumber === m ? colors.primaryPale : colors.white,
                    borderRadius: 99,
                    paddingHorizontal: 11,
                    paddingVertical: 6,
                    marginRight: 6,
                    marginBottom: 6,
                  }}
                >
                  <Text style={{ fontSize: 11, fontWeight: '700', color: amountNumber === m ? colors.primaryDark : '#475569' }}>
                    {vnd(m)}
                  </Text>
                </Pressable>
              ))}
            </View>

            {preset ? (
              <View style={{ borderWidth: 1, borderColor: colors.primarySoft, backgroundColor: colors.primaryPale, borderRadius: 10, padding: 10 }}>
                <Text style={{ fontWeight: '800', fontSize: 13 }}>Gói đã chọn: {preset.title}</Text>
                <Text style={{ fontSize: 11, color: colors.muted, marginTop: 2 }}>
                  Tối thiểu {vnd(preset.min_amount)} · còn {preset.remaining} suất
                </Text>
                {preset.description ? (
                  <Text style={{ fontSize: 11, color: colors.muted, marginTop: 2 }}>{preset.description}</Text>
                ) : null}
                <Pressable onPress={() => navigation.goBack()} style={{ marginTop: 5 }}>
                  <Text style={{ fontSize: 11, color: colors.primary, fontWeight: '700' }}>Đổi gói khác</Text>
                </Pressable>
              </View>
            ) : (
              <View style={{ backgroundColor: colors.slateSoft, borderRadius: 10, padding: 10 }}>
                <Text style={{ fontSize: 12, color: colors.muted }}>Bạn đang cam kết tự do, không kèm quà tri ân.</Text>
              </View>
            )}

            <Pressable
              onPress={() => setAnonymous((v) => !v)}
              style={{ flexDirection: 'row', alignItems: 'center', marginTop: 12 }}
            >
              <Ionicons name={anonymous ? 'checkbox' : 'square-outline'} size={20} color={anonymous ? colors.primary : colors.soft} />
              <Text style={{ fontSize: 12, color: '#334155', marginLeft: 6, flex: 1 }}>
                Cam kết ẩn danh (tên không hiển thị công khai)
              </Text>
            </Pressable>

            <AIBox variant="info" title="CHƯA CẦN THANH TOÁN">
              <Text style={{ fontSize: 12, color: '#334155', lineHeight: 18 }}>
                Cam kết chỉ được thanh toán khi dự án đạt ngưỡng 150% mục tiêu vào cuối thời gian gây quỹ hoặc chủ dự
                án đóng sớm khi đã đủ ngưỡng.
              </Text>
            </AIBox>

            <Button
              title="Tiếp tục xem cam kết"
              onPress={goToCommitment}
              disabled={!project.can_pledge}
              style={{ marginTop: 12 }}
            />
          </View>
        ) : null}

        {step === 2 ? (
          <View>
            <View style={{ backgroundColor: colors.slateSoft, borderRadius: 10, padding: 10, marginBottom: 10 }}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 3 }}>
                <Text style={{ fontSize: 12, color: colors.muted }}>Số tiền cam kết</Text>
                <Text style={{ fontSize: 12, fontWeight: '800' }}>{vnd(amountNumber)}</Text>
              </View>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 3 }}>
                <Text style={{ fontSize: 12, color: colors.muted }}>Dự án</Text>
                <Text style={{ fontSize: 12, fontWeight: '700', flex: 1, textAlign: 'right', marginLeft: 10 }}>{project.title}</Text>
              </View>
              {project.project_code ? (
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 3 }}>
                  <Text style={{ fontSize: 12, color: colors.muted }}>Mã dự án</Text>
                  <Text style={{ fontSize: 12, fontWeight: '700' }}>{project.project_code}</Text>
                </View>
              ) : null}
              {preset ? (
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 3 }}>
                  <Text style={{ fontSize: 12, color: colors.muted }}>Gói tri ân</Text>
                  <Text style={{ fontSize: 12, fontWeight: '700' }}>{preset.title}</Text>
                </View>
              ) : null}
              <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                <Text style={{ fontSize: 12, color: colors.muted }}>Ẩn danh</Text>
                <Text style={{ fontSize: 12, fontWeight: '700' }}>{anonymous ? 'Có' : 'Không'}</Text>
              </View>
            </View>

            <View style={{ borderWidth: 1, borderColor: colors.primarySoft, backgroundColor: colors.primaryPale, borderRadius: 10, padding: 12, marginBottom: 10 }}>
              <Text style={{ fontSize: 14, fontWeight: '900', color: colors.primaryDark, marginBottom: 6 }}>
                Bản cam kết tài trợ
              </Text>
              {[
                `Tôi cam kết tài trợ ${vnd(amountNumber)} cho dự án “${project.title}”${project.project_code ? ` (mã ${project.project_code})` : ''}.`,
                `Cam kết này chưa phát sinh thanh toán. Tôi chỉ thanh toán khi dự án thành công — tổng cam kết đạt tối thiểu 150% mục tiêu (${vnd(successTarget)}).`,
                'Khi dự án thành công, tôi nhận email kèm mã QR/liên kết thanh toán và có 5 ngày để thanh toán.',
                'Hệ thống nhắc sau 2 ngày. Quá hạn tôi bị trừ 10 điểm tín nhiệm; dưới 50 điểm tài khoản bị khóa.',
                'Mỗi nhà tài trợ chỉ cam kết một lần cho mỗi dự án. Cam kết không thể sửa hoặc hủy sau khi xác nhận.',
                'Nếu dự án thất bại, cam kết được hủy tự động và tôi không phải thanh toán.',
              ].map((line, index) => (
                <View key={index} style={{ flexDirection: 'row', marginBottom: 5 }}>
                  <Text style={{ fontSize: 11, color: colors.primaryDark, fontWeight: '700', width: 16 }}>{index + 1}.</Text>
                  <Text style={{ fontSize: 11, color: '#334155', lineHeight: 17, flex: 1 }}>{line}</Text>
                </View>
              ))}
            </View>

            <Pressable
              onPress={() => setAccepted((v) => !v)}
              style={{
                flexDirection: 'row',
                alignItems: 'flex-start',
                borderWidth: 1,
                borderColor: accepted ? colors.primary : colors.border,
                backgroundColor: accepted ? colors.primaryPale : colors.white,
                borderRadius: 10,
                padding: 10,
                marginBottom: 10,
              }}
            >
              <Ionicons
                name={accepted ? 'checkbox' : 'square-outline'}
                size={20}
                color={accepted ? colors.primary : colors.soft}
                style={{ marginRight: 8 }}
              />
              <Text style={{ fontSize: 12, color: '#334155', flex: 1 }}>
                Tôi đã đọc, hiểu và đồng ý với bản cam kết tài trợ ở trên.
              </Text>
            </Pressable>

            <View style={{ flexDirection: 'row' }}>
              <Button
                title="Quay lại"
                variant="ghost"
                disabled={busy}
                onPress={() => {
                  setStep(1);
                  setError('');
                }}
                style={{ flex: 1, marginRight: 6 }}
              />
              <Button
                title={busy ? 'Đang ghi nhận…' : 'Xác nhận cam kết'}
                onPress={commit}
                loading={busy}
                disabled={!accepted || !project.can_pledge}
                style={{ flex: 1 }}
              />
            </View>
          </View>
        ) : null}

        {step === 3 ? (
          <View style={{ alignItems: 'center' }}>
            <Text style={{ fontSize: 46 }}>🤝</Text>
            <Text style={{ fontSize: 19, fontWeight: '900', color: colors.primaryDark, marginTop: 6 }}>
              Đã ghi nhận cam kết
            </Text>
            <Text style={{ fontSize: 12, color: colors.muted, textAlign: 'center', marginTop: 4, lineHeight: 18 }}>
              Cảm ơn bạn đã đồng hành cùng dự án. Bạn chưa cần thanh toán ở bước này.
            </Text>

            <View style={{ backgroundColor: colors.slateSoft, borderRadius: 10, padding: 10, marginTop: 12, width: '100%' }}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 4 }}>
                <Text style={{ fontSize: 12, color: colors.muted }}>Dự án</Text>
                <Text style={{ fontSize: 12, fontWeight: '700', flex: 1, textAlign: 'right', marginLeft: 10 }}>{project.title}</Text>
              </View>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 4 }}>
                <Text style={{ fontSize: 12, color: colors.muted }}>Mã dự án</Text>
                <Text style={{ fontSize: 12, fontWeight: '700' }}>{project.project_code || result?.project?.project_code || '—'}</Text>
              </View>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 4 }}>
                <Text style={{ fontSize: 12, color: colors.muted }}>Số tiền cam kết</Text>
                <Text style={{ fontSize: 12, fontWeight: '800' }}>{vnd(result?.pledge?.amount || amountNumber)}</Text>
              </View>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                <Text style={{ fontSize: 12, color: colors.muted }}>Trạng thái</Text>
                <Badge label={pledgeStatusVi[result?.pledge?.status] || 'Đã cam kết'} tone="indigo" />
              </View>
            </View>

            <AIBox variant="info" title="KHI DỰ ÁN THÀNH CÔNG">
              <Text style={{ fontSize: 12, color: '#334155', lineHeight: 18 }}>
                Bạn sẽ nhận email kèm mã QR/liên kết thanh toán trong 5 ngày. Nếu dự án không thành công, cam kết tự động
                được hủy và bạn không phải thanh toán.
              </Text>
            </AIBox>

            <Button title="Về trang dự án" onPress={() => navigation.goBack()} style={{ marginTop: 12, width: '100%' }} />
          </View>
        ) : null}
      </Card>
    </Screen>
  );
}
