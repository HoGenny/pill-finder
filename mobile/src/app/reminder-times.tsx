import { router } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button } from '@/components/button';
import { Icon } from '@/components/icon';
import { ThemedText } from '@/components/themed-text';
import { TimePicker } from '@/components/time-picker';
import { useToday } from '@/components/today-card';
import { Toggle } from '@/components/toggle';
import { MaxContentWidth } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { cabinet, groupSummary, groupTitle, useCabinet } from '@/lib/cabinet';
import { rescheduleAll } from '@/lib/notifications';
import { showMessage } from '@/lib/photo';
import {
  alignReminderTimes,
  reminderStore,
  setDefaultTimes,
  slotLabel,
  timeGroups,
  useReminderPrefs,
  useReminders,
  type SlotKey,
  type TimeAlignment,
} from '@/lib/reminders';

const memberKey = (key: SlotKey, groupId: string) => `${key}:${groupId}`;

/**
 * 복약 알림 시각 맞추기: 같은 때(아침 등)를 묶음마다 다른 시각으로 알리고 있으면 한 시각으로 맞춘다.
 * 체크를 끈 묶음(일부러 이르게 먹는 공복 약 등)은 지금 시각을 그대로 둔다.
 */
export default function ReminderTimesScreen() {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const groups = useCabinet();
  const state = useReminders();
  const prefs = useReminderPrefs();
  const [today] = useToday();
  const list = timeGroups(state, groups, today);

  // 비어 보이면 아직 읽어 오는 중일 수 있어, 다 읽은 뒤에만 "맞출 알림이 없어요"를 띄운다.
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    let alive = true;
    Promise.all([cabinet.ready(), reminderStore.ready()])
      .catch((error) => console.warn('복약 알림을 읽지 못했어요', error))
      .then(() => alive && setLoaded(true));
    return () => {
      alive = false;
    };
  }, []);

  /** 때별로 고른 시각. 고르지 않은 때는 가장 많은 묶음이 쓰는 시각이다. */
  const [picked, setPicked] = useState<Partial<Record<SlotKey, string>>>({});
  /** 체크를 끈 "때:묶음" (처음에는 모두 체크) */
  const [unchecked, setUnchecked] = useState<string[]>([]);
  /** 새로 만드는 알림도 이 시각으로 시작할지. 건드리기 전에는 저장된 설정을 따른다. */
  const [newTooChoice, setNewTooChoice] = useState<boolean | null>(null);
  const newToo = newTooChoice ?? !!prefs.defaultTimes;
  const [editing, setEditing] = useState<SlotKey | null>(null);

  const chosen = (key: SlotKey, suggested: string) => picked[key] ?? suggested;
  const changes: TimeAlignment[] = list.map((g) => {
    const time = chosen(g.key, g.suggested);
    return {
      key: g.key,
      time,
      groupIds: g.members
        .filter((m) => m.time !== time && !unchecked.includes(memberKey(g.key, m.groupId)))
        .map((m) => m.groupId),
    };
  });
  const pending = changes.reduce((n, c) => n + c.groupIds.length, 0);

  // 켜 두면 여기 보이는 때의 시각을 새 알림의 처음 시각으로 쓴다 (안 보이는 때는 전에 정한 그대로).
  const nextDefaults = { ...prefs.defaultTimes, ...Object.fromEntries(changes.map((c) => [c.key, c.time])) };
  const prefsChange = newToo
    ? JSON.stringify(nextDefaults) !== JSON.stringify(prefs.defaultTimes ?? {})
    : !!prefs.defaultTimes;

  // 두 번 눌러 두 번 저장되지 않게, 저장하는 동안 버튼을 막는다.
  const busyRef = useRef(false);
  const [busy, setBusy] = useState(false);

  const save = async () => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    try {
      const changed = await alignReminderTimes(changes);
      if (prefsChange) {
        // 이 기기의 설정이라 못 저장해도 맞춘 시각은 그대로 둔다.
        await setDefaultTimes(newToo ? nextDefaults : null).catch((error) =>
          console.warn('새 알림 시각 저장 실패', error),
        );
      }
      if (changed > 0) {
        // 예약이 실패해도 시각은 이미 저장했으니 알리기만 한다 (앱을 다시 열면 다시 맞춘다).
        await rescheduleAll().catch((error) => {
          console.warn('알림 예약 실패', error);
          showMessage('알림을 예약하지 못했어요', '설정은 저장했어요. 앱을 다시 열면 다시 시도해요.');
        });
      }
      router.back();
    } catch (error) {
      // 저장 자체가 안 됐으면 화면에 남겨 다시 누를 수 있게 한다.
      console.warn('알림 시각 맞추기 실패', error);
      showMessage('알림 시각을 맞추지 못했어요', '잠시 뒤 다시 눌러 주세요.');
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  if (list.length === 0) {
    if (!loaded) return null;
    return (
      <View style={[styles.screen, styles.empty, { backgroundColor: theme.background }]}>
        <ThemedText style={styles.emptyTitle}>맞출 복약 알림이 없어요</ThemedText>
        <ThemedText themeColor="textSecondary" style={styles.emptyText}>
          내 약통에서 복약 알림을 만들면 여기서 시각을 맞출 수 있어요.
        </ThemedText>
        <Button label="돌아가기" variant="secondary" onPress={() => router.back()} style={styles.emptyButton} />
      </View>
    );
  }

  const editingGroup = list.find((g) => g.key === editing);

  return (
    <View style={[styles.screen, { backgroundColor: theme.background }]}>
      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 100 }]}>
        <ThemedText themeColor="textSecondary" style={styles.intro}>
          때마다 알림 시각을 하나로 맞춰요. 체크를 끈 약은 지금 시각 그대로 알려 드려요.
        </ThemedText>

        {list.map((g) => {
          const time = chosen(g.key, g.suggested);
          return (
            <View key={g.key} style={[styles.card, { backgroundColor: theme.backgroundElement }]}>
              <View style={styles.header}>
                <ThemedText style={styles.when}>{g.label}</ThemedText>
                <View style={styles.flex} />
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`${g.label} 맞출 시각 ${time} 바꾸기`}
                  onPress={() => setEditing(g.key)}
                  style={({ pressed }) => [
                    styles.timeButton,
                    { backgroundColor: theme.background, opacity: pressed ? 0.6 : 1 },
                  ]}>
                  <ThemedText style={styles.time}>{time}</ThemedText>
                </Pressable>
              </View>
              {g.members.map((m) => {
                const group = groups.find((x) => x.id === m.groupId)!;
                const name = groupSummary(group.meds);
                const title = `${groupTitle(group)} · ${m.basis}`;
                const rowStyle = [styles.row, { borderTopWidth: StyleSheet.hairlineWidth, borderColor: theme.border }];
                if (m.time === time) {
                  return (
                    <View
                      key={m.groupId}
                      accessible
                      accessibilityLabel={`${name}, ${title}, ${time}에 맞춰져 있어요`}
                      style={rowStyle}>
                      <View style={styles.mark}>
                        <Icon name="check" size={20} color={theme.accent} strokeWidth={2.2} />
                      </View>
                      <View style={styles.rowText}>
                        <ThemedText style={styles.name}>{name}</ThemedText>
                        <ThemedText themeColor="textSecondary" style={styles.detail}>
                          {title}
                        </ThemedText>
                        <ThemedText themeColor="textSecondary" style={styles.status}>
                          {time} · 맞춰져 있어요
                        </ThemedText>
                      </View>
                    </View>
                  );
                }
                const key = memberKey(g.key, m.groupId);
                const checked = !unchecked.includes(key);
                return (
                  <Pressable
                    key={m.groupId}
                    accessibilityRole="checkbox"
                    accessibilityState={{ checked }}
                    accessibilityLabel={`${name}, ${title}, 지금 ${m.time}`}
                    accessibilityHint={checked ? `${time}에 맞춰요` : `${m.time} 그대로 둬요`}
                    onPress={() => setUnchecked((u) => (checked ? [...u, key] : u.filter((k) => k !== key)))}
                    style={({ pressed }) => [...rowStyle, { opacity: pressed ? 0.6 : 1 }]}>
                    <View style={styles.mark}>
                      <View
                        style={[
                          styles.checkbox,
                          checked
                            ? { backgroundColor: theme.accentFill, borderColor: theme.accentFill }
                            : { borderColor: theme.textSecondary },
                        ]}>
                        {checked && <Icon name="check" size={16} color={theme.onAccent} strokeWidth={2.6} />}
                      </View>
                    </View>
                    <View style={styles.rowText}>
                      <ThemedText style={styles.name}>{name}</ThemedText>
                      <ThemedText themeColor="textSecondary" style={styles.detail}>
                        {title}
                      </ThemedText>
                      {checked ? (
                        <ThemedText style={[styles.status, styles.strong, { color: theme.accent }]}>
                          {m.time} → {time}
                        </ThemedText>
                      ) : (
                        <ThemedText themeColor="textSecondary" style={styles.status}>
                          {m.time} 그대로
                        </ThemedText>
                      )}
                    </View>
                  </Pressable>
                );
              })}
            </View>
          );
        })}

        <View style={[styles.card, styles.setting, { backgroundColor: theme.backgroundElement }]}>
          <View style={styles.rowText}>
            <ThemedText style={styles.name}>새로 만드는 알림도 이 시각으로 시작</ThemedText>
            <ThemedText themeColor="textSecondary" style={styles.detail}>
              이 기기에서 새 복약 알림을 만들 때 써요
            </ThemedText>
          </View>
          <Toggle label="새로 만드는 알림도 이 시각으로 시작" value={newToo} onChange={setNewTooChoice} />
        </View>
      </ScrollView>

      <View style={[styles.bottom, { paddingBottom: Math.max(insets.bottom, 16) }]}>
        <Button label="맞추기" disabled={(pending === 0 && !prefsChange) || busy} onPress={save} />
      </View>

      <TimePicker
        title={editingGroup ? `${slotLabel(editingGroup.key)} 맞출 시각` : ''}
        value={editingGroup ? chosen(editingGroup.key, editingGroup.suggested) : null}
        onClose={() => setEditing(null)}
        onDone={(time) => {
          if (editing) setPicked((p) => ({ ...p, [editing]: time }));
          setEditing(null);
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
  },
  content: {
    padding: 20,
    gap: 12,
    width: '100%',
    maxWidth: MaxContentWidth,
    alignSelf: 'center',
  },
  intro: {
    paddingHorizontal: 4,
    fontSize: 13.5,
    lineHeight: 20,
    fontWeight: 500,
  },
  card: {
    paddingHorizontal: 16,
    paddingVertical: 4,
    borderRadius: 24,
  },
  header: {
    minHeight: 60,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  when: {
    fontSize: 15,
    lineHeight: 21,
    fontWeight: 700,
  },
  flex: {
    flex: 1,
  },
  timeButton: {
    minHeight: 40,
    paddingHorizontal: 14,
    borderRadius: 12,
    justifyContent: 'center',
  },
  time: {
    fontSize: 17,
    lineHeight: 22,
    fontWeight: 700,
    fontVariant: ['tabular-nums'],
  },
  row: {
    minHeight: 60,
    paddingVertical: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  mark: {
    width: 24,
    alignItems: 'center',
  },
  checkbox: {
    width: 22,
    height: 22,
    borderRadius: 6,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rowText: {
    flex: 1,
    gap: 1,
  },
  name: {
    fontSize: 15,
    lineHeight: 21,
    fontWeight: 700,
  },
  detail: {
    fontSize: 12.5,
    lineHeight: 18,
    fontWeight: 500,
  },
  status: {
    fontSize: 13.5,
    lineHeight: 19,
    fontWeight: 500,
    fontVariant: ['tabular-nums'],
  },
  strong: {
    fontWeight: 700,
  },
  setting: {
    minHeight: 64,
    paddingVertical: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  empty: {
    alignItems: 'center',
    justifyContent: 'center',
    padding: 20,
    gap: 8,
  },
  emptyTitle: {
    fontSize: 17,
    lineHeight: 24,
    fontWeight: 700,
  },
  emptyText: {
    fontSize: 14,
    lineHeight: 20,
    textAlign: 'center',
  },
  emptyButton: {
    marginTop: 8,
    minWidth: 160,
  },
  bottom: {
    position: 'absolute',
    left: 20,
    right: 20,
    bottom: 0,
  },
});
