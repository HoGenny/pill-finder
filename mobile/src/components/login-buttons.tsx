import { SymbolView } from 'expo-symbols';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, StyleSheet, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';

import { ThemedText } from '@/components/themed-text';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { Cancelled, isAppleAvailable, signInWithApple, signInWithKakao, useAuth } from '@/lib/auth';

// 두 로그인 버튼은 높이·글자·로고 크기를 똑같이 쓴다.
// Apple 공식 버튼(AppleAuthenticationButton)은 글자 크기를 높이에 맞춰 스스로 정해 카카오 버튼과 맞출 수 없어서,
// Apple 가이드(Sign in with Apple의 사용자 정의 버튼)에 따라 검정 바탕 + 시스템 Apple 로고 + 시스템 글꼴로 직접 그린다.
const HEIGHT = 52;
const LABEL = 17;
const LOGO = 17;

/**
 * 카카오 공식 말풍선 기호 (카카오 로그인 디자인 가이드 에셋 kakao_login_light.svg의 기호 부분).
 */
function KakaoSymbol() {
  return (
    <Svg width={LOGO * (22 / 21)} height={LOGO} viewBox="13 14 22 21" accessible={false}>
      <Path
        fill="#000000"
        d="M24.0014 14C17.9241 14 13 18.0219 13 22.9825C13 26.1711 15.0368 28.9728 18.1057 30.5656L17.0681 34.5677C17.0295 34.6871 17.0598 34.8151 17.1424 34.9033C17.2029 34.9659 17.2855 35 17.3653 35C17.4341 35 17.5029 34.9772 17.5607 34.9289L22.0196 31.8171C22.661 31.911 23.3215 31.9622 23.9986 31.9622C30.0732 31.9622 35 27.9403 35 22.9797C35 18.0191 30.0759 14 24.0014 14Z"
      />
    </Svg>
  );
}

type Props = {
  /** "로그인 없이 둘러보기"를 누르면 */
  onSkip: () => void;
};

/** 카카오·Apple 로그인 버튼과 "로그인 없이 둘러보기". 로그인 뒤 어디로 갈지는 쓰는 화면이 auth 상태를 보고 정한다. */
export function LoginButtons({ onSkip }: Props) {
  const dark = useColorScheme() === 'dark';
  const auth = useAuth();
  const [apple, setApple] = useState(false);
  const [busy, setBusy] = useState<'apple' | 'kakao' | null>(null);

  useEffect(() => {
    isAppleAvailable().then(setApple);
  }, []);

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

  const opacity = (provider: 'apple' | 'kakao', pressed: boolean) =>
    !ready || (busy && busy !== provider) ? 0.4 : pressed || busy === provider ? 0.75 : 1;
  // Apple 버튼: 라이트 모드는 검정 바탕·흰 글자, 다크 모드는 흰 바탕·검정 글자 (Apple 가이드)
  const appleInk = dark ? '#000000' : '#FFFFFF';

  return (
    <View style={styles.actions}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="카카오로 계속하기"
        disabled={!ready || !!busy}
        onPress={() => run('kakao')}
        style={({ pressed }) => [styles.button, styles.kakao, { opacity: opacity('kakao', pressed) }]}>
        {busy === 'kakao' ? <ActivityIndicator color="#000000" /> : <KakaoSymbol />}
        <ThemedText style={[styles.label, styles.kakaoLabel]}>카카오로 계속하기</ThemedText>
      </Pressable>

      {apple && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Apple로 계속하기"
          disabled={!ready || !!busy}
          onPress={() => run('apple')}
          style={({ pressed }) => [
            styles.button,
            { backgroundColor: dark ? '#FFFFFF' : '#000000', opacity: opacity('apple', pressed) },
          ]}>
          {busy === 'apple' ? (
            <ActivityIndicator color={appleInk} />
          ) : (
            <SymbolView
              name="apple.logo"
              size={LOGO + 1}
              tintColor={appleInk}
              weight="medium"
              style={styles.appleLogo}
            />
          )}
          <ThemedText style={[styles.label, { color: appleInk }]}>Apple로 계속하기</ThemedText>
        </Pressable>
      )}

      <Pressable accessibilityRole="button" onPress={onSkip} hitSlop={6} style={styles.later}>
        <ThemedText style={styles.laterLabel}>로그인 없이 둘러보기</ThemedText>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  actions: {
    gap: 10,
  },
  button: {
    height: HEIGHT,
    borderRadius: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
  },
  kakao: {
    backgroundColor: '#FEE500',
  },
  label: {
    fontSize: LABEL,
    lineHeight: LABEL * 1.3,
    fontWeight: 600,
  },
  kakaoLabel: {
    color: 'rgba(0, 0, 0, 0.85)',
  },
  // 시스템 기호는 틀 안에 여백이 있어, 로고와 글자 사이가 카카오 버튼과 같아 보이게 오른쪽 여백을 줄인다.
  appleLogo: {
    width: LOGO + 1,
    height: LOGO + 1,
    marginRight: -3,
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
