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
  /** 기간(일). 계속 먹어도 값은 남겨 둔다 (예전 버전 앱은 이 값만 본다). */
  days: number;
  /** 끝나는 날 없이 계속 먹어요. 예전 저장본에는 없고, 없으면 days만큼만 알린다. */
  ongoing?: boolean;
  sound: boolean;
  /** 먹었다고 누르지 않으면 10분 뒤 한 번 더 묻기 */
  followUp: boolean;
  /** 마지막으로 바꾼 때. 두 기기에서 같은 알림을 바꿨으면 더 나중 것을 쓴다. 예전 저장본에는 없다. */
  updatedAt?: string;
};

export const FOLLOW_UP_MINUTES = 10;
/** 다시 묻는 알림은 앞으로 이만큼만 잡는다. iOS 예약 한도 안에서 원래 알림이 더 멀리까지 닿게. */
const FOLLOW_UP_HOURS = 48;

/** 자기 전 알림을 이 시각 전(새벽)으로 잡으면 그 전날 밤 약으로 친다. */
const NIGHT_END = '04:00';
export const NIGHT_END_HOUR = 4;

/** 새벽으로 넘어간 자기 전 약인지 ("자기 전 00:30"은 그 전날 밤 약) */
export const isLateNight = (key: SlotKey, time: string) => key === 'bedtime' && time < NIGHT_END;

/** 그날(day) 먹을 때의 실제 시각. 새벽으로 넘어간 자기 전 약은 다음 날 새벽이다. */
export function doseTime(day: string, key: SlotKey, time: string): Date {
  const [y, m, d] = day.split('-').map(Number);
  const [hh, mm] = time.split(':').map(Number);
  return new Date(y, m - 1, d + (isLateNight(key, time) ? 1 : 0), hh, mm);
}

/** 하루 안에서 먹는 차례. 새벽으로 넘어간 자기 전 약은 맨 뒤로. */
const orderOf = (key: SlotKey, time: string) => `${isLateNight(key, time) ? 1 : 0}${time}`;

type State = {
  reminders: Reminder[];
  /** 날짜별로 먹었다고 표시한 "묶음:때" */
  taken: Record<string, string[]>;
};

const store = createStore<State>('reminders.v1', { reminders: [], taken: {} });
export const reminderStore = store;
export const useReminders = store.use;

/** 이 기기에서만 쓰는 알림 설정. 계정에 올리지 않는다 (기기마다 잠금 화면 사정이 다르다). */
type ReminderPrefs = {
  /** 알림 본문에 약 이름을 보인다. 끄면 "약 2개 · 식후 30분"처럼 보낸다. */
  showMedNames: boolean;
  /** 새로 만드는 알림의 때별 시각 ("08:30"). 시각 맞추기 화면에서 정한다. 없으면 SLOTS의 시각. 예전 저장본에는 없다. */
  defaultTimes?: Partial<Record<SlotKey, string>>;
};

const prefsStore = createStore<ReminderPrefs>('reminder-prefs.v1', { showMedNames: true });
export const reminderPrefs = prefsStore;
export const useReminderPrefs = prefsStore.use;

/** 알림에 약 이름 보이기. 바꾼 뒤 rescheduleAll로 예약한 알림 문구도 바꾼다. */
export function setShowMedNames(showMedNames: boolean) {
  return prefsStore.set((p) => ({ ...p, showMedNames }));
}

/** 새로 만드는 알림도 이 시각으로 시작하게 한다. null이면 처음 시각(SLOTS)으로 되돌린다. */
export function setDefaultTimes(defaultTimes: Partial<Record<SlotKey, string>> | null) {
  return prefsStore.set((p) => {
    const next = { ...p };
    if (defaultTimes && Object.keys(defaultTimes).length > 0) next.defaultTimes = defaultTimes;
    else delete next.defaultTimes;
    return next;
  });
}

const isTime = (time: unknown): time is string => typeof time === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(time);

/** 새 알림의 때별 시각. 시각 맞추기에서 정해 둔 것이 있으면 그것, 없으면 SLOTS의 시각. */
export function defaultSlotTime(key: SlotKey, defaultTimes = prefsStore.get().defaultTimes): string {
  const saved = defaultTimes?.[key];
  return isTime(saved) ? saved : SLOTS.find((s) => s.key === key)!.time;
}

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
    slots: SLOTS.map((s) => ({ key: s.key, time: defaultSlotTime(s.key), on: on.includes(s.key) })),
    basis,
    // 새로 만드는 알림은 오늘부터 센다 (약을 등록한 날이 아니라).
    startDate: dayKey(new Date()),
    days: groupDays(group) ?? 7,
    sound: true,
    followUp: true,
  };
}

export async function saveReminder(reminder: Reminder) {
  const isNew = !store.get().reminders.some((r) => r.groupId === reminder.groupId);
  await store.set((s) => ({
    ...s,
    reminders: [
      ...s.reminders.filter((r) => r.groupId !== reminder.groupId),
      { ...reminder, updatedAt: new Date().toISOString() },
    ],
  }));
  await logEvent('reminder', isNew ? '복약 알림을 만들었어요' : '복약 알림을 바꿨어요');
}

/** 먹는 법을 바꾼 뒤 알림 기간을 사용자에게 물어볼 일. */
export type PeriodQuestion =
  /** 계속 먹어요로 알리는 중인데 며칠 치를 새로 적었다 (계속 먹어요는 그대로 두었다) */
  | { kind: 'ongoing'; days: number }
  /** 새 며칠 치로 세면 기간이 이미 끝났다 */
  | { kind: 'ended'; days: number; end: string };

/**
 * 묶음의 먹는 법을 한 번에 바꾼 뒤 알림도 맞춘다. 바꾼 항목만 반영하고, 사용자가 바꿔 둔 시각은 그대로 둔다.
 * - 하루 횟수 → 켜는 때 (1번 아침, 2번 아침·저녁 …)
 * - 언제 → 복용 기준
 * - 며칠 치 → 기간. 다만 "계속 먹어요"는 묻지 않고 끄지 않는다.
 * 며칠 치를 바꿔서 기간을 다시 정할지 물어봐야 하면 그 내용을 돌려준다 (restartReminderPeriod로 바꾼다).
 */
export async function matchReminderToDosage(
  group: MedGroup,
  changed: { perDay?: number; timing?: string; days?: number },
  today = dayKey(new Date()),
): Promise<PeriodQuestion | null> {
  await store.ready();
  const reminder = store.get().reminders.find((r) => r.groupId === group.id);
  if (!reminder) return null;
  const next = { ...reminder };
  if (changed.timing) next.basis = changed.timing;
  // 취침 전으로(또는 취침 전에서) 바뀌면 하루 1번 약은 켜는 때도 바뀐다.
  const bedtimeChanged = next.basis !== reminder.basis && [next.basis, reminder.basis].includes('취침 전');
  const perDay = changed.perDay ?? groupPerDay(group);
  if (changed.perDay !== undefined || (bedtimeChanged && perDay <= 1)) {
    const on = slotsFor(perDay, next.basis);
    next.slots = reminder.slots.map((slot) => ({ ...slot, on: on.includes(slot.key) }));
  }
  let question: PeriodQuestion | null = null;
  if (changed.days !== undefined) {
    // 계속 먹어요여도 days는 바꿔 둔다 (예전 버전 앱은 이 값만 본다).
    next.days = groupDays(group) ?? reminder.days;
    if (next.ongoing) question = { kind: 'ongoing', days: next.days };
    else if (periodEnded(next, today)) question = { kind: 'ended', days: next.days, end: endDay(next)! };
  }
  if (JSON.stringify(next) !== JSON.stringify(reminder)) await saveReminder(next);
  return question;
}

/** 알림 기간을 오늘부터 days일로 다시 정한다 ("계속 먹어요"는 끈다). */
export async function restartReminderPeriod(groupId: string, days: number, today = dayKey(new Date())) {
  await store.ready();
  const reminder = store.get().reminders.find((r) => r.groupId === groupId);
  if (!reminder) return;
  const next: Reminder = { ...reminder, startDate: today, days };
  delete next.ongoing;
  await saveReminder(next);
}

/** 묶음에 복약 알림 설정이 있는지 */
export const hasReminder = (groupId: string) => store.get().reminders.some((r) => r.groupId === groupId);

export function removeReminder(groupId: string) {
  return store.set((s) => ({ ...s, reminders: s.reminders.filter((r) => r.groupId !== groupId) }));
}

type Period = Pick<Reminder, 'startDate' | 'days' | 'ongoing'>;

/** 마지막 날 "2026-12-19". 계속 먹으면 null */
export function endDay(period: Period): string | null {
  return period.ongoing ? null : addDays(period.startDate, period.days - 1);
}

/** "12월 13일 ~ 12월 15일", 계속 먹으면 "12월 13일부터 계속" */
export function periodText(period: Period): string {
  const end = endDay(period);
  return end === null
    ? `${formatDay(period.startDate)}부터 계속`
    : `${formatDay(period.startDate)} ~ ${formatDay(end)}`;
}

/** 기간이 이미 끝났는지 (today: "2026-12-15") */
export function periodEnded(period: Period, today: string): boolean {
  const end = endDay(period);
  return end !== null && end < today;
}

function isActiveOn(reminder: Reminder, day: string): boolean {
  const end = endDay(reminder);
  return day >= reminder.startDate && (end === null || day <= end);
}

/** 약통에 남은 묶음의 알림 중 지금도 울리는 것(켠 때가 있고 기간이 안 끝난 것) */
function liveReminders(state: State, groups: { id: string }[], today: string): Reminder[] {
  const ids = new Set(groups.map((g) => g.id));
  return state.reminders.filter((r) => ids.has(r.groupId) && r.slots.some((s) => s.on) && !periodEnded(r, today));
}

/** 약통에 남은 묶음의 알림 중 지금도 울리는 것(켠 때가 있고 기간이 안 끝난 것)이 있는지 */
export function hasLiveReminder(state: State, groups: { id: string }[], today: string): boolean {
  return liveReminders(state, groups, today).length > 0;
}

/** 시각 맞추기 화면의 때 하나(아침 등)와 그 때를 켠 묶음들 */
export type TimeGroup = {
  key: SlotKey;
  label: string;
  /** 그 때를 켠 묶음과 지금 시각. 이른 시각부터, 같으면 약통 순서대로. */
  members: { groupId: string; time: string; basis: string }[];
  /** 처음 고를 시각: 가장 많은 묶음이 쓰는 시각. 같으면 하루 안에서 이른 것 (새벽 자기 전 약은 늦은 것으로 친다). */
  suggested: string;
  /** 묶음마다 시각이 달라 나뉘어 있는지 */
  split: boolean;
};

/**
 * 때별로 지금도 울리는 알림의 묶음과 시각. 그 때를 켠 묶음이 하나도 없는 때는 뺀다.
 * 기간이 끝났거나 약통에서 지운 묶음의 알림은 맞출 일이 없어 뺀다.
 */
export function timeGroups(state: State, groups: { id: string }[], today: string): TimeGroup[] {
  const order = new Map(groups.map((g, i) => [g.id, i]));
  const live = liveReminders(state, groups, today);
  const result: TimeGroup[] = [];
  for (const { key, label } of SLOTS) {
    const members = live
      .flatMap((r) =>
        r.slots.filter((s) => s.key === key && s.on).map((s) => ({ groupId: r.groupId, time: s.time, basis: r.basis })),
      )
      .sort(
        (a, b) =>
          orderOf(key, a.time).localeCompare(orderOf(key, b.time)) || order.get(a.groupId)! - order.get(b.groupId)!,
      );
    if (members.length === 0) continue;
    const counts = new Map<string, number>();
    members.forEach((m) => counts.set(m.time, (counts.get(m.time) ?? 0) + 1));
    // members가 이른 시각부터라 같은 수면 먼저 나온(이른) 시각이 남는다.
    let suggested = members[0].time;
    counts.forEach((n, time) => {
      if (n > counts.get(suggested)!) suggested = time;
    });
    result.push({ key, label, members, suggested, split: counts.size > 1 });
  }
  return result;
}

/** 때 하나를 이 시각으로 맞출 묶음들 */
export type TimeAlignment = { key: SlotKey; time: string; groupIds: string[] };

/**
 * 고른 묶음의 그 때 시각만 바꾼다. 켜고 끔·복용 기준·기간·소리·다시 묻기는 그대로 둔다.
 * 실제로 시각이 바뀐 알림만 updatedAt을 새로 적어 두 기기 동기화에서 이 변경이 이기게 한다.
 * 먹었다는 표시는 "묶음:때"로 적어 두어 시각이 바뀌어도 그대로 남는다.
 */
export function applyTimeAlignment(
  reminders: Reminder[],
  changes: TimeAlignment[],
  updatedAt: string,
): { reminders: Reminder[]; changed: number } {
  let changed = 0;
  const next = reminders.map((reminder) => {
    let touched = false;
    const slots = reminder.slots.map((slot) => {
      const change = changes.find((c) => c.key === slot.key && c.groupIds.includes(reminder.groupId));
      if (!change || !slot.on || !isTime(change.time) || slot.time === change.time) return slot;
      touched = true;
      return { ...slot, time: change.time };
    });
    if (!touched) return reminder;
    changed++;
    return { ...reminder, slots, updatedAt };
  });
  return { reminders: next, changed };
}

/** 시각 맞추기: 한 번에 저장하고 기록을 하나 남긴다. 바뀐 알림 수를 돌려준다 (예약은 부른 쪽에서 맞춘다). */
export async function alignReminderTimes(changes: TimeAlignment[]): Promise<number> {
  let changed = 0;
  await store.set((s) => {
    const result = applyTimeAlignment(s.reminders, changes, new Date().toISOString());
    changed = result.changed;
    return result.changed > 0 ? { ...s, reminders: result.reminders } : s;
  });
  if (changed > 0) await logEvent('reminder', '복약 알림 시각을 맞췄어요');
  return changed;
}

const takenKey = (groupId: string, slot: SlotKey) => `${groupId}:${slot}`;

/** 오늘(또는 그날) 먹을 때 하나. 같은 때·같은 시각의 여러 묶음을 하나로 모은다. */
export type DoseSlot = {
  /** 화면 key로 쓰는 값 ("morning-0830") */
  id: string;
  key: SlotKey;
  label: string;
  time: string;
  groupIds: string[];
  done: boolean;
};

/**
 * 그날 먹을 때들. 약통에서 지운 묶음의 알림은 뺀다.
 * 같은 때라도 묶음마다 시각이 다르면(공복 약 아침 06:30, 식후 약 아침 08:30) 칸을 나눈다.
 * 한 칸에 모으면 06:30에 먹었다고 누를 때 08:30 약까지 먹은 것으로 표시되고 그 알림이 빠진다.
 */
export function dosesOn(state: State, day: string, groups: { id: string }[]): DoseSlot[] {
  const ids = new Set(groups.map((g) => g.id));
  const taken = new Set(state.taken[day] ?? []);
  const byTime = new Map<string, DoseSlot>();
  for (const reminder of state.reminders) {
    if (!ids.has(reminder.groupId) || !isActiveOn(reminder, day)) continue;
    for (const slot of reminder.slots) {
      if (!slot.on) continue;
      const id = `${slot.key}-${slot.time.replace(':', '')}`;
      const dose = byTime.get(id) ?? {
        id,
        key: slot.key,
        label: slotLabel(slot.key),
        time: slot.time,
        groupIds: [],
        done: true,
      };
      if (!dose.groupIds.includes(reminder.groupId)) dose.groupIds.push(reminder.groupId);
      dose.done &&= taken.has(takenKey(reminder.groupId, slot.key));
      byTime.set(id, dose);
    }
  }
  return [...byTime.values()].sort((a, b) => orderOf(a.key, a.time).localeCompare(orderOf(b.key, b.time)));
}

/**
 * "○○ 약 먹었어요" 버튼이 가리킬 때: 시각이 이미 된 것 중 아직 안 먹은 가장 늦은 때.
 * 그런 때가 없으면(아직 첫 때 전) 다음에 올 안 먹은 때. 그보다 이른, 놓친 때는 칸을 눌러 표시한다.
 */
export function currentDose(doses: DoseSlot[], day: string, now: Date): DoseSlot | undefined {
  const undone = doses.filter((d) => !d.done);
  const due = undone.filter((d) => doseTime(day, d.key, d.time) <= now);
  return due.at(-1) ?? undone[0];
}

/** 아직 오지 않은 가장 가까운 때의 시각 (ms). 그때 화면을 다시 그려 버튼 대상을 바꾼다. */
export function nextDoseAt(doses: DoseSlot[], day: string, now: Date): number | null {
  const times = doses.map((d) => doseTime(day, d.key, d.time).getTime()).filter((t) => t > now.getTime());
  return times.length > 0 ? Math.min(...times) : null;
}

/**
 * 지금 챙길 복약 날짜. 보통은 오늘이고, 새벽(04시 전)에 어젯밤 몫의 새벽 자기 전 약이 있으면 어제로 친다.
 * 그래야 "자기 전 00:30" 약을 그 전날 칸에서 먹었다고 표시할 수 있다.
 */
export function doseDayNow(state: State, groups: { id: string }[], now: Date): string {
  const today = dayKey(now);
  if (now.getHours() >= NIGHT_END_HOUR) return today;
  const yesterday = addDays(today, -1);
  const ids = new Set(groups.map((g) => g.id));
  const lateNight = state.reminders.some(
    (r) => ids.has(r.groupId) && isActiveOn(r, yesterday) && r.slots.some((s) => s.on && isLateNight(s.key, s.time)),
  );
  return lateNight ? yesterday : today;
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

/** 먹었다는 표시를 되돌린다. 아직 오지 않은 알림은 다시 예약하면 되살아난다. */
export async function unmarkTaken(day: string, slot: SlotKey, groupIds: string[]) {
  const remove = new Set(groupIds.map((id) => takenKey(id, slot)));
  await store.set((s) => ({ ...s, taken: { ...s.taken, [day]: (s.taken[day] ?? []).filter((k) => !remove.has(k)) } }));
  // 기록에 "먹었어요"만 남아 있지 않게, 되돌린 것도 적는다.
  await logEvent('reminder', `${slotLabel(slot)} 약 먹었다는 표시를 지웠어요`);
}

/** 알림에 실어 보내는 값. "먹었어요"를 누르면 이것으로 표시한다. */
export type DoseData = { day: string; slot: SlotKey; groupIds: string[] };

/** 예약할 알림 하나. id는 같은 알림이면 늘 같다 ("dose:2026-12-15:morning:0800", 다시 묻기는 끝에 ":f"). */
export type PlannedNotification = {
  id: string;
  at: Date;
  title: string;
  body: string;
  sound: boolean;
  /** 복약 알림이면 그때의 약. 이어 받기 안내 알림에는 없다. */
  dose?: DoseData & { followUp: boolean };
};

const doseId = (day: string, slot: SlotKey, time: string) => `dose:${day}:${slot}:${time.replace(':', '')}`;
/** 복약 알림의 다시 묻기 알림 id */
export const followUpId = (id: string) => `${id}:f`;
/** 예약이 한도에서 잘렸을 때, 마지막 알림 뒤에 앱을 열어 달라고 하는 알림 */
export const CONTINUE_ID = 'dose:continue';
export const isPlannedId = (id: string) => id.startsWith('dose:');

const later = (a: string, b: string) => (a > b ? a : b);

/**
 * 앞으로 울릴 알림 목록. 같은 시각에 울릴 여러 묶음은 알림 하나로 합치고, 이미 먹었다고 표시한 때는 뺀다.
 * showMedNames를 끄면 잠금 화면에 약 이름이 보이지 않게 본문에 약 수만 넣는다.
 * iOS는 예약 알림을 64개까지만 두므로 가까운 것부터 limit개만 돌려준다. 다시 묻기는 가까운 이틀치만 잡아
 * 원래 알림이 더 멀리까지 닿게 하고, 그래도 잘리면 마지막 알림 조금 뒤에 앱을 열어 달라는 알림을 하나 더 넣는다.
 */
export function planNotifications(
  state: State,
  groups: MedGroup[],
  now: Date,
  limit = 60,
  { showMedNames = true }: { showMedNames?: boolean } = {},
): PlannedNotification[] {
  /** 알림 본문의 약 부분: 약 이름, 또는 이름을 숨기면 "약 N개" */
  const medsText = (meds: MedGroup['meds']) => (showMedNames ? groupSummary(meds) : `약 ${meds.length}개`);
  const byId = new Map<string, PlannedNotification>();
  const followUpUntil = now.getTime() + FOLLOW_UP_HOURS * 3_600_000;
  // 어젯밤 몫의 새벽 자기 전 약이 아직 남았을 수 있어 하루 전부터 본다.
  const from = addDays(dayKey(now), -1);
  /** 계획을 본 날보다 뒤에도 알림이 이어지는지 */
  let more = false;
  for (const reminder of state.reminders) {
    const group = groups.find((g) => g.id === reminder.groupId);
    const slots = reminder.slots.filter((s) => s.on);
    if (!group || slots.length === 0) continue;
    const end = endDay(reminder);
    const first = later(reminder.startDate, from);
    // 하루에 알림이 하나 이상이므로 limit + 3일이면 잘리는지 알기에 넉넉하다 (계속 먹는 약도 여기서 멈춘다).
    const span = limit + 3;
    for (let i = 0; i < span; i++) {
      const day = addDays(first, i);
      if (end !== null && day > end) break;
      if (i === span - 1 && (end === null || day < end)) more = true;
      const taken = new Set(state.taken[day] ?? []);
      for (const slot of slots) {
        if (taken.has(takenKey(reminder.groupId, slot.key))) continue;
        const at = doseTime(day, slot.key, slot.time);
        const id = doseId(day, slot.key, slot.time);
        const times = [{ id, at, followUp: false }];
        const followAt = new Date(at.getTime() + FOLLOW_UP_MINUTES * 60_000);
        if (reminder.followUp && followAt.getTime() <= followUpUntil) {
          times.push({ id: followUpId(id), at: followAt, followUp: true });
        }
        for (const t of times) {
          if (t.at <= now) continue;
          const existing = byId.get(t.id);
          if (existing) {
            existing.dose!.groupIds.push(reminder.groupId);
            existing.sound ||= reminder.sound;
            continue;
          }
          const label = slotLabel(slot.key);
          byId.set(t.id, {
            id: t.id,
            at: t.at,
            title: t.followUp ? `${label} 약 드셨나요?` : `${label} 약 먹을 시간이에요`,
            body: `${medsText(group.meds)} · ${reminder.basis}`,
            sound: reminder.sound,
            dose: { day, slot: slot.key, groupIds: [reminder.groupId], followUp: t.followUp },
          });
        }
      }
    }
  }
  // 여러 묶음이 합쳐진 알림은 문구를 "약 N개"로 바꾼다.
  const all = [...byId.values()]
    .map((n) => {
      if (n.dose!.groupIds.length < 2) return n;
      const meds = groups.filter((g) => n.dose!.groupIds.includes(g.id)).flatMap((g) => g.meds);
      return { ...n, body: medsText(meds) };
    })
    .sort((a, b) => a.at.getTime() - b.at.getTime());
  const planned = all.slice(0, limit);
  const last = planned.at(-1);
  if (last && (more || all.length > limit)) {
    planned.push({
      id: CONTINUE_ID,
      at: new Date(last.at.getTime() + 60_000),
      title: '복약 알림',
      body: '알림을 이어 받으려면 알록을 한 번 열어 주세요',
      sound: false,
    });
  }
  return planned;
}
