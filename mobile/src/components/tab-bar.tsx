import type { BottomTabBarProps } from 'expo-router/tabs';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Icon, type IconName } from '@/components/icon';
import { useTheme } from '@/hooks/use-theme';
import { findByPhoto } from '@/lib/photo';

const TABS: Record<string, { label: string; icon: IconName }> = {
  index: { label: '홈', icon: 'home' },
  cabinet: { label: '내 약통', icon: 'cabinet' },
  pharmacy: { label: '약국', icon: 'pin' },
  alerts: { label: '알림', icon: 'bell' },
};

export const TAB_BAR_HEIGHT = 64;

/** 시안의 떠 있는 하단 탭. 가운데 동그란 버튼은 화면이 아니라 촬영 동작이다. */
export function TabBar({ state, emitter, navigateToTab }: BottomTabBarProps) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();

  const tabs = state.routes.map((route, index) => {
    const tab = TABS[route.name];
    if (!tab) return null;
    const focused = state.index === index;
    const color = focused ? theme.accent : theme.textSecondary;
    return (
      <Pressable
        key={route.key}
        accessibilityRole="tab"
        accessibilityState={{ selected: focused }}
        accessibilityLabel={tab.label}
        onPress={() => {
          const event = emitter.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
          if (!focused && !event.defaultPrevented) navigateToTab(route.key);
        }}
        style={({ pressed }) => [styles.tab, { opacity: pressed ? 0.6 : 1 }]}>
        <Icon name={tab.icon} color={color} strokeWidth={focused ? 2 : 1.8} />
        {/* 탭 칸 폭이 정해져 있어 큰 글씨에서도 한 줄로 둔다 (iOS 기본 탭 바처럼 커지는 정도를 줄인다). */}
        <Text
          numberOfLines={1}
          maxFontSizeMultiplier={1.3}
          style={[styles.label, { color, fontWeight: focused ? 700 : 500 }]}>
          {tab.label}
        </Text>
      </Pressable>
    );
  });

  return (
    <View pointerEvents="box-none" style={[styles.wrap, { bottom: Math.max(insets.bottom, 16) }]}>
      <View style={[styles.bar, { backgroundColor: theme.backgroundElement, boxShadow: `0 8px 24px ${theme.shadow}` }]}>
        {tabs.slice(0, 2)}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="촬영"
          onPress={findByPhoto}
          style={({ pressed }) => [styles.camera, { backgroundColor: theme.accentFill, opacity: pressed ? 0.8 : 1 }]}>
          <Icon name="camera" size={24} color={theme.onAccent} strokeWidth={2} />
        </Pressable>
        {tabs.slice(2)}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    position: 'absolute',
    left: 16,
    right: 16,
    alignItems: 'center',
  },
  bar: {
    width: '100%',
    maxWidth: 480,
    height: TAB_BAR_HEIGHT,
    borderRadius: 24,
    paddingHorizontal: 6,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-around',
  },
  tab: {
    width: 60,
    height: 52,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
  },
  label: {
    fontSize: 11,
  },
  camera: {
    width: 52,
    height: 52,
    borderRadius: 26,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
