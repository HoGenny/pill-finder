import { DarkTheme, DefaultTheme, router, Stack, ThemeProvider, useRootNavigationState } from 'expo-router';
import { useEffect, useRef } from 'react';
import { AppState } from 'react-native';

import { LaunchOverlay } from '@/components/launch-overlay';
import { Colors } from '@/constants/theme';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { startAuth, useAuth } from '@/lib/auth';
import { useCabinet } from '@/lib/cabinet';
import { checkLocation } from '@/lib/location';
import { onboarding } from '@/lib/onboarding';
import { checkPermission, refreshSchedule, rescheduleAll, startNotifications } from '@/lib/notifications';
import { registerRecallTask } from '@/lib/recall-task';
import { checkRecalls, notifyNew } from '@/lib/recalls';
import { setAfterPull } from '@/lib/sync';

/** 앱을 켤 때·돌아올 때 화면 밖에서 돌리는 작업. 실패해도 앱은 계속 쓰고 기록만 남긴다 (처리 안 된 거부 경고 대신). */
function background(name: string, task: () => unknown) {
  const warn = (error: unknown) => console.warn(`${name} 실패`, error);
  try {
    Promise.resolve(task()).catch(warn);
  } catch (error) {
    warn(error);
  }
}

/** 처음 실행이고 로그인하지 않았으면 소개 화면을 띄운다. 이미 로그인한 기기(업데이트 등)는 본 것으로 친다. */
function useOnboarding() {
  const auth = useAuth();
  const navReady = !!useRootNavigationState()?.key;
  const checked = useRef(false);
  useEffect(() => {
    if (checked.current || !navReady || auth.status === 'loading') return;
    checked.current = true;
    background('onboarding', async () => {
      await onboarding.ready();
      if (onboarding.seen()) return;
      if (auth.status === 'signedIn' || auth.status === 'needsSignup') await onboarding.finish();
      else router.push('/onboarding');
    });
  }, [navReady, auth.status]);
}

export default function RootLayout() {
  const colorScheme = useColorScheme();
  useEffect(() => {
    background('startNotifications', startNotifications);
    background('checkLocation', checkLocation);
    // 다른 기기의 백업을 받아 오면 복약 알림을 다시 예약하고 회수 대상인지 맞춰 본다.
    setAfterPull(() => {
      background('rescheduleAll', rescheduleAll);
      background('notifyNew', notifyNew);
    });
    background('startAuth', startAuth);
    background('checkRecalls', checkRecalls);
    background('registerRecallTask', registerRecallTask);
    // 앱으로 돌아올 때마다 회수 목록 확인 (12시간에 한 번만 실제로 받는다).
    // 복약 알림도 다시 채운다: iOS 예약 한도로 며칠치만 잡혀 있고, 그사이 알림을 허용했을 수도 있다.
    // 해외에 도착해 시간대가 바뀌었으면 refreshSchedule이 1분 안이어도 바로 다시 맞춘다.
    // 설정 앱에서 알림을 끄거나 켰을 수 있어 권한도 다시 확인한다 (묻지는 않는다).
    const sub = AppState.addEventListener('change', (state) => {
      if (state !== 'active') return;
      background('checkRecalls', checkRecalls);
      background('checkPermission', checkPermission);
      background('refreshSchedule', refreshSchedule);
    });
    return () => sub.remove();
  }, []);
  // 약을 새로 등록하면 이미 받아 둔 회수 목록과 바로 맞춰 본다.
  const groups = useCabinet();
  useOnboarding();
  useEffect(() => {
    background('notifyNew', notifyNew);
  }, [groups]);
  const dark = colorScheme === 'dark';
  const base = dark ? DarkTheme : DefaultTheme;
  const colors = Colors[dark ? 'dark' : 'light'];
  // 내비게이션 기본 색(배경·머리글·강조)을 시안 색으로 맞춘다.
  const theme = {
    ...base,
    colors: {
      ...base.colors,
      primary: colors.accent,
      background: colors.background,
      card: colors.background,
      text: colors.text,
      border: colors.border,
    },
  };
  return (
    <ThemeProvider value={theme}>
      <Stack screenOptions={{ headerBackButtonDisplayMode: 'minimal', headerShadowVisible: false }}>
        <Stack.Screen name="(tabs)" options={{ headerShown: false, title: '홈' }} />
        <Stack.Screen name="result" options={{ title: '인식 결과' }} />
        <Stack.Screen name="pill/[id]" options={{ title: '약 정보' }} />
        <Stack.Screen name="settings" options={{ title: '설정' }} />
        <Stack.Screen name="bag" options={{ title: '약봉투 등록' }} />
        <Stack.Screen name="reminder/[groupId]" options={{ title: '복약 알림' }} />
        <Stack.Screen name="reminder-times" options={{ title: '복약 알림 시각 맞추기' }} />
        <Stack.Screen name="interaction" options={{ title: '같이 먹어도 될까?' }} />
        <Stack.Screen name="guide" options={{ title: '상황별 약 안내' }} />
        <Stack.Screen
          name="onboarding"
          options={{ headerShown: false, presentation: 'fullScreenModal', animation: 'fade', gestureEnabled: false }}
        />
        <Stack.Screen name="login" options={{ headerShown: false, presentation: 'modal', title: '로그인' }} />
        <Stack.Screen name="signup" options={{ title: '회원가입', gestureEnabled: false }} />
        <Stack.Screen name="terms/[doc]" options={{ title: '약관' }} />
        <Stack.Screen name="auth-callback" options={{ headerShown: false, animation: 'none' }} />
      </Stack>
      <LaunchOverlay />
    </ThemeProvider>
  );
}
