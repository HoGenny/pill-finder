import { Pressable, StyleSheet, View } from 'react-native';
import { router } from 'expo-router';

import { Icon, type IconName } from '@/components/icon';
import { TabScreen } from '@/components/tab-screen';
import { ThemedText } from '@/components/themed-text';
import { TodayCard } from '@/components/today-card';
import { useTheme } from '@/hooks/use-theme';
import { useCabinet } from '@/lib/cabinet';
import { useHistory, type HistoryItem } from '@/lib/history';
import { lotsText, RECALL_SOURCE, recallMatches, useRecalls, wholeRecall } from '@/lib/recalls';
import { dayKey } from '@/lib/store';

const ICONS: Record<HistoryItem['kind'], IconName> = {
  registered: 'receipt',
  reminder: 'clock',
  taken: 'check',
  notified: 'bell',
  recall: 'shield',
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

function RecallCard() {
  const theme = useTheme();
  const groups = useCabinet();
  const state = useRecalls();
  const matches = recallMatches(groups, state.recalls);
  const checked = state.checkedAt ? `${when(state.checkedAt)} 확인` : null;

  if (matches.length === 0) {
    const ready = !!state.checkedAt;
    return (
      <View style={[styles.card, styles.recall, { backgroundColor: theme.backgroundElement }]}>
        <View style={[styles.icon, { backgroundColor: ready ? theme.safeSoft : theme.accentSoft }]}>
          <Icon name="shield" color={ready ? theme.safe : theme.accent} />
        </View>
        <View style={styles.text}>
          <ThemedText themeColor="textSecondary" style={styles.caption}>
            회수·판매중지
          </ThemedText>
          <ThemedText style={styles.title}>
            {ready ? '내 약통에 해당하는 약이 없어요' : '회수 정보를 아직 받지 못했어요'}
          </ThemedText>
          <ThemedText themeColor="textSecondary" style={styles.small}>
            {ready ? `${RECALL_SOURCE} · 최근 2년 · 매일 확인 · ${checked}` : '인터넷에 연결되면 확인해 드릴게요'}
          </ThemedText>
        </View>
      </View>
    );
  }

  // 대부분은 특정 제조번호만 회수돼 가진 약이 대상인지 확인이 필요하다. 전체 제조번호 회수가 있을 때만 빨간색.
  const whole = matches.some((m) => wholeRecall(m.recall));
  const color = whole ? theme.danger : theme.caution;
  return (
    <View style={[styles.card, styles.recallList, { backgroundColor: theme.backgroundElement, borderColor: color }]}>
      <View style={styles.recallHead}>
        <View style={[styles.icon, { backgroundColor: whole ? theme.dangerSoft : theme.cautionSoft }]}>
          <Icon name="shield" color={color} />
        </View>
        <View style={styles.text}>
          <ThemedText style={[styles.caption, { color }]}>회수·판매중지</ThemedText>
          <ThemedText style={styles.title}>
            내 약통의 약 {new Set(matches.map((m) => m.medName)).size}개에 회수 공지가 있어요
          </ThemedText>
        </View>
      </View>
      {matches.map(({ recall, medName, pillId, key }) => (
        <Pressable
          key={key}
          accessibilityRole={pillId ? 'button' : undefined}
          disabled={!pillId}
          onPress={() => pillId && router.push({ pathname: '/pill/[id]', params: { id: pillId } })}
          style={({ pressed }) => [
            styles.recallItem,
            { backgroundColor: theme.background, opacity: pressed ? 0.7 : 1 },
          ]}>
          <ThemedText style={styles.title}>{medName}</ThemedText>
          <ThemedText
            style={[styles.small, { fontWeight: 700, color: wholeRecall(recall) ? theme.danger : theme.caution }]}>
            {wholeRecall(recall) ? '모든 제조번호가 회수 대상이에요' : '회수 공지가 있어요 · 제조번호를 확인하세요'}
          </ThemedText>
          <ThemedText themeColor="textSecondary" style={styles.small}>
            {[recall.orderedAt && `${recall.orderedAt} 회수 공표`, recall.company].filter(Boolean).join(' · ')}
          </ThemedText>
          {recall.reason ? <ThemedText style={styles.small}>사유: {recall.reason}</ThemedText> : null}
          {wholeRecall(recall) ? null : (
            <ThemedText style={[styles.small, { fontWeight: 700 }]}>{lotsText(recall)}</ThemedText>
          )}
        </Pressable>
      ))}
      <ThemedText themeColor="textSecondary" style={styles.small}>
        가진 약 포장의 제조번호가 대상이면 먹지 말고, 약국이나 처방받은 곳에 문의하세요. 2년이 지난 회수는 빼고 보여
        줘요. {RECALL_SOURCE} · {checked}
      </ThemedText>
    </View>
  );
}

export default function AlertsScreen() {
  const theme = useTheme();
  const history = useHistory();
  return (
    <TabScreen title="알림">
      <TodayCard withAction />

      <RecallCard />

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
  recallList: {
    paddingVertical: 16,
    gap: 10,
    borderWidth: 1.5,
  },
  recallHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  recallItem: {
    padding: 12,
    borderRadius: 16,
    gap: 2,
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
