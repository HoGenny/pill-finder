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

// 두 로그인 버튼의 크기. Apple 공식 버튼은 글자·로고 크기를 버튼 높이에 비례해 스스로 정하므로
// (글자 크기를 바꾸려면 높이를 바꾼다), 카카오 버튼의 글자·기호도 높이에 같은 비율로 맞춘다.
// 비율은 높이 56에서 Apple 버튼이 그리는 글자·로고를 화면에서 재서 정했다.
const BUTTON_HEIGHT = 52;
const KAKAO_LABEL = BUTTON_HEIGHT * (21.5 / 56);
const KAKAO_SYMBOL = BUTTON_HEIGHT * (16.5 / 56);

const BENEFITS: { icon: IconName; title: string; body: string }[] = [
  { icon: 'cabinet', title: '내 약통 백업', body: '기기를 바꾸거나 앱을 다시 설치해도 그대로 가져와요' },
  { icon: 'clock', title: '복약 알림도 함께', body: '알림 시간과 먹은 기록까지 이어서 써요' },
  { icon: 'shield', title: '로그인 없이도 괜찮아요', body: '찾기·약국·회수 알림은 지금처럼 쓸 수 있어요' },
];

/**
 * 카카오 공식 말풍선 기호 (카카오 로그인 디자인 가이드 에셋 kakao_login_light.svg의 기호 부분).
 * Apple 버튼의 사과 로고와 높이를 맞춘다.
 */
function KakaoSymbol() {
  return (
    <Svg width={KAKAO_SYMBOL * (22 / 21)} height={KAKAO_SYMBOL} viewBox="13 14 22 21" accessible={false}>
      <Path
        fill="#000000"
        d="M24.0014 14C17.9241 14 13 18.0219 13 22.9825C13 26.1711 15.0368 28.9728 18.1057 30.5656L17.0681 34.5677C17.0295 34.6871 17.0598 34.8151 17.1424 34.9033C17.2029 34.9659 17.2855 35 17.3653 35C17.4341 35 17.5029 34.9772 17.5607 34.9289L22.0196 31.8171C22.661 31.911 23.3215 31.9622 23.9986 31.9622C30.0732 31.9622 35 27.9403 35 22.9797C35 18.0191 30.0759 14 24.0014 14Z"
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
          accessibilityLabel="카카오로 계속하기"
          disabled={!ready || !!busy}
          onPress={() => run('kakao')}
          style={({ pressed }) => [styles.kakao, { opacity: !ready ? 0.4 : pressed || busy === 'kakao' ? 0.75 : 1 }]}>
          {busy === 'kakao' ? <ActivityIndicator color="#000000" /> : <KakaoSymbol />}
          <ThemedText style={styles.kakaoLabel}>카카오로 계속하기</ThemedText>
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
    height: BUTTON_HEIGHT,
    borderRadius: 12,
    backgroundColor: '#FEE500',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
  },
  kakaoLabel: {
    fontSize: KAKAO_LABEL,
    lineHeight: KAKAO_LABEL * 1.3,
    fontWeight: 600,
    color: 'rgba(0, 0, 0, 0.85)',
  },
  apple: {
    height: BUTTON_HEIGHT,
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
