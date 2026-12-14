import { router } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Pressable, StyleSheet, View } from 'react-native';

import { Icon } from '@/components/icon';
import { NotificationsOffNotice, useNotificationsOff } from '@/components/notifications-off';
import { ThemedText } from '@/components/themed-text';
import { useTheme } from '@/hooks/use-theme';
import { cabinet, groupSummary, useCabinet } from '@/lib/cabinet';
import { rescheduleAll } from '@/lib/notifications';
import {
  doseDayNow,
  dosesOn,
  hasLiveReminder,
  markTaken,
  NIGHT_END_HOUR,
  reminderStore,
  unmarkTaken,
  useReminders,
  type DoseSlot,
} from '@/lib/reminders';
import { dayKey } from '@/lib/store';

/**
 * 지금 시각(ms). 탭 화면은 계속 떠 있어서, 자정과 새벽 4시(새벽 자기 전 약이 전날 몫에서 끝나는 때)가 지나거나
 * 앱으로 돌아올 때 다시 맞춘다. 두 번째 값을 부르면 지금 시각으로 바로 맞춘다.
 */
function useClock(): [number, () => void] {
  const [now, setNow] = useState(() => Date.now());
  const refresh = useCallback(() => setNow(Date.now()), []);
  useEffect(() => {
    // 다음 자정 또는 새벽 4시 1초 뒤에 맞추고 그다음 때를 다시 건다.
    let timer: ReturnType<typeof setTimeout>;
    const arm = () => {
      const now = new Date();
      const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
      const nightEnd = new Date(now.getFullYear(), now.getMonth(), now.getDate(), NIGHT_END_HOUR);
      const next = nightEnd > now ? nightEnd : midnight;
      timer = setTimeout(
        () => {
          refresh();
          arm();
        },
        next.getTime() - now.getTime() + 1000,
      );
    };
    arm();
    // 돌아올 때 다시 건다: 그사이 시간대가 바뀌었으면(해외) 앞서 건 때가 그곳의 자정·새벽 4시가 아니다.
    const sub = AppState.addEventListener('change', (state) => {
      if (state !== 'active') return;
      clearTimeout(timer);
      arm();
      refresh();
    });
    return () => {
      clearTimeout(timer);
      sub.remove();
    };
  }, [refresh]);
  return [now, refresh];
}

/**
 * 오늘 날짜 "YYYY-MM-DD". 탭 화면은 계속 떠 있어서, 자정이 지나거나 앱으로 돌아올 때 다시 맞춘다.
 * 두 번째 값을 부르면 지금 날짜로 바로 맞춘다.
 */
export function useToday(): [string, () => void] {
  const [now, refresh] = useClock();
  return [dayKey(new Date(now)), refresh];
}

/**
 * 오늘 먹을 때(아침·점심·저녁…)와 먹었는지. withAction이면 "○○ 약 먹었어요" 버튼을 보여 주고,
 * 칸을 눌러 먹었다는 표시를 넣거나 뺄 수 있다 (잘못 누른 것을 되돌릴 수 있게).
 */
export function TodayCard({ withAction = false }: { withAction?: boolean }) {
  const theme = useTheme();
  const groups = useCabinet();
  const state = useReminders();
  const [now, refreshClock] = useClock();
  // 새벽에는 어젯밤 몫의 새벽 자기 전 약이 남아 있으면 어제 칸을 보여 준다.
  const day = doseDayNow(state, groups, new Date(now));
  const today = dayKey(new Date(now));
  const isYesterday = day !== today;
  const doses = dosesOn(state, day, groups);
  const next = doses.find((d) => !d.done);
  const activeIds = new Set(doses.flatMap((d) => d.groupIds));
  const meds = groups.filter((g) => activeIds.has(g.id)).flatMap((g) => g.meds);
  const notificationsOff = useNotificationsOff() && hasLiveReminder(state, groups, today);

  // 두 번 눌러 다음 때까지 표시되지 않게, 하나가 끝날 때까지 다른 누름은 무시한다.
  const busyRef = useRef(false);
  const [busy, setBusy] = useState(false);

  const toggle = async (dose: DoseSlot, done: boolean) => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    try {
      // 누른 때 날짜가 이미 바뀌었으면 지난 칸에 적지 않고, 지금 날짜로 다시 그린다.
      if (doseDayNow(reminderStore.get(), cabinet.get(), new Date()) !== day) {
        refreshClock();
        return;
      }
      if (done) await markTaken(day, dose.key, dose.groupIds);
      else await unmarkTaken(day, dose.key, dose.groupIds);
      // 먹었으면 그때 알림을 빼고, 되돌렸으면 아직 오지 않은 알림을 다시 잡는다.
      // 실패해도 표시는 이미 저장했다. 앱으로 돌아올 때 다시 맞춘다.
      await rescheduleAll().catch((error) => console.warn('알림 예약 실패', error));
    } catch (error) {
      console.warn('복약 표시 실패', error);
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  return (
    <View style={[styles.card, { backgroundColor: theme.backgroundElement }]}>
      <View style={styles.header}>
        <ThemedText style={styles.title}>{isYesterday ? '어제 복약' : '오늘 복약'}</ThemedText>
        <ThemedText themeColor="textSecondary" style={styles.meta}>
          {doses.length > 0 ? groupSummary(meds) : groups.length > 0 ? '알림 없음' : '등록된 약 없음'}
        </ThemedText>
      </View>
      {isYesterday && (
        <ThemedText themeColor="textSecondary" style={styles.note}>
          새벽 {NIGHT_END_HOUR}시 전에 먹는 자기 전 약은 어제 몫으로 쳐요
        </ThemedText>
      )}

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
            const label = dose.done ? '완료' : isNext ? '다음' : undefined;
            return (
              <Pressable
                key={dose.key}
                accessibilityRole={withAction ? 'button' : undefined}
                accessibilityLabel={`${dose.label} ${dose.time}${label ? ` ${label}` : ''}`}
                accessibilityHint={
                  withAction ? (dose.done ? '먹었다는 표시를 지워요' : '먹었다고 표시해요') : undefined
                }
                accessibilityState={withAction ? { checked: dose.done, disabled: busy } : undefined}
                // 오늘 화면(홈)의 카드는 보기만 한다. disabled를 주면 보이스오버가 "흐리게"로 읽어서 누르기만 뺀다.
                disabled={withAction ? busy : undefined}
                onPress={withAction ? () => toggle(dose, !dose.done) : undefined}
                style={({ pressed }) => [
                  styles.slot,
                  dose.done
                    ? { backgroundColor: theme.accentSoft }
                    : isNext
                      ? { backgroundColor: theme.backgroundElement, borderWidth: 2, borderColor: theme.accent }
                      : { backgroundColor: theme.background },
                  { opacity: pressed && withAction ? 0.6 : 1 },
                ]}>
                <ThemedText
                  style={[
                    styles.slotLabel,
                    { color: dose.done || isNext ? theme.accent : theme.textSecondary, fontWeight: isNext ? 700 : 500 },
                  ]}>
                  {label ? `${dose.label} · ${label}` : dose.label}
                </ThemedText>
                <ThemedText style={[styles.slotTime, { color: dose.done ? theme.accent : theme.text }]}>
                  {dose.time}
                </ThemedText>
              </Pressable>
            );
          })}
        </View>
      )}

      {notificationsOff && <NotificationsOffNotice />}

      {withAction && next && (
        <Pressable
          accessibilityRole="button"
          disabled={busy}
          onPress={() => toggle(next, true)}
          style={({ pressed }) => [
            styles.action,
            { backgroundColor: theme.accentSoft, opacity: pressed || busy ? 0.7 : 1 },
          ]}>
          <Icon name="check" size={20} color={theme.accent} strokeWidth={2.2} />
          <ThemedText style={[styles.actionLabel, { color: theme.accent }]}>{next.label} 약 먹었어요</ThemedText>
        </Pressable>
      )}
      {withAction && doses.length > 0 && !next && (
        <ThemedText themeColor="textSecondary" style={styles.allDone}>
          {isYesterday ? '어제' : '오늘'} 약을 모두 먹었어요
        </ThemedText>
      )}
      {withAction && doses.length > 0 && (
        <ThemedText themeColor="textSecondary" style={styles.hint}>
          칸을 누르면 먹었다는 표시를 넣거나 뺄 수 있어요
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
  note: {
    marginTop: -6,
    fontSize: 12,
    lineHeight: 17,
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
  hint: {
    fontSize: 12,
    lineHeight: 17,
    textAlign: 'center',
  },
});
