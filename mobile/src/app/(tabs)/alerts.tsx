import { StyleSheet, View } from 'react-native';

import { Icon, type IconName } from '@/components/icon';
import { TabScreen } from '@/components/tab-screen';
import { ThemedText } from '@/components/themed-text';
import { TodayCard } from '@/components/today-card';
import { useTheme } from '@/hooks/use-theme';
import { useHistory, type HistoryItem } from '@/lib/history';
import { dayKey } from '@/lib/store';

const ICONS: Record<HistoryItem['kind'], IconName> = {
  registered: 'receipt',
  reminder: 'clock',
  taken: 'check',
  notified: 'bell',
};

/** "오늘 08:00", "어제 21:10", "12월 11일 08:00" */
function when(iso: string): string {
  const date = new Date(iso);
  const time = `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
  const today = new Date();
  const yesterday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1);
  const day = dayKey(date);
  if (day === dayKey(today)) return `오늘 ${time}`;
  if (day === dayKey(yesterday)) return `어제 ${time}`;
  return `${date.getMonth() + 1}월 ${date.getDate()}일 ${time}`;
}

export default function AlertsScreen() {
  const theme = useTheme();
  const history = useHistory();
  return (
    <TabScreen title="알림">
      <TodayCard withAction />

      <View style={[styles.card, styles.recall, { backgroundColor: theme.backgroundElement }]}>
        <View style={[styles.icon, { backgroundColor: theme.accentSoft }]}>
          <Icon name="shield" color={theme.accent} />
        </View>
        <View style={styles.text}>
          <ThemedText themeColor="textSecondary" style={styles.caption}>
            회수·판매중지
          </ThemedText>
          <ThemedText style={styles.title}>곧 알려 드릴게요</ThemedText>
          <ThemedText themeColor="textSecondary" style={styles.small}>
            내 약통의 약이 회수·판매중지되면 바로 알려 드리는 기능을 준비하고 있어요
          </ThemedText>
        </View>
      </View>

      <ThemedText style={styles.section}>지난 알림</ThemedText>
      <View style={[styles.card, { backgroundColor: theme.backgroundElement }]}>
        {history.length === 0 ? (
          <ThemedText themeColor="textSecondary" style={[styles.small, styles.empty]}>
            아직 알림이 없어요
          </ThemedText>
        ) : (
          history.slice(0, 20).map((item, i) => (
            <View
              key={item.id}
              style={[styles.row, i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderColor: theme.border }]}>
              <View style={[styles.icon, { backgroundColor: theme.background }]}>
                <Icon name={ICONS[item.kind]} size={20} color={theme.textSecondary} />
              </View>
              <View style={styles.text}>
                <ThemedText numberOfLines={1} style={styles.title}>
                  {item.text}
                </ThemedText>
                <ThemedText themeColor="textSecondary" style={styles.small}>
                  {when(item.at)}
                </ThemedText>
              </View>
            </View>
          ))
        )}
      </View>
    </TabScreen>
  );
}

const styles = StyleSheet.create({
  card: {
    paddingHorizontal: 16,
    borderRadius: 24,
  },
  recall: {
    paddingVertical: 16,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  icon: {
    width: 40,
    height: 40,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  text: {
    flex: 1,
    gap: 1,
  },
  caption: {
    fontSize: 12.5,
    lineHeight: 18,
    fontWeight: 700,
  },
  title: {
    fontSize: 14.5,
    lineHeight: 20,
    fontWeight: 700,
  },
  small: {
    fontSize: 12.5,
    lineHeight: 18,
  },
  section: {
    paddingTop: 6,
    paddingHorizontal: 4,
    fontSize: 15,
    lineHeight: 21,
    fontWeight: 700,
  },
  row: {
    minHeight: 64,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  empty: {
    paddingVertical: 20,
    textAlign: 'center',
  },
});
