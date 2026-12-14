import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button } from '@/components/button';
import { Chip } from '@/components/chip';
import { ThemedText } from '@/components/themed-text';
import { DatePicker, TimePicker } from '@/components/time-picker';
import { Toggle } from '@/components/toggle';
import { MaxContentWidth } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { groupSummary, groupTitle, useCabinet, type MedGroup } from '@/lib/cabinet';
import { ensurePermission, rescheduleAll } from '@/lib/notifications';
import { showMessage } from '@/lib/photo';
import {
  BASES,
  defaultReminder,
  FOLLOW_UP_MINUTES,
  periodEnded,
  periodText,
  removeReminder,
  saveReminder,
  slotLabel,
  useReminders,
  type Reminder,
  type SlotKey,
} from '@/lib/reminders';
import { dayKey, formatDay } from '@/lib/store';

/** 끝나는 날이 있는 기간의 최대 일수. 더 오래 먹는 약은 "계속 먹어요"를 켠다. */
const MAX_DAYS = 90;

export default function ReminderScreen() {
  const { groupId } = useLocalSearchParams<{ groupId: string }>();
  const groups = useCabinet();
  const { reminders } = useReminders();
  const group = groups.find((g) => g.id === groupId);
  if (!group) return null;
  const saved = reminders.find((r) => r.groupId === groupId);
  // key: 저장된 설정을 다 읽어 온 뒤에 입력값을 채운다.
  return <ReminderForm key={saved ? 'saved' : 'new'} group={group} saved={saved} />;
}

function Card({ children, title }: { children: React.ReactNode; title?: string }) {
  const theme = useTheme();
  return (
    <View style={[styles.card, { backgroundColor: theme.backgroundElement }]}>
      {title && <ThemedText style={styles.cardTitle}>{title}</ThemedText>}
      {children}
    </View>
  );
}

function SwitchRow({
  label,
  detail,
  value,
  onChange,
  first,
}: {
  label: string;
  detail?: string;
  value: boolean;
  onChange: (v: boolean) => void;
  first?: boolean;
}) {
  const theme = useTheme();
  return (
    <View style={[styles.row, !first && { borderTopWidth: StyleSheet.hairlineWidth, borderColor: theme.border }]}>
      <View style={styles.rowText}>
        <ThemedText style={styles.rowLabel}>{label}</ThemedText>
        {detail && (
          <ThemedText themeColor="textSecondary" style={styles.rowDetail}>
            {detail}
          </ThemedText>
        )}
      </View>
      <Toggle label={label} value={value} onChange={onChange} />
    </View>
  );
}

function ReminderForm({ group, saved }: { group: MedGroup; saved?: Reminder }) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const [initial] = useState<Reminder>(() => saved ?? defaultReminder(group));
  const [form, setForm] = useState<Reminder>(initial);
  // 약봉투에 적힌 기준이 선택지에 없으면("식전 1시간") 그 기준도 칩으로 보여 준다.
  const bases = BASES.includes(initial.basis) ? BASES : [...BASES, initial.basis];
  const [editing, setEditing] = useState<SlotKey | null>(null);
  const [editingStart, setEditingStart] = useState(false);
  const [today] = useState(() => dayKey(new Date()));
  const ended = periodEnded(form, today);
  const update = (patch: Partial<Reminder>) => setForm((f) => ({ ...f, ...patch }));
  const setSlot = (key: SlotKey, patch: { time?: string; on?: boolean }) =>
    update({ slots: form.slots.map((s) => (s.key === key ? { ...s, ...patch } : s)) });

  const anyOn = form.slots.some((s) => s.on);
  // 약봉투에서 읽은 기간이 MAX_DAYS보다 길면 그 값까지는 늘릴 수 있게 둔다.
  const maxDays = Math.max(MAX_DAYS, initial.days);

  const save = async () => {
    const granted = await ensurePermission();
    await saveReminder(form);
    await rescheduleAll();
    if (!granted) {
      showMessage(
        '알림이 꺼져 있어요',
        '설정은 저장했어요. 설정 앱 > 알록 > 알림에서 알림을 허용하면 시간에 맞춰 알려 드려요.',
      );
    }
    router.back();
  };

  const turnOff = async () => {
    await removeReminder(group.id);
    await rescheduleAll();
    router.back();
  };

  const editingSlot = form.slots.find((s) => s.key === editing);

  return (
    <View style={[styles.screen, { backgroundColor: theme.background }]}>
      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 100 }]}>
        <View style={styles.summary}>
          <ThemedText themeColor="textSecondary" style={styles.summaryTitle}>
            {groupTitle(group)}
          </ThemedText>
          <ThemedText style={styles.summaryMeds}>{groupSummary(group.meds)}</ThemedText>
        </View>

        <Card title="알림 시간">
          <View>
            {form.slots.map((slot, i) => (
              <View
                key={slot.key}
                style={[styles.row, i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderColor: theme.border }]}>
                <ThemedText style={[styles.rowLabel, styles.when]}>{slotLabel(slot.key)}</ThemedText>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`${slotLabel(slot.key)} 알림 시간 ${slot.time} 바꾸기`}
                  onPress={() => setEditing(slot.key)}
                  style={({ pressed }) => [
                    styles.timeButton,
                    { backgroundColor: theme.background, opacity: pressed ? 0.6 : 1 },
                  ]}>
                  <ThemedText style={[styles.time, { color: slot.on ? theme.text : theme.textSecondary }]}>
                    {slot.time}
                  </ThemedText>
                </Pressable>
                <View style={styles.flex} />
                <Toggle
                  label={`${slotLabel(slot.key)} 알림`}
                  value={slot.on}
                  onChange={(on) => setSlot(slot.key, { on })}
                />
              </View>
            ))}
          </View>
        </Card>

        <Card title="복용 기준">
          <View style={styles.chips}>
            {bases.map((b) => (
              <Chip key={b} label={b} selected={form.basis === b} onPress={() => update({ basis: b })} />
            ))}
          </View>
        </Card>

        <Card title="기간">
          {ended && (
            <View style={[styles.ended, { backgroundColor: theme.cautionSoft }]}>
              <ThemedText style={[styles.endedText, { color: theme.caution }]}>
                기간이 끝나서 알림이 울리지 않아요
              </ThemedText>
              <Button
                label="오늘부터 다시 시작"
                variant="secondary"
                onPress={() => update({ startDate: today })}
                style={styles.endedButton}
              />
            </View>
          )}
          <View style={styles.row}>
            <View style={styles.rowText}>
              <ThemedText style={styles.rowLabel}>시작하는 날</ThemedText>
              {form.startDate === today && (
                <ThemedText themeColor="textSecondary" style={styles.rowDetail}>
                  오늘
                </ThemedText>
              )}
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`시작하는 날 ${formatDay(form.startDate)} 바꾸기`}
              onPress={() => setEditingStart(true)}
              style={({ pressed }) => [
                styles.timeButton,
                { backgroundColor: theme.background, opacity: pressed ? 0.6 : 1 },
              ]}>
              <ThemedText style={styles.time}>{formatDay(form.startDate)}</ThemedText>
            </Pressable>
          </View>
          <SwitchRow
            label="계속 먹어요"
            detail="끝나는 날 없이 알려 드려요"
            value={!!form.ongoing}
            onChange={(ongoing) => update({ ongoing: ongoing || undefined })}
          />
          <View style={[styles.row, { borderTopWidth: StyleSheet.hairlineWidth, borderColor: theme.border }]}>
            <View style={styles.rowText}>
              <ThemedText style={styles.rowLabel}>{form.ongoing ? '끝나는 날 없음' : `${form.days}일`}</ThemedText>
              <ThemedText themeColor="textSecondary" style={styles.rowDetail}>
                {periodText(form)}
              </ThemedText>
            </View>
            {!form.ongoing && (
              <View style={styles.stepper}>
                {[
                  { label: '하루 줄이기', text: '−', delta: -1 },
                  { label: '하루 늘리기', text: '+', delta: 1 },
                ].map((b) => (
                  <Pressable
                    key={b.text}
                    accessibilityRole="button"
                    accessibilityLabel={b.label}
                    onPress={() => update({ days: Math.min(maxDays, Math.max(1, form.days + b.delta)) })}
                    style={({ pressed }) => [
                      styles.stepButton,
                      { backgroundColor: theme.background, opacity: pressed ? 0.6 : 1 },
                    ]}>
                    <ThemedText style={styles.stepText}>{b.text}</ThemedText>
                  </Pressable>
                ))}
              </View>
            )}
          </View>
        </Card>

        <Card>
          <SwitchRow label="알림 소리" first value={form.sound} onChange={(sound) => update({ sound })} />
          <SwitchRow
            label="먹었는지 다시 묻기"
            detail={`"먹었어요"를 누르지 않으면 ${FOLLOW_UP_MINUTES}분 후`}
            value={form.followUp}
            onChange={(followUp) => update({ followUp })}
          />
        </Card>

        {saved && <Button label="이 약의 알림 끄기" variant="plain" onPress={turnOff} />}
      </ScrollView>

      <View style={[styles.bottom, { paddingBottom: Math.max(insets.bottom, 16) }]}>
        <Button label={anyOn ? '알림 저장' : '알림 시간을 하나 이상 켜 주세요'} disabled={!anyOn} onPress={save} />
      </View>

      <DatePicker
        title="시작하는 날"
        value={editingStart ? form.startDate : null}
        onClose={() => setEditingStart(false)}
        onDone={(startDate) => {
          update({ startDate });
          setEditingStart(false);
        }}
      />

      <TimePicker
        title={editingSlot ? `${slotLabel(editingSlot.key)} 알림 시간` : ''}
        value={editingSlot?.time ?? null}
        onClose={() => setEditing(null)}
        onDone={(time) => {
          if (editing) setSlot(editing, { time, on: true });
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
  summary: {
    paddingHorizontal: 4,
    gap: 2,
  },
  summaryTitle: {
    fontSize: 13,
    lineHeight: 18,
    fontWeight: 700,
  },
  summaryMeds: {
    fontSize: 17,
    lineHeight: 24,
    fontWeight: 700,
  },
  card: {
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderRadius: 24,
    gap: 8,
  },
  cardTitle: {
    fontSize: 15,
    lineHeight: 21,
    fontWeight: 700,
    paddingTop: 4,
  },
  row: {
    minHeight: 60,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  rowText: {
    flex: 1,
    gap: 1,
  },
  rowLabel: {
    fontSize: 15,
    lineHeight: 21,
    fontWeight: 700,
  },
  rowDetail: {
    fontSize: 12.5,
    lineHeight: 18,
    fontWeight: 500,
  },
  when: {
    width: 52,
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
  flex: {
    flex: 1,
  },
  chips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    paddingBottom: 4,
  },
  stepper: {
    flexDirection: 'row',
    gap: 8,
  },
  stepButton: {
    width: 44,
    height: 44,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepText: {
    fontSize: 22,
    lineHeight: 26,
    fontWeight: 600,
  },
  ended: {
    padding: 12,
    borderRadius: 16,
    gap: 8,
  },
  endedText: {
    fontSize: 14,
    lineHeight: 20,
    fontWeight: 700,
  },
  endedButton: {
    minHeight: 44,
  },
  bottom: {
    position: 'absolute',
    left: 20,
    right: 20,
    bottom: 0,
  },
});
