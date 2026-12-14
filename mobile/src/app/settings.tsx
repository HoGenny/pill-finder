import Constants from 'expo-constants';
import { Image } from 'expo-image';
import { router, type Href } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { ActivityIndicator, Alert, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { Icon } from '@/components/icon';
import { ThemedText } from '@/components/themed-text';
import { MaxContentWidth } from '@/constants/theme';
import { pills } from '@/data/pills';
import { useTheme } from '@/hooks/use-theme';
import {
  authErrorMessage,
  Cancelled,
  deleteAccount,
  signOut,
  updateNickname,
  useAuth,
  type AuthState,
} from '@/lib/auth';
import { clearLocalData } from '@/lib/local-data';
import { dayKey } from '@/lib/store';
import { syncNow, useSyncMeta } from '@/lib/sync';

function Group({ title, children }: { title: string; children: ReactNode }) {
  const theme = useTheme();
  return (
    <View style={[styles.group, { backgroundColor: theme.backgroundElement }]}>
      <ThemedText themeColor="textSecondary" style={styles.groupTitle}>
        {title}
      </ThemedText>
      {children}
    </View>
  );
}

function Row({
  label,
  value,
  href,
  onPress,
  last,
  danger,
  busy,
}: {
  label: string;
  value?: ReactNode;
  href?: Href;
  onPress?: () => void;
  last?: boolean;
  danger?: boolean;
  /** 하는 중이라 잠깐 누를 수 없음 */
  busy?: boolean;
}) {
  const theme = useTheme();
  const press = onPress ?? (href ? () => router.push(href) : undefined);
  return (
    <Pressable
      accessibilityRole={press ? 'button' : undefined}
      accessibilityState={press ? { disabled: !!busy, busy: !!busy } : undefined}
      disabled={!press || busy}
      onPress={press}
      style={({ pressed }) => [
        styles.row,
        !last && { borderBottomWidth: StyleSheet.hairlineWidth, borderColor: theme.border },
        { opacity: pressed ? 0.6 : 1 },
      ]}>
      <ThemedText style={[styles.rowLabel, danger && { color: theme.danger }]}>{label}</ThemedText>
      {typeof value === 'string' ? (
        <ThemedText themeColor="textSecondary" style={styles.rowValue}>
          {value}
        </ThemedText>
      ) : (
        value
      )}
      {press && <Icon name="chevron" size={16} color={theme.textSecondary} strokeWidth={2.2} />}
    </Pressable>
  );
}

/** "오늘 11:20", "12월 11일 08:00" */
function when(iso: string): string {
  const date = new Date(iso);
  const time = `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
  return dayKey(date) === dayKey(new Date()) ? `오늘 ${time}` : `${date.getMonth() + 1}월 ${date.getDate()}일 ${time}`;
}

/** 프로필 사진. 카카오 프로필 사진이 있으면 보여 주고, 없거나 못 받으면 사람 아이콘을 둔다. */
function Avatar({ auth }: { auth: AuthState }) {
  const theme = useTheme();
  // 어느 주소가 실패했는지 함께 저장해서, 주소가 바뀌면 다시 받아 본다.
  const [failed, setFailed] = useState<string | null>(null);
  // 가입을 마쳐 처리방침에 동의한 뒤에만 카카오 사진을 불러온다.
  const uri = auth.status === 'signedIn' ? auth.avatarUrl : null;
  return (
    <View style={[styles.avatar, { backgroundColor: theme.accentSoft }]}>
      {auth.status === 'loading' ? (
        <ActivityIndicator color={theme.accent} />
      ) : (
        <Icon name="person" size={26} color={theme.accent} />
      )}
      {uri && failed !== uri && (
        <Image
          source={{ uri }}
          style={[StyleSheet.absoluteFill, styles.avatarPhoto]}
          contentFit="cover"
          transition={150}
          accessible
          accessibilityLabel="프로필 사진"
          onError={() => setFailed(uri)}
        />
      )}
    </View>
  );
}

function ProfileCard({ auth }: { auth: AuthState }) {
  const theme = useTheme();
  let title = '로그인하기';
  let subtitle = '내 약통을 계정에 백업해요';
  let onPress: (() => void) | undefined = () => router.push('/login');
  if (auth.status === 'loading') {
    title = '로그인 정보를 불러오는 중';
    subtitle = '';
    onPress = undefined;
  } else if (auth.status === 'needsSignup') {
    title = '가입을 마무리해 주세요';
    subtitle = '닉네임과 동의만 남았어요';
    onPress = () => router.push('/signup');
  } else if (auth.status === 'signedIn') {
    title = auth.profile.nickname;
    subtitle = auth.user.email || (auth.provider === 'kakao' ? '카카오 계정' : 'Apple 계정');
    onPress =
      Platform.OS === 'ios'
        ? () =>
            Alert.prompt(
              '닉네임 바꾸기',
              undefined,
              [
                { text: '취소', style: 'cancel' },
                {
                  text: '저장',
                  onPress: (value?: string) => {
                    const name = value?.trim().slice(0, 20);
                    if (name)
                      updateNickname(name).catch(() => Alert.alert('저장하지 못했어요', '잠시 뒤에 다시 해 주세요.'));
                  },
                },
              ],
              'plain-text',
              auth.profile.nickname,
            )
        : undefined;
  }
  return (
    <Pressable
      accessibilityRole={onPress ? 'button' : undefined}
      disabled={!onPress}
      onPress={onPress}
      style={({ pressed }) => [
        styles.profile,
        { backgroundColor: theme.backgroundElement, opacity: pressed ? 0.7 : 1 },
      ]}>
      <Avatar auth={auth} />
      <View style={styles.profileText}>
        <ThemedText style={styles.profileName} numberOfLines={1}>
          {title}
        </ThemedText>
        {!!subtitle && (
          <ThemedText themeColor="textSecondary" style={styles.profileSub} numberOfLines={1}>
            {subtitle}
          </ThemedText>
        )}
      </View>
      {onPress && <Icon name="chevron" size={16} color={theme.textSecondary} strokeWidth={2.2} />}
    </Pressable>
  );
}

export default function SettingsScreen() {
  const theme = useTheme();
  const auth = useAuth();
  const sync = useSyncMeta();
  const [syncing, setSyncing] = useState(false);
  const signedIn = auth.status === 'signedIn';

  function confirmSignOut() {
    // 로그아웃은 이 기기만 하고, 기기의 내 약통·복약 알림은 지우지 않는다 (auth의 signOut).
    // 가입을 마치기 전이면 서버에 생긴 로그인 정보도 지운다.
    if (auth.status === 'needsSignup') {
      Alert.alert('가입을 그만둘까요?', '가입하지 않은 로그인 정보는 지워요. 내 약통은 이 기기에 그대로 남아 있어요.', [
        { text: '취소', style: 'cancel' },
        { text: '그만두기', onPress: () => signOut() },
      ]);
      return;
    }
    Alert.alert('이 기기에서 로그아웃할까요?', '내 약통과 복약 알림은 이 기기에 그대로 남아 있어요.', [
      { text: '취소', style: 'cancel' },
      { text: '로그아웃', onPress: () => signOut() },
    ]);
  }

  async function backupNow() {
    if (syncing) return;
    setSyncing(true);
    let done = false;
    try {
      done = await syncNow();
    } finally {
      setSyncing(false);
    }
    if (done) Alert.alert('백업했어요');
    else Alert.alert('백업하지 못했어요', '잠시 뒤 다시 해 주세요.');
  }

  function confirmClear() {
    const account = signedIn || auth.status === 'needsSignup';
    Alert.alert(
      '이 기기의 데이터를 지울까요?',
      account
        ? '이 기기에 저장된 내 약통·복약 알림·최근 기록을 지우고 로그아웃해요. 계정에 백업한 내용은 남아 있어서 다시 로그인하면 돌아와요.'
        : '이 기기에 저장된 내 약통·복약 알림·최근 기록이 모두 지워지고 되돌릴 수 없어요. 예약된 복약 알림도 모두 꺼져요.',
      [
        { text: '취소', style: 'cancel' },
        {
          text: '지우기',
          style: 'destructive',
          onPress: async () => {
            try {
              await clearLocalData();
              Alert.alert('이 기기의 데이터를 지웠어요');
            } catch {
              Alert.alert('다 지우지 못했어요', '잠시 뒤에 다시 해 주세요.');
            }
          },
        },
      ],
    );
  }

  function confirmDelete() {
    Alert.alert(
      '계정을 삭제할까요?',
      '계정과 계정에 백업한 내 약통·복약 알림이 모두 지워지고 되돌릴 수 없어요. 이 기기에 저장된 내용은 그대로 남아요.',
      [
        { text: '취소', style: 'cancel' },
        {
          text: '삭제',
          style: 'destructive',
          onPress: async () => {
            try {
              await deleteAccount();
              Alert.alert('계정을 삭제했어요');
            } catch (err) {
              if (err instanceof Cancelled) return;
              Alert.alert('삭제하지 못했어요', authErrorMessage(err));
            }
          },
        },
      ],
    );
  }

  return (
    <ScrollView
      style={{ backgroundColor: theme.background }}
      contentInsetAdjustmentBehavior="automatic"
      contentContainerStyle={styles.content}>
      <ProfileCard auth={auth} />

      <Group title="내 데이터">
        <Row label="저장 위치" value={signedIn ? '내 기기 + 계정' : '내 기기에만'} />
        {signedIn && (
          <Row
            label="마지막 백업"
            value={
              syncing ? (
                <ActivityIndicator color={theme.textSecondary} />
              ) : (
                <ThemedText themeColor="textSecondary" style={styles.rowValue}>
                  {sync.lastSyncAt ? `${when(sync.lastSyncAt)} · 지금 백업` : '지금 백업'}
                </ThemedText>
              )
            }
            onPress={backupNow}
            busy={syncing}
          />
        )}
        <Row label="이 기기의 데이터 지우기" onPress={confirmClear} danger last />
      </Group>

      <Group title="정보">
        <Row label="약 데이터" value={`식약처 ${pills.length.toLocaleString()}종`} />
        <Row label="이용약관" href={{ pathname: '/terms/[doc]', params: { doc: 'terms' } }} />
        <Row label="개인정보 처리방침" href={{ pathname: '/terms/[doc]', params: { doc: 'privacy' } }} />
        <Row label="데이터 출처" href={{ pathname: '/terms/[doc]', params: { doc: 'sources' } }} />
        <Row label="앱 버전" value={Constants.expoConfig?.version ?? '-'} last />
      </Group>

      <ThemedText themeColor="textSecondary" style={styles.notice}>
        알록의 결과는 참고용이에요. 약을 먹기 전에는 반드시 약사나 의사에게 확인하세요.
      </ThemedText>

      {(signedIn || auth.status === 'needsSignup') && (
        <View style={styles.accountActions}>
          <Pressable accessibilityRole="button" onPress={confirmSignOut} hitSlop={6} style={styles.textButton}>
            <ThemedText themeColor="textSecondary" style={styles.textButtonLabel}>
              로그아웃
            </ThemedText>
          </Pressable>
          <Pressable accessibilityRole="button" onPress={confirmDelete} hitSlop={6} style={styles.textButton}>
            <ThemedText style={[styles.textButtonLabel, { color: theme.danger }]}>계정 삭제</ThemedText>
          </Pressable>
        </View>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: {
    padding: 20,
    paddingTop: 12,
    gap: 10,
    width: '100%',
    maxWidth: MaxContentWidth,
    alignSelf: 'center',
  },
  profile: {
    // 큰 글씨에서 닉네임과 이메일이 두 줄을 넘으면 늘어난다. 기본 크기에서는 72 그대로.
    minHeight: 72,
    paddingVertical: 10,
    paddingLeft: 14,
    paddingRight: 16,
    borderRadius: 24,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  avatar: {
    width: 52,
    height: 52,
    borderRadius: 26,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  avatarPhoto: {
    borderRadius: 26,
  },
  profileText: {
    flex: 1,
    gap: 1,
  },
  profileName: {
    fontSize: 17,
    lineHeight: 24,
    fontWeight: 700,
  },
  profileSub: {
    fontSize: 13,
    lineHeight: 18,
  },
  group: {
    paddingTop: 12,
    paddingBottom: 4,
    paddingHorizontal: 16,
    borderRadius: 24,
  },
  groupTitle: {
    fontSize: 12.5,
    lineHeight: 20,
    fontWeight: 700,
  },
  row: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  rowLabel: {
    flex: 1,
    fontSize: 15,
  },
  rowValue: {
    fontSize: 14,
  },
  notice: {
    paddingHorizontal: 4,
    fontSize: 12.5,
    lineHeight: 18,
  },
  accountActions: {
    flexDirection: 'row',
    justifyContent: 'center',
    gap: 8,
  },
  textButton: {
    height: 44,
    paddingHorizontal: 16,
    justifyContent: 'center',
  },
  textButtonLabel: {
    fontSize: 15,
    fontWeight: 500,
  },
});
