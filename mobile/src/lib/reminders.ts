import { groupDays, groupSummary, type MedGroup } from '@/lib/cabinet';
import { logEvent } from '@/lib/history';
import { addDays, createStore, dayKey, formatDay } from '@/lib/store';

export type SlotKey = 'morning' | 'noon' | 'evening' | 'bedtime';

export const SLOTS: { key: SlotKey; label: string; time: string }[] = [
  { key: 'morning', label: '아침', time: '08:00' },
  { key: 'noon', label: '점심', time: '12:30' },
  { key: 'evening', label: '저녁', time: '19:00' },
  { key: 'bedtime', label: '자기 전', time: '22:00' },
];

/** 복용 기준 선택지. 약봉투에 다른 표기("식전 1시간")가 있으면 그 글자를 그대로 기준으로 쓴다. */
export const BASES = ['식전 30분', '식후 즉시', '식후 30분', '식간', '공복', '취침 전'];

const DEFAULT_BASIS = '식후 30분';

export const slotLabel = (key: SlotKey) => SLOTS.find((s) => s.key === key)!.label;

export type Slot = { key: SlotKey; time: string; on: boolean };

/** 약 묶음 하나의 복약 알림 설정 */
export type Reminder = {
  groupId: string;
  slots: Slot[];
  /** 복용 기준. 알림 문구에 쓴다. */
  basis: string;
  /** 첫날 "2026-12-13" */
  startDate: string;
  days: number;
  sound: boolean;
  /** 먹었다고 누르지 않으면 10분 뒤 한 번 더 묻기 */
  followUp: boolean;
};

export const FOLLOW_UP_MINUTES = 10;

type State = {
  reminders: Reminder[];
  /** 날짜별로 먹었다고 표시한 "묶음:때" */
  taken: Record<string, string[]>;
};

const store = createStore<State>('reminders.v1', { reminders: [], taken: {} });
export const reminderStore = store;
export const useReminders = store.use;

/**
 * 하루 횟수에 맞춰 켤 때: 1번 아침, 2번 아침·저녁, 3번 아침·점심·저녁, 4번 자기 전까지.
 * 하루 1번 먹는 취침 전 약은 자기 전에 켠다.
 */
function slotsFor(perDay: number, basis?: string): SlotKey[] {
  if (perDay <= 1 && basis === '취침 전') return ['bedtime'];
  if (perDay >= 4) return ['morning', 'noon', 'evening', 'bedtime'];
  if (perDay === 3) return ['morning', 'noon', 'evening'];
  if (perDay === 2) return ['morning', 'evening'];
  return ['morning'];
}

/** 묶음에서 가장 많이 먹는 약의 하루 횟수. 모르면 1번. */
const groupPerDay = (group: MedGroup) => Math.max(1, ...group.meds.map((m) => m.perDay ?? 0));

/** 약 묶음에 맞는 기본 알림: 하루 횟수만큼 아침부터 켜고, 복용 기준은 약봉투에 적힌 것을 쓴다. */
export function defaultReminder(group: MedGroup): Reminder {
  const perDay = groupPerDay(group);
  // 약봉투에 적힌 때가 선택지에 없는 표기여도("식전 1시간") 바꾸지 않고 그대로 쓴다.
  const basis = group.meds.find((m) => m.timing)?.timing ?? DEFAULT_BASIS;
  const on = slotsFor(perDay, basis);
  return {
    groupId: group.id,
    slots: SLOTS.map((s) => ({ key: s.key, time: s.time, on: on.includes(s.key) })),
    basis,
    startDate: dayKey(new Date(group.createdAt)),
    days: groupDays(group) ?? 7,
    sound: true,
    followUp: true,
  };
}

export async function saveReminder(reminder: Reminder) {
  const isNew = !store.get().reminders.some((r) => r.groupId === reminder.groupId);
  await store.set((s) => ({
    ...s,
    reminders: [...s.reminders.filter((r) => r.groupId !== reminder.groupId), reminder],
  }));
  await logEvent('reminder', isNew ? '복약 알림을 만들었어요' : '복약 알림을 바꿨어요');
}

/**
 * 묶음의 먹는 법을 한 번에 바꾼 뒤 알림도 맞춘다. 바꾼 항목만 반영하고, 사용자가 바꿔 둔 시각은 그대로 둔다.
 * - 하루 횟수 → 켜는 때 (1번 아침, 2번 아침·저녁 …)
 * - 언제 → 복용 기준
 * - 며칠 치 → 기간
 */
export async function matchReminderToDosage(
  group: MedGroup,
  changed: { perDay?: number; timing?: string; days?: number },
) {
  await store.ready();
  const reminder = store.get().reminders.find((r) => r.groupId === group.id);
  if (!reminder) return;
  const next = { ...reminder };
  if (changed.timing) next.basis = changed.timing;
  // 취침 전으로(또는 취침 전에서) 바뀌면 하루 1번 약은 켜는 때도 바뀐다.
  const bedtimeChanged = next.basis !== reminder.basis && [next.basis, reminder.basis].includes('취침 전');
  const perDay = changed.perDay ?? groupPerDay(group);
  if (changed.perDay !== undefined || (bedtimeChanged && perDay <= 1)) {
    const on = slotsFor(perDay, next.basis);
    next.slots = reminder.slots.map((slot) => ({ ...slot, on: on.includes(slot.key) }));
  }
  if (changed.days !== undefined) next.days = groupDays(group) ?? reminder.days;
  if (JSON.stringify(next) !== JSON.stringify(reminder)) await saveReminder(next);
}

export function removeReminder(groupId: string) {
  return store.set((s) => ({ ...s, reminders: s.reminders.filter((r) => r.groupId !== groupId) }));
}

/** "12월 13일 ~ 12월 15일" */
export function periodText(reminder: Pick<Reminder, 'startDate' | 'days'>): string {
  return `${formatDay(reminder.startDate)} ~ ${formatDay(addDays(reminder.startDate, reminder.days - 1))}`;
}

function isActiveOn(reminder: Reminder, day: string): boolean {
  return day >= reminder.startDate && day <= addDays(reminder.startDate, reminder.days - 1);
}

const takenKey = (groupId: string, slot: SlotKey) => `${groupId}:${slot}`;

/** 오늘(또는 그날) 먹을 때 하나. 같은 때의 여러 묶음을 하나로 모은다. */
export type DoseSlot = {
  key: SlotKey;
  label: string;
  time: string;
  groupIds: string[];
  done: boolean;
};

export function dosesOn(state: State, day: string): DoseSlot[] {
  const taken = new Set(state.taken[day] ?? []);
  const bySlot = new Map<SlotKey, DoseSlot>();
  for (const reminder of state.reminders) {
    if (!isActiveOn(reminder, day)) continue;
    for (const slot of reminder.slots) {
      if (!slot.on) continue;
      const dose = bySlot.get(slot.key) ?? {
        key: slot.key,
        label: slotLabel(slot.key),
        time: slot.time,
        groupIds: [],
        done: true,
      };
      dose.groupIds.push(reminder.groupId);
      dose.time = slot.time < dose.time ? slot.time : dose.time;
      dose.done &&= taken.has(takenKey(reminder.groupId, slot.key));
      bySlot.set(slot.key, dose);
    }
  }
  return [...bySlot.values()].sort((a, b) => a.time.localeCompare(b.time));
}

export async function markTaken(day: string, slot: SlotKey, groupIds: string[]) {
  await store.set((s) => {
    const keys = new Set(s.taken[day] ?? []);
    groupIds.forEach((id) => keys.add(takenKey(id, slot)));
    // 오래된 기록은 2주까지만 남긴다.
    const cutoff = addDays(day, -14);
    const taken = Object.fromEntries(Object.entries(s.taken).filter(([d]) => d >= cutoff));
    return { ...s, taken: { ...taken, [day]: [...keys] } };
  });
  await logEvent('taken', `${slotLabel(slot)} 약을 먹었어요`);
}

/** 예약할 알림 하나 */
export type PlannedNotification = {
  at: Date;
  day: string;
  slot: SlotKey;
  groupIds: string[];
  followUp: boolean;
  title: string;
  body: string;
  sound: boolean;
};

/**
 * 앞으로 울릴 알림 목록. 같은 시각에 울릴 여러 묶음은 알림 하나로 합치고,
 * 이미 먹었다고 표시한 때는 뺀다. iOS는 예약 알림을 64개까지만 두므로 가까운 것부터 limit개만 돌려준다.
 */
export function planNotifications(state: State, groups: MedGroup[], now: Date, limit = 60): PlannedNotification[] {
  const byTime = new Map<string, PlannedNotification>();
  for (const reminder of state.reminders) {
    const group = groups.find((g) => g.id === reminder.groupId);
    if (!group) continue;
    for (let i = 0; i < reminder.days; i++) {
      const day = addDays(reminder.startDate, i);
      const taken = new Set(state.taken[day] ?? []);
      for (const slot of reminder.slots) {
        if (!slot.on || taken.has(takenKey(reminder.groupId, slot.key))) continue;
        const [y, m, d] = day.split('-').map(Number);
        const [hh, mm] = slot.time.split(':').map(Number);
        const at = new Date(y, m - 1, d, hh, mm);
        const times = reminder.followUp
          ? [
              { at, followUp: false },
              { at: new Date(at.getTime() + FOLLOW_UP_MINUTES * 60_000), followUp: true },
            ]
          : [{ at, followUp: false }];
        for (const t of times) {
          if (t.at <= now) continue;
          const id = `${t.at.getTime()}:${slot.key}:${t.followUp}`;
          const existing = byTime.get(id);
          if (existing) {
            existing.groupIds.push(reminder.groupId);
            existing.sound ||= reminder.sound;
            continue;
          }
          const label = slotLabel(slot.key);
          byTime.set(id, {
            at: t.at,
            day,
            slot: slot.key,
            groupIds: [reminder.groupId],
            followUp: t.followUp,
            title: t.followUp ? `${label} 약 드셨나요?` : `${label} 약 먹을 시간이에요`,
            body: `${groupSummary(group.meds)} · ${reminder.basis}`,
            sound: reminder.sound,
          });
        }
      }
    }
  }
  // 여러 묶음이 합쳐진 알림은 문구를 "약 N개"로 바꾼다.
  const planned = [...byTime.values()].map((n) => {
    if (n.groupIds.length < 2) return n;
    const meds = groups.filter((g) => n.groupIds.includes(g.id)).flatMap((g) => g.meds);
    return { ...n, body: `${groupSummary(meds)}` };
  });
  return planned.sort((a, b) => a.at.getTime() - b.at.getTime()).slice(0, limit);
}
