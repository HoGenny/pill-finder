import type { ReactNode } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { TAB_BAR_HEIGHT } from '@/components/tab-bar';
import { ThemedText } from '@/components/themed-text';
import { MaxContentWidth } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

type Props = {
  /** 제목 위의 작은 파란 글씨. */
  eyebrow?: string;
  title?: string;
  /** 제목 대신 둘 로고 (홈). */
  logo?: ReactNode;
  /** 제목 오른쪽에 둘 버튼. */
  action?: ReactNode;
  children: ReactNode;
};

/** 탭 화면 공통 틀: 시안처럼 머리글을 본문 안에 두고, 떠 있는 탭 바만큼 아래를 비운다. */
export function TabScreen({ eyebrow, title, logo, action, children }: Props) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <ScrollView
      style={{ backgroundColor: theme.background }}
      contentContainerStyle={[
        styles.content,
        { paddingTop: insets.top + 12, paddingBottom: Math.max(insets.bottom, 16) + TAB_BAR_HEIGHT + 24 },
      ]}>
      <View style={[styles.header, logo ? styles.logoHeader : null]}>
        {logo ?? (
          <View style={styles.titles}>
            {eyebrow ? <ThemedText style={[styles.eyebrow, { color: theme.accent }]}>{eyebrow}</ThemedText> : null}
            <ThemedText accessibilityRole="header" style={styles.title}>
              {title}
            </ThemedText>
          </View>
        )}
        {action}
      </View>
      {children}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: {
    paddingHorizontal: 20,
    gap: 12,
    width: '100%',
    maxWidth: MaxContentWidth,
    alignSelf: 'center',
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-end',
    paddingHorizontal: 4,
    paddingBottom: 2,
  },
  logoHeader: {
    alignItems: 'center',
    paddingLeft: 6,
    paddingBottom: 6,
  },
  titles: {
    gap: 2,
  },
  eyebrow: {
    fontSize: 14,
    lineHeight: 20,
    fontWeight: 700,
  },
  title: {
    fontSize: 28,
    lineHeight: 36,
    fontWeight: 800,
    letterSpacing: -0.8,
  },
});
