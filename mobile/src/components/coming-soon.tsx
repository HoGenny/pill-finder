import { StyleSheet, View } from 'react-native';

import { Icon, type IconName } from '@/components/icon';
import { ThemedText } from '@/components/themed-text';
import { useTheme } from '@/hooks/use-theme';

/** 아직 만들지 않은 탭에 넣는 안내 카드. 무엇이 들어올지 미리 알려 준다. */
export function ComingSoon({ icon, title, items }: { icon: IconName; title: string; items: string[] }) {
  const theme = useTheme();
  return (
    <View style={[styles.card, { backgroundColor: theme.backgroundElement }]}>
      <View style={[styles.icon, { backgroundColor: theme.accentSoft }]}>
        <Icon name={icon} size={26} color={theme.accent} />
      </View>
      <ThemedText style={styles.title}>{title}</ThemedText>
      <View style={styles.list}>
        {items.map((item) => (
          <ThemedText key={item} themeColor="textSecondary" style={styles.item}>
            · {item}
          </ThemedText>
        ))}
      </View>
      <View style={[styles.badge, { backgroundColor: theme.background }]}>
        <ThemedText themeColor="textSecondary" style={styles.badgeText}>
          준비 중이에요
        </ThemedText>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    padding: 20,
    borderRadius: 24,
    gap: 12,
    alignItems: 'flex-start',
  },
  icon: {
    width: 48,
    height: 48,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: {
    fontSize: 17,
    lineHeight: 24,
    fontWeight: 700,
  },
  list: {
    gap: 4,
  },
  item: {
    fontSize: 14,
    lineHeight: 20,
  },
  badge: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 10,
  },
  badgeText: {
    fontSize: 12,
    lineHeight: 17,
    fontWeight: 700,
  },
});
