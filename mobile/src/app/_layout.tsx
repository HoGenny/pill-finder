import { DarkTheme, DefaultTheme, Stack, ThemeProvider } from 'expo-router';

import { Colors } from '@/constants/theme';
import { useColorScheme } from '@/hooks/use-color-scheme';

export default function RootLayout() {
  const colorScheme = useColorScheme();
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
      </Stack>
    </ThemeProvider>
  );
}
