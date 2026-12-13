import * as AppleAuthentication from 'expo-apple-authentication';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Path } from 'react-native-svg';

import { Icon, type IconName } from '@/components/icon';
import { Notice } from '@/components/notice';
import { ThemedText } from '@/components/themed-text';
import { MaxContentWidth } from '@/constants/theme';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { useTheme } from '@/hooks/use-theme';
import { Cancelled, isAppleAvailable, signInWithApple, signInWithKakao, useAuth } from '@/lib/auth';

const BENEFITS: { icon: IconName; title: string; body: string }[] = [
  { icon: 'cabinet', title: '내 약통 백업', body: '기기를 바꾸거나 앱을 다시 설치해도 그대로 가져와요' },
  { icon: 'clock', title: '복약 알림도 함께', body: '알림 시간과 먹은 기록까지 이어서 써요' },
  { icon: 'shield', title: '로그인 없이도 괜찮아요', body: '찾기·약국·회수 알림은 지금처럼 쓸 수 있어요' },
];

/** 카카오 로그인 버튼의 말풍선 기호 (카카오 디자인 가이드: 검정 기호, 노란 바탕) */
function KakaoSymbol() {
  return (
    <Svg width={20} height={20} viewBox="0 0 24 24" accessible={false}>
      <Path
        fill="#000000"
        d="M12 3.5c-5.2 0-9.4 3.3-9.4 7.4 0 2.6 1.7 4.9 4.3 6.2l-1 3.8c-.1.3.3.6.6.4l4.5-3c.3 0 .7.1 1 .1 5.2 0 9.4-3.3 9.4-7.4S17.2 3.5 12 3.5z"
      />
    </Svg>
  );
}

export default function LoginScreen() {
  const theme = useTheme();
  const dark = useColorScheme() === 'dark';
  const insets = useSafeAreaInsets();
  const auth = useAuth();
  const [apple, setApple] = useState(false);
  const [busy, setBusy] = useState<'apple' | 'kakao' | null>(null);

  useEffect(() => {
    isAppleAvailable().then(setApple);
  }, []);

  // 로그인되면: 처음이면 가입 화면으로, 이미 가입했으면 닫는다.
  useEffect(() => {
    if (auth.status === 'needsSignup') router.replace('/signup');
    else if (auth.status === 'signedIn' && router.canGoBack()) router.back();
  }, [auth.status]);

  const ready = auth.status !== 'unconfigured';

  async function run(provider: 'apple' | 'kakao') {
    setBusy(provider);
    try {
      await (provider === 'apple' ? signInWithApple() : signInWithKakao());
    } catch (err) {
      if (!(err instanceof Cancelled)) {
        Alert.alert('로그인하지 못했어요', err instanceof Error ? err.message : '잠시 뒤에 다시 해 주세요.');
      }
    } finally {
      setBusy(null);
    }
  }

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
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="카카오 로그인"
          disabled={!ready || !!busy}
          onPress={() => run('kakao')}
          style={({ pressed }) => [styles.kakao, { opacity: !ready ? 0.4 : pressed || busy === 'kakao' ? 0.75 : 1 }]}>
          {busy === 'kakao' ? <ActivityIndicator color="#000000" /> : <KakaoSymbol />}
          <ThemedText style={styles.kakaoLabel}>카카오 로그인</ThemedText>
        </Pressable>

        {apple && (
          <View style={{ opacity: !ready || busy ? 0.4 : 1 }} pointerEvents={!ready || busy ? 'none' : 'auto'}>
            <AppleAuthentication.AppleAuthenticationButton
              buttonType={AppleAuthentication.AppleAuthenticationButtonType.CONTINUE}
              buttonStyle={
                dark
                  ? AppleAuthentication.AppleAuthenticationButtonStyle.WHITE
                  : AppleAuthentication.AppleAuthenticationButtonStyle.BLACK
              }
              cornerRadius={12}
              style={styles.apple}
              onPress={() => run('apple')}
            />
          </View>
        )}

        <Pressable accessibilityRole="button" onPress={() => router.back()} hitSlop={6} style={styles.later}>
          <ThemedText style={styles.laterLabel}>로그인 없이 둘러보기</ThemedText>
        </Pressable>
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
  kakao: {
    height: 56,
    borderRadius: 12,
    backgroundColor: '#FEE500',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  kakaoLabel: {
    fontSize: 16,
    fontWeight: 700,
    color: 'rgba(0, 0, 0, 0.85)',
  },
  apple: {
    height: 56,
    width: '100%',
  },
  later: {
    height: 44,
    marginTop: -6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  laterLabel: {
    fontSize: 14,
    fontWeight: 700,
    textDecorationLine: 'underline',
  },
});
