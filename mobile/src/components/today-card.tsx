import { router } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { AppState, Pressable, StyleSheet, View } from 'react-native';

import { Icon } from '@/components/icon';
import { ThemedText } from '@/components/themed-text';
import { useTheme } from '@/hooks/use-theme';
import { groupSummary, useCabinet } from '@/lib/cabinet';
import { rescheduleAll } from '@/lib/notifications';
import { dosesOn, markTaken, useReminders } from '@/lib/reminders';
import { dayKey } from '@/lib/store';

/**
 * 오늘 날짜 "YYYY-MM-DD". 탭 화면은 계속 떠 있어서, 자정이 지나거나 앱으로 돌아올 때 다시 맞춘다.
 * 두 번째 값을 부르면 지금 날짜로 바로 맞춘다.
 */
export function useToday(): [string, () => void] {
  const [today, setToday] = useState(() => dayKey(new Date()));
  const refresh = useCallback(() => setToday(dayKey(new Date())), []);
  useEffect(() => {
    // 자정 1초 뒤에 맞추고 다음 자정을 다시 건다.
    let timer: ReturnType<typeof setTimeout>;
    const arm = () => {
      const now = new Date();
      const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
      timer = setTimeout(
        () => {
          refresh();
          arm();
        },
        midnight.getTime() - now.getTime() + 1000,
      );
    };
    arm();
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') refresh();
    });
    return () => {
      clearTimeout(timer);
      sub.remove();
    };
  }, [refresh]);
  return [today, refresh];
}

/** 오늘 먹을 때(아침·점심·저녁…)와 먹었는지. withAction이면 "○○ 약 먹었어요" 버튼도 보여 준다. */
export function TodayCard({ withAction = false }: { withAction?: boolean }) {
  const theme = useTheme();
  const groups = useCabinet();
  const state = useReminders();
  const [today, refreshToday] = useToday();
  const doses = dosesOn(state, today);
  const next = doses.find((d) => !d.done);
  const activeIds = new Set(doses.flatMap((d) => d.groupIds));
  const meds = groups.filter((g) => activeIds.has(g.id)).flatMap((g) => g.meds);

  const take = async () => {
    if (!next) return;
    // 누른 때 날짜가 이미 바뀌었으면 어제 칸에 적지 않고, 오늘 화면으로 다시 그린다.
    if (dayKey(new Date()) !== today) {
      refreshToday();
      return;
    }
    await markTaken(today, next.key, next.groupIds);
    await rescheduleAll();
  };

  return (
    <View style={[styles.card, { backgroundColor: theme.backgroundElement }]}>
      <View style={styles.header}>
        <ThemedText style={styles.title}>오늘 복약</ThemedText>
        <ThemedText themeColor="textSecondary" style={styles.meta}>
          {doses.length > 0 ? groupSummary(meds) : groups.length > 0 ? '알림 없음' : '등록된 약 없음'}
        </ThemedText>
      </View>

      {doses.length === 0 ? (
        <Pressable
          accessibilityRole="button"
          disabled={groups.length === 0}
          onPress={() => router.navigate('/cabinet')}
          style={[styles.empty, { backgroundColor: theme.background }]}>
          <ThemedText themeColor="textSecondary" style={styles.emptyText}>
            {groups.length > 0
              ? '내 약통에서 복약 알림을 만들면 아침·점심·저녁 복용 시간을 여기서 챙겨 드려요.'
              : '약봉투를 등록하면 아침·점심·저녁 복용 시간을 여기서 챙겨 드려요.'}
          </ThemedText>
        </Pressable>
      ) : (
        <View style={styles.slots}>
          {doses.map((dose) => {
            const isNext = dose === next;
            const state = dose.done ? '완료' : isNext ? '다음' : undefined;
            return (
              <View
                key={dose.key}
                accessibilityLabel={`${dose.label} ${dose.time}${state ? ` ${state}` : ''}`}
                style={[
                  styles.slot,
                  dose.done
                    ? { backgroundColor: theme.accentSoft }
                    : isNext
                      ? { backgroundColor: theme.backgroundElement, borderWidth: 2, borderColor: theme.accent }
                      : { backgroundColor: theme.background },
                ]}>
                <ThemedText
                  style={[
                    styles.slotLabel,
                    { color: dose.done || isNext ? theme.accent : theme.textSecondary, fontWeight: isNext ? 700 : 500 },
                  ]}>
                  {state ? `${dose.label} · ${state}` : dose.label}
                </ThemedText>
                <ThemedText style={[styles.slotTime, { color: dose.done ? theme.accent : theme.text }]}>
                  {dose.time}
                </ThemedText>
              </View>
            );
          })}
        </View>
      )}

      {withAction && next && (
        <Pressable
          accessibilityRole="button"
          onPress={take}
          style={({ pressed }) => [styles.action, { backgroundColor: theme.accentSoft, opacity: pressed ? 0.7 : 1 }]}>
          <Icon name="check" size={20} color={theme.accent} strokeWidth={2.2} />
          <ThemedText style={[styles.actionLabel, { color: theme.accent }]}>{next.label} 약 먹었어요</ThemedText>
        </Pressable>
      )}
      {withAction && doses.length > 0 && !next && (
        <ThemedText themeColor="textSecondary" style={styles.allDone}>
          오늘 약을 모두 먹었어요
        </ThemedText>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    padding: 16,
    borderRadius: 24,
    gap: 12,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 8,
  },
  title: {
    fontSize: 15,
    lineHeight: 21,
    fontWeight: 700,
  },
  meta: {
    flexShrink: 1,
    fontSize: 13,
    lineHeight: 18,
    fontWeight: 500,
  },
  empty: {
    minHeight: 56,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 16,
    justifyContent: 'center',
  },
  emptyText: {
    fontSize: 12.5,
    lineHeight: 18,
    fontWeight: 500,
  },
  slots: {
    flexDirection: 'row',
    gap: 8,
  },
  slot: {
    flex: 1,
    height: 56,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 1,
  },
  slotLabel: {
    fontSize: 12,
    lineHeight: 17,
  },
  slotTime: {
    fontSize: 15,
    lineHeight: 20,
    fontWeight: 700,
  },
  action: {
    height: 48,
    borderRadius: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  actionLabel: {
    fontSize: 15,
    fontWeight: 700,
  },
  allDone: {
    fontSize: 13,
    lineHeight: 19,
    textAlign: 'center',
  },
});
