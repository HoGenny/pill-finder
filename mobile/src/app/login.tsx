import { router } from 'expo-router';
import { useEffect } from 'react';
import { Platform, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Icon, type IconName } from '@/components/icon';
import { LoginButtons } from '@/components/login-buttons';
import { Notice } from '@/components/notice';
import { ThemedText } from '@/components/themed-text';
import { MaxContentWidth } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { useAuth } from '@/lib/auth';

const BENEFITS: { icon: IconName; title: string; body: string }[] = [
  { icon: 'cabinet', title: '내 약통 백업', body: '기기를 바꾸거나 앱을 다시 설치해도 그대로 가져와요' },
  { icon: 'clock', title: '복약 알림도 함께', body: '알림 시간과 먹은 기록까지 이어서 써요' },
  { icon: 'shield', title: '로그인 없이도 괜찮아요', body: '찾기·약국·회수 알림은 지금처럼 쓸 수 있어요' },
];

export default function LoginScreen() {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const auth = useAuth();
  // 로그인되면: 처음이면 가입 화면으로, 이미 가입했으면 닫는다.
  useEffect(() => {
    if (auth.status === 'needsSignup') router.replace('/signup');
    else if (auth.status === 'signedIn' && router.canGoBack()) router.back();
  }, [auth.status]);

  const ready = auth.status !== 'unconfigured';

  return (
    <View style={[styles.screen, { backgroundColor: theme.background }]}>
      <ScrollView
        contentContainerStyle={[styles.content, { paddingTop: Platform.OS === 'ios' ? 48 : insets.top + 48 }]}>
        <ThemedText style={styles.title}>{'로그인하고\n내 약통을 지켜요'}</ThemedText>
        <ThemedText themeColor="textSecondary" style={styles.subtitle}>
          계정에 백업해 두면 어느 기기에서든 이어서 쓸 수 있어요.
        </ThemedText>

        <View style={[styles.card, { backgroundColor: theme.backgroundElement }]}>
          {BENEFITS.map((item, i) => (
            <View
              key={item.title}
              style={[
                styles.benefit,
                i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderColor: theme.border },
              ]}>
              <View style={[styles.benefitIcon, { backgroundColor: theme.accentSoft }]}>
                <Icon name={item.icon} size={20} color={theme.accent} />
              </View>
              <View style={styles.benefitText}>
                <ThemedText style={styles.benefitTitle}>{item.title}</ThemedText>
                <ThemedText themeColor="textSecondary" style={styles.benefitBody}>
                  {item.body}
                </ThemedText>
              </View>
            </View>
          ))}
        </View>

        {!ready && (
          <Notice>
            로그인 기능을 준비하고 있어요. 지금은 내 약통이 이 기기에만 저장돼요. (개발자: mobile/.env에 Supabase 값을
            넣어 주세요)
          </Notice>
        )}
      </ScrollView>

      <View style={[styles.actions, { paddingBottom: insets.bottom + 12 }]}>
        <LoginButtons onSkip={() => router.back()} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
  },
  content: {
    paddingHorizontal: 24,
    paddingBottom: 24,
    gap: 12,
    width: '100%',
    maxWidth: MaxContentWidth,
    alignSelf: 'center',
  },
  title: {
    fontSize: 28,
    lineHeight: 36,
    fontWeight: 800,
    letterSpacing: -0.8,
    textAlign: 'center',
  },
  subtitle: {
    fontSize: 15,
    lineHeight: 23,
    textAlign: 'center',
    marginBottom: 16,
  },
  card: {
    borderRadius: 24,
    paddingHorizontal: 16,
  },
  benefit: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 14,
  },
  benefitIcon: {
    width: 40,
    height: 40,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  benefitText: {
    flex: 1,
    gap: 1,
  },
  benefitTitle: {
    fontSize: 15,
    lineHeight: 21,
    fontWeight: 700,
  },
  benefitBody: {
    fontSize: 13,
    lineHeight: 19,
  },
  actions: {
    paddingHorizontal: 24,
    gap: 10,
    width: '100%',
    maxWidth: MaxContentWidth,
    alignSelf: 'center',
  },
});
