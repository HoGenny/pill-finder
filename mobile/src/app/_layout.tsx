import { DarkTheme, DefaultTheme, Stack, ThemeProvider } from 'expo-router';

import { useColorScheme } from '@/hooks/use-color-scheme';

export default function RootLayout() {
  const colorScheme = useColorScheme();
  return (
    <ThemeProvider value={colorScheme === 'dark' ? DarkTheme : DefaultTheme}>
      <Stack screenOptions={{ headerBackButtonDisplayMode: 'minimal' }}>
        <Stack.Screen name="index" options={{ title: '알약 찾기' }} />
        <Stack.Screen name="result" options={{ title: '인식 결과' }} />
        <Stack.Screen name="pill/[id]" options={{ title: '약 정보' }} />
      </Stack>
    </ThemeProvider>
  );
}
