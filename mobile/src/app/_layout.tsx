import { DarkTheme, DefaultTheme, Stack, ThemeProvider } from 'expo-router';
import { useEffect } from 'react';
import { AppState } from 'react-native';

import { Colors } from '@/constants/theme';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { useCabinet } from '@/lib/cabinet';
import { checkLocation } from '@/lib/location';
import { startNotifications } from '@/lib/notifications';
import { registerRecallTask } from '@/lib/recall-task';
import { checkRecalls, notifyNew } from '@/lib/recalls';

export default function RootLayout() {
  const colorScheme = useColorScheme();
  useEffect(() => {
    startNotifications();
    checkLocation();
    checkRecalls();
    registerRecallTask();
    // 앱으로 돌아올 때마다 회수 목록 확인 (12시간에 한 번만 실제로 받는다)
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') checkRecalls();
    });
    return () => sub.remove();
  }, []);
  // 약을 새로 등록하면 이미 받아 둔 회수 목록과 바로 맞춰 본다.
  const groups = useCabinet();
  useEffect(() => {
    notifyNew();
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
        <Stack.Screen name="interaction" options={{ title: '같이 먹어도 될까?' }} />
      </Stack>
    </ThemeProvider>
  );
}
