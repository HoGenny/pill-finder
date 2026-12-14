import AsyncStorage from '@react-native-async-storage/async-storage';
import { Alert, AppState, Platform, type NativeEventSubscription } from 'react-native';

import type { MedGroup } from '@/lib/cabinet';
import type { Reminder } from '@/lib/reminders';
import { createStore, onStoreChange, onStoreCorrupt, stores } from '@/lib/store';
import { supabase } from '@/lib/supabase';

/**
 * 내 약통과 복약 알림 설정을 계정(Supabase user_data 표)에 백업하고 다른 기기와 맞춘다.
 * 기기에 먼저 저장하고 나중에 올리는 방식이라, 인터넷이 없어도 앱은 그대로 쓸 수 있다.
 *
 * 키마다 "마지막으로 맞춘 서버 시각"과 "그 뒤 기기에서 바꿨는지", 그리고 그때 맞춘 값(base)을 기억한다.
 * - 서버만 바뀜 → 서버 것을 받는다 (다른 기기에서 지운 것도 반영)
 * - 기기만 바뀜 → 올린다
 * - 둘 다 바뀜 → base와 견줘 양쪽에서 바뀐 것만 합쳐서 올린다 (한쪽에서 지운 약·알림, 되돌린 복약 표시는 그대로 지운다)
 * - 이 계정으로 처음 맞춤(base 없음) → 둘을 모두 남기고 합쳐서 올린다
 * 올릴 때는 받을 때 본 서버 시각이 그대로일 때만 고친다 (그사이 다른 기기가 올렸으면 다시 받아 합친 뒤 올린다).
 * 서버에 올리는 값의 모양은 그대로라 예전 버전 앱도 읽을 수 있다.
 * 이 기기가 다른 계정과 맞추던 중이었다면 기기 것을 새 계정에 합치지 않고, 새 계정의 백업으로 바꾼다.
 * 이때 기기에 내 약통·알림이 남아 있으면 지우기 전에 사용자에게 묻는다.
 */
export const SYNCED_KEYS = ['cabinet.v1', 'reminders.v1'] as const;
type SyncedKey = (typeof SYNCED_KEYS)[number];

/**
 * base: syncedAt에 서버와 맞춘 값. 양쪽에서 바뀌었을 때 무엇을 지우고 더했는지 알려고 남긴다.
 * 예전 버전에서 맞춘 기록에는 없고, 없으면 둘을 모두 남겨 합친다.
 */
type KeyMeta = { syncedAt: string; dirty: boolean; base?: unknown };
/**
 * formerUserId: 이 앱 밖에서 로그인이 끊겨 잊은 계정 (forgetAccount의 onlyFor).
 * 그 계정으로 다시 로그인하면 처음 맞추는 것으로 치지 않고 끊기기 전처럼 이어서 맞춘다 (다른 기기에서 지운 약이 되살아나지 않게).
 */
type Meta = {
  userId: string;
  keys: Partial<Record<SyncedKey, KeyMeta>>;
  lastSyncAt: string;
  formerUserId?: string;
};

const EMPTY_META: Meta = { userId: '', keys: {}, lastSyncAt: '' };
const meta = createStore<Meta>('sync.meta.v1', EMPTY_META);
export const useSyncMeta = meta.use;

const isSynced = (key: string): key is SyncedKey => (SYNCED_KEYS as readonly string[]).includes(key);

/**
 * 서버 시각이 같은지. 서버는 '…+00:00', 기기는 '…Z'처럼 같은 시각을 다르게 적을 수 있어 숫자로도 비교한다.
 */
export function sameTime(a: string | undefined, b: string | undefined): boolean {
  if (!a || !b) return false;
  if (a === b) return true;
  const x = Date.parse(a);
  const y = Date.parse(b);
  return !Number.isNaN(x) && x === y;
}

type ReminderState = { reminders: Reminder[]; taken: Record<string, string[]> };

/** 키 순서와 상관없이 같은 값인지 (base와 견줄 때 쓴다) */
function same(a: unknown, b: unknown): boolean {
  const sorted = (_key: string, value: unknown) =>
    value && typeof value === 'object' && !Array.isArray(value)
      ? Object.fromEntries(Object.entries(value).sort(([x], [y]) => (x < y ? -1 : x > y ? 1 : 0)))
      : value;
  return JSON.stringify(a, sorted) === JSON.stringify(b, sorted);
}

/**
 * 항목마다 합친다. base가 있으면 한쪽만 바꾼 항목은 바꾼 쪽을 따르고(지운 것도), 양쪽에서 고친 항목은 더 나중에 고친 것을 쓴다.
 * 한쪽은 지우고 다른 쪽은 고쳤으면 지운 쪽을 따른다 (지운 약이 되살아나지 않게).
 * base가 없으면(처음 맞춤) 둘을 모두 남기고, 같은 항목은 더 나중에 고친 것을 쓴다.
 */
function mergeItems<T>(
  mine: T[],
  theirs: T[],
  base: T[] | undefined,
  idOf: (item: T) => string,
  stampOf: (item: T) => string,
): T[] {
  const byId = (list: T[]) => new Map(list.map((item) => [idOf(item), item]));
  const local = byId(mine);
  const remote = byId(theirs);
  const old = base && byId(base);
  // 같은 시각이면 이 기기 것을 쓴다.
  const newer = (a: T, b: T) => (stampOf(b) > stampOf(a) ? b : a);
  const merged: T[] = [];
  for (const id of new Set([...local.keys(), ...remote.keys()])) {
    const a = local.get(id);
    const b = remote.get(id);
    let pick: T | undefined;
    if (!old) pick = a && b ? newer(a, b) : (a ?? b);
    else if (same(a, old.get(id))) pick = b;
    else if (same(b, old.get(id))) pick = a;
    else pick = a && b ? newer(a, b) : undefined;
    if (pick) merged.push(pick);
  }
  return merged;
}

/**
 * 먹었다는 표시를 날짜마다 합친다. base가 있으면 한쪽에서 새로 누른 것은 더하고, 한쪽에서 되돌린 것(과 지난 날짜를 정리한 것)은 뺀다.
 * base가 없으면 둘을 모두 남긴다.
 */
function mergeTaken(
  mine: Record<string, string[]>,
  theirs: Record<string, string[]>,
  base: Record<string, string[]> | undefined,
): Record<string, string[]> {
  const taken: Record<string, string[]> = {};
  for (const day of new Set([...Object.keys(mine), ...Object.keys(theirs)])) {
    const local = new Set(mine[day] ?? []);
    const remote = new Set(theirs[day] ?? []);
    const old = new Set(base?.[day] ?? []);
    const keys = [...new Set([...local, ...remote])].filter(
      (key) => !base || (local.has(key) && remote.has(key)) || !old.has(key),
    );
    if (keys.length > 0) taken[day] = keys;
  }
  return taken;
}

/** 먹었다는 표시 "묶음:때"의 묶음 */
const takenGroup = (key: string) => key.slice(0, key.lastIndexOf(':'));

const groupStamp = (g: MedGroup) => g.updatedAt ?? g.createdAt ?? '';
const reminderStamp = (r: Reminder) => r.updatedAt ?? '';

/**
 * 두 기기에서 따로 바꾼 값을 합친다.
 * base: 마지막으로 맞춘 값 (모르면 undefined). groups: 합친 내 약통. 주면 거기 없는 묶음의 알림·복약 표시는 뺀다.
 */
export function merge(
  key: SyncedKey,
  local: unknown,
  remote: unknown,
  base?: unknown,
  groups?: { id: string }[],
): unknown {
  if (key === 'cabinet.v1') {
    return mergeItems(
      (local as MedGroup[]) ?? [],
      (remote as MedGroup[]) ?? [],
      base as MedGroup[] | undefined,
      (g) => g.id,
      groupStamp,
    ).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }
  const empty: ReminderState = { reminders: [], taken: {} };
  const mine = { ...empty, ...(local as ReminderState | undefined) };
  const theirs = { ...empty, ...(remote as ReminderState | undefined) };
  const old = base as ReminderState | undefined;
  let reminders = mergeItems(mine.reminders, theirs.reminders, old?.reminders, (r) => r.groupId, reminderStamp);
  let taken = mergeTaken(mine.taken, theirs.taken, old?.taken);
  if (groups) {
    const ids = new Set(groups.map((g) => g.id));
    reminders = reminders.filter((r) => ids.has(r.groupId));
    taken = Object.fromEntries(
      Object.entries(taken)
        .map(([day, keys]) => [day, keys.filter((k) => ids.has(takenGroup(k)))] as const)
        .filter(([, keys]) => keys.length > 0),
    );
  }
  // 나중 버전에서 더한 필드가 있으면 남긴다.
  return { ...theirs, ...mine, reminders, taken };
}

let userId: string | null = null;
/** startSync·stopSync를 부를 때마다 늘린다. 기다리는 사이 다시 불렸으면 앞의 것은 그만둔다. */
let generation = 0;
let appState: NativeEventSubscription | null = null;
let pushTimer: ReturnType<typeof setTimeout> | null = null;
let running: Promise<boolean> | null = null;
/** 맞추는 중에 다시 맞추라는 요청이 왔는지 (끝나고 한 번 더 한다) */
let again = false;
let lastPull = 0;
/** 키마다 기기에서 바꾼 횟수. 올리는 사이 또 바뀌었는지 알려고 센다. */
const changes: Record<SyncedKey, number> = { 'cabinet.v1': 0, 'reminders.v1': 0 };
/** 다른 기기와 올리는 때가 겹쳐 다시 받아 합치는 횟수. 넘으면 다음 기회에 한다. */
const MAX_CONFLICT_RETRIES = 3;
/** 계정에서 받은 값을 기기에 넣은 뒤 부른다 (알림 다시 예약 등). _layout에서 정한다. */
let afterPull: () => void = () => {};

export function setAfterPull(callback: () => void) {
  afterPull = callback;
}

// 로그인 여부와 상관없이 기기에서 바꾼 것을 기록한다. 로그아웃 중에 바꾼 것도 같은 계정으로 다시 로그인하면 올린다.
onStoreChange((key) => {
  if (!isSynced(key)) return;
  changes[key] += 1;
  meta
    .set((m) => ({
      ...m,
      keys: { ...m.keys, [key]: { ...m.keys[key], syncedAt: m.keys[key]?.syncedAt ?? '', dirty: true } },
    }))
    .catch((error) => console.warn('동기화 기록을 저장하지 못했어요', error));
  if (!userId) return;
  if (pushTimer) clearTimeout(pushTimer);
  pushTimer = setTimeout(syncNow, 2000);
});

// 기기에 저장된 값이 깨져 처음 값으로 시작했으면, 마지막으로 맞춘 기록을 버린다.
// 그러면 다음에 맞출 때 처음 맞추는 것처럼 계정 백업과 둘 다 남겨 합친다 (빈 값으로 백업을 덮어쓰지 않게).
onStoreCorrupt((key) => {
  if (!isSynced(key)) return;
  meta
    .set((m) => {
      const keys = { ...m.keys };
      delete keys[key];
      return { ...m, keys };
    })
    .catch((error) => console.warn('동기화 기록을 저장하지 못했어요', error));
});

/** 올린 줄의 서버 시각. 서버가 적은 그대로의 시각을 기억해야 다음에 서버 값과 바로 비교할 수 있다. */
type SavedRow = { key: string; updated_at: string };

/**
 * 받을 때 본 서버 줄이 그대로일 때만 올린다 (seen: 그때 본 서버 시각, 줄이 없었으면 null).
 * 그사이 다른 기기가 먼저 올렸으면 고치지 않는다: 덮어쓰면 그 기기에서 바꾼 것이 사라진다.
 * 올리고 나서 true, 겹쳤으면 'conflict' (다시 받아 합친다). 로그아웃했거나 계정이 바뀌어 올리지 않았으면 false, 실패하면 던진다.
 */
async function push(id: string, keys: SyncedKey[], seen: Map<SyncedKey, string | null>): Promise<boolean | 'conflict'> {
  if (!supabase || userId !== id) return false;
  let conflict = false;
  for (const key of keys) {
    if (userId !== id) return false;
    const before = changes[key];
    const value = stores.get(key)?.get();
    const expected = seen.get(key) ?? null;
    let now = new Date().toISOString();
    // 새 시각이 본 시각과 같으면 겹쳤는지 알 수 없다: 1ms 뒤로 적는다.
    if (sameTime(now, expected ?? undefined)) now = new Date(Date.parse(now) + 1).toISOString();
    let saved: SavedRow | undefined;
    if (expected === null) {
      // 서버에 줄이 없었다: 새로 만든다. 그사이 다른 기기가 만들었으면(같은 키가 이미 있음) 겹친 것이다.
      const { data, error } = await supabase
        .from('user_data')
        .insert({ user_id: id, key, value, updated_at: now })
        .select('key, updated_at');
      if (error && error.code !== '23505') throw error;
      saved = (data as SavedRow[] | null)?.[0];
    } else {
      const { data, error } = await supabase
        .from('user_data')
        .update({ value, updated_at: now })
        .eq('user_id', id)
        .eq('key', key)
        .eq('updated_at', expected)
        .select('key, updated_at');
      if (error) throw error;
      saved = (data as SavedRow[] | null)?.[0];
    }
    if (userId !== id) return false;
    if (!saved) {
      conflict = true;
      // 올리지 못했으니 바뀐 표시를 남긴다. 줄을 새로 만들다 겹쳤으면 지난 base는 지금 서버 줄과 상관없으니 버린다
      // (다음에 둘 다 남겨 합친다).
      await meta.set((m) => ({
        ...m,
        keys: {
          ...m.keys,
          [key]:
            expected === null ? { syncedAt: '', dirty: true } : { ...m.keys[key], syncedAt: expected, dirty: true },
        },
      }));
      continue;
    }
    // 올리는 사이 또 바뀌었으면 바뀐 표시를 남겨 다음에 다시 올린다.
    const dirty = changes[key] !== before;
    const syncedAt = saved.updated_at ?? now;
    await meta.set((m) => ({
      ...m,
      keys: { ...m.keys, [key]: { syncedAt, dirty, base: value } },
      lastSyncAt: new Date().toISOString(),
    }));
  }
  return conflict ? 'conflict' : true;
}

/**
 * 받고 올리기를 마치면 true. 로그아웃했거나 계정이 바뀌어 그만뒀으면 false, 실패하면 던진다.
 * 올리는 사이 다른 기기가 먼저 올렸으면 'conflict' (다시 받아 합친다).
 * 기기 저장소를 읽지 못했으면 ready()가 던져서, 빈 값을 합치거나 올리지 않는다.
 */
async function pull(id: string): Promise<boolean | 'conflict'> {
  if (!supabase) return false;
  await meta.ready();
  await Promise.all(SYNCED_KEYS.map((key) => stores.get(key)?.ready()));
  const { data, error } = await supabase.from('user_data').select('key, value, updated_at').eq('user_id', id);
  if (error) throw error;
  // 받는 사이 로그아웃했거나 다른 계정으로 바뀌었으면 그만둔다.
  if (userId !== id) return false;
  const remote = new Map(data.map((row) => [row.key as string, row as { value: unknown; updated_at: string }]));

  const toPush: SyncedKey[] = [];
  /** 받을 때 본 서버 시각 (줄이 없었으면 null). 올릴 때 서버가 그대로인지 이것으로 확인한다. */
  const seen = new Map<SyncedKey, string | null>(SYNCED_KEYS.map((key) => [key, remote.get(key)?.updated_at ?? null]));
  let changedLocal = false;
  try {
    for (const key of SYNCED_KEYS) {
      const store = stores.get(key);
      if (!store) continue;
      // 키를 하나 넣는 사이 로그아웃하거나 기기 데이터를 지웠으면, 다음 키는 넣지 않는다.
      if (userId !== id) break;
      const row = remote.get(key);
      const known = meta.get().keys[key];
      const serverChanged = !sameTime(row?.updated_at, known?.syncedAt);
      if (!row) {
        toPush.push(key);
      } else if (!known || (known.dirty && serverChanged)) {
        // 내 약통을 먼저 맞추므로, 알림을 합칠 때는 합친 내 약통에 남은 묶음만 남긴다.
        const groups = key === 'reminders.v1' ? (stores.get('cabinet.v1')?.get() as MedGroup[] | undefined) : undefined;
        await store.set((current) => merge(key, current, row.value, known?.base, groups), { fromSync: true });
        changedLocal = true;
        // 이제 기기 값은 서버 값에 기기에서 바꾼 것을 더한 것이다: 서버 값을 base로 삼고 올릴 것이 남았다고 적는다.
        // 올리지 못하고 끝나도, 다음에 합칠 때 옛 base와 견줘 다른 기기에서 지운 것을 되살리지 않는다.
        if (userId === id) {
          await meta.set((m) => ({
            ...m,
            keys: { ...m.keys, [key]: { syncedAt: row.updated_at, dirty: true, base: row.value } },
          }));
        }
        toPush.push(key);
      } else if (serverChanged) {
        await store.set(() => row.value, { fromSync: true });
        await meta.set((m) => ({
          ...m,
          keys: { ...m.keys, [key]: { syncedAt: row.updated_at, dirty: false, base: row.value } },
        }));
        changedLocal = true;
      } else if (known.dirty) {
        toPush.push(key);
      }
    }
    const pushed = await push(id, toPush, seen);
    if (userId !== id) return false;
    if (pushed === 'conflict') return pushed;
    await meta.set((m) => ({ ...m, lastSyncAt: new Date().toISOString() }));
    return pushed;
  } finally {
    // 받은 것은 이미 기기에 들어갔으니, 그사이 로그아웃했거나 올리지 못했어도 알림은 다시 맞춘다.
    if (changedLocal) afterPull();
  }
}

/**
 * 지금 맞춘다. 이미 맞추는 중이면 그 작업이 끝난 뒤 한 번 더 맞추고, 그때까지 기다린다.
 * 받고 올리기를 마치면 true, 실패했거나 로그아웃·인터넷 없음으로 하지 못했으면 false (다음 기회에 다시 한다).
 */
export function syncNow(): Promise<boolean> {
  if (running) {
    again = true;
    return running;
  }
  running = (async () => {
    let ok = false;
    let conflicts = 0;
    do {
      again = false;
      const id = userId;
      if (!id) {
        ok = false;
        break;
      }
      const result = await pull(id).catch((err) => {
        console.warn('동기화 실패', err);
        return false;
      });
      if (result === 'conflict') {
        // 다른 기기가 먼저 올렸다: 그 값을 받아 다시 합친 뒤 올린다. 계속 겹치면 다음 기회에 한다.
        ok = false;
        conflicts += 1;
        if (conflicts <= MAX_CONFLICT_RETRIES) again = true;
      } else {
        ok = result;
      }
    } while (again);
    return ok;
  })().finally(() => {
    running = null;
    lastPull = Date.now();
  });
  return running;
}

/** 작업이 끝나거나 timeoutMs가 지날 때까지 기다린다. */
async function within(task: Promise<unknown>, timeoutMs: number) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  await Promise.race([task, new Promise<void>((resolve) => (timer = setTimeout(resolve, timeoutMs)))]);
  clearTimeout(timer);
}

/**
 * 지금 맞추는 작업이 있으면 끝날 때까지 기다린다 (로그아웃 뒤 기기 데이터를 지우기 전).
 * 인터넷 응답을 오래 기다리는 중이면 넘어간다: 로그아웃한 뒤에는 받은 것을 기기에 넣지 않는다.
 */
export async function waitForSync(timeoutMs = 5000) {
  if (running) await within(running, timeoutMs);
}

/**
 * 로그아웃하기 전에 아직 올리지 않은 것을 올려 본다. 인터넷이 없으면 오래 기다리지 않고 넘어간다
 * (올리지 못한 것은 기기에 남고, 같은 계정으로 다시 로그인하면 올린다).
 */
export async function flushSync(timeoutMs = 3000) {
  if (!userId) return;
  if (pushTimer) clearTimeout(pushTimer);
  pushTimer = null;
  if (SYNCED_KEYS.some((key) => meta.get().keys[key]?.dirty)) await within(syncNow(), timeoutMs);
}

/**
 * 계정을 바꿀 때 기기의 내 약통·알림을 새 계정에 합칠지 묻는다. 같은 계정으로 겹쳐 불리면 한 번만 묻는다.
 * unsynced: 앞 계정에 아직 올리지 못한 것이 있는지 (없어도 기기에 내용이 남아 있으면 묻는다)
 */
let asking: { id: string; answer: Promise<boolean> } | null = null;
function askMerge(id: string, unsynced: boolean): Promise<boolean> {
  if (asking?.id === id) return asking.answer;
  const title = unsynced ? '이 기기에 백업하지 않은 내용이 있어요' : '이 기기에 앞 계정의 내 약통이 있어요';
  const message = unsynced
    ? '앞서 쓰던 계정에 아직 올리지 못한 내용이 있어요. 이 기기의 내 약통·알림을 모두 이 계정에 합칠까요? 합치지 않으면 이 기기에서 지워지고 이 계정의 내용으로 바뀌어요.'
    : '앞서 로그인했던 계정의 내 약통·알림이 이 기기에 남아 있어요. 이 계정에 합칠까요? 합치지 않으면 이 기기에서 지워지고 이 계정의 내용으로 바뀌어요. 앞 계정이 남아 있다면 그 계정으로 다시 로그인해 받을 수 있어요.';
  const answer =
    Platform.OS === 'web'
      ? Promise.resolve(!!globalThis.confirm?.(`${title}\n\n${message}`))
      : new Promise<boolean>((resolve) =>
          Alert.alert(
            title,
            message,
            [
              { text: '지우고 바꾸기', style: 'destructive', onPress: () => resolve(false) },
              { text: '이 계정에 합치기', onPress: () => resolve(true) },
            ],
            { cancelable: false },
          ),
        );
  asking = { id, answer };
  return answer.finally(() => {
    if (asking?.answer === answer) asking = null;
  });
}

/** 계정을 바꿀 때 함께 지우는 이 기기 전용 기록: 지난 알림, 이미 알린 회수 (받아 둔 회수 목록은 남긴다). */
async function resetLocalHistory() {
  await (stores.get('history.v1')?.reset() ?? AsyncStorage.removeItem('history.v1'));
  const recalls = stores.get('recalls.v1');
  if (recalls) await recalls.set((s) => ({ ...(s as object), notified: [], pushed: [] }), { fromSync: true });
  else await AsyncStorage.removeItem('recalls.v1');
}

/** 기기에 저장된 값. 아직 저장소를 만들지 않은 키는 기기 저장소에서 바로 읽는다. */
async function localValue(key: SyncedKey): Promise<unknown> {
  const store = stores.get(key);
  if (store) {
    await store.ready();
    return store.get();
  }
  try {
    const raw = await AsyncStorage.getItem(key);
    return raw ? JSON.parse(raw) : undefined;
  } catch {
    return undefined;
  }
}

/** 이 기기에 내 약통이나 복약 알림이 하나라도 있는지 */
async function hasLocalData(): Promise<boolean> {
  const [groups, reminders] = await Promise.all(SYNCED_KEYS.map(localValue));
  const count = (list: unknown) => (Array.isArray(list) ? list.length : 0);
  return count(groups) > 0 || count((reminders as Partial<ReminderState> | undefined)?.reminders) > 0;
}

/** 로그인(가입 완료)한 뒤 부른다. 바뀔 때마다 올리고, 앱으로 돌아올 때 받는다. */
export async function startSync(id: string) {
  stopSync();
  const gen = generation;
  // 앞 계정으로 맞추던 작업이 있으면 끝나길 기다린다 (userId가 비어 있어 곧 그만둔다).
  if (running) await running;
  await meta.ready();
  if (gen !== generation) return;
  if (!meta.get().userId && meta.get().formerUserId === id) {
    // 로그인이 끊겼던 그 계정으로 다시 로그인했다: 끊기기 전에 맞춘 기록으로 이어서 맞춘다.
    await meta.set((m) => ({ ...m, userId: id, formerUserId: undefined }));
    if (gen !== generation) return;
  }
  // 로그인이 끊겨 잊은 계정도 '앞 계정'으로 친다: 다른 사람이 로그인하면 그 사람 계정에 말없이 합치지 않고 묻는다.
  const previous = meta.get().userId || meta.get().formerUserId || '';
  if (previous !== id) {
    if (previous) {
      // 이 기기는 다른 계정과 맞추던 중이었다: 그 사람의 내 약통·알림을 이 계정에 합치거나 올리지 않는다.
      // 기기 것을 비우고, 이 계정의 백업을 받는다 (백업이 없으면 빈 채로 시작).
      // 다만 기기에 내 약통·알림이 남아 있으면 말없이 지우지 않고, 이 계정에 합칠지 묻는다.
      // (앞 계정이 이 앱 밖에서 지워졌다면 서버의 백업도 없어서, 말없이 지우면 되찾을 곳이 없다.)
      const unsynced = SYNCED_KEYS.some((key) => meta.get().keys[key]?.dirty);
      const hasData = await hasLocalData();
      if (gen !== generation) return;
      const keep = hasData && (await askMerge(id, unsynced));
      if (gen !== generation) return;
      if (!keep) {
        await Promise.all(SYNCED_KEYS.map((key) => stores.get(key)?.reset() ?? AsyncStorage.removeItem(key)));
        // 앞 사람의 지난 알림(먹은 약, 회수 공지)도 남기지 않는다.
        await resetLocalHistory();
        afterPull();
      }
    }
    // 처음 맞추는 것으로 친다. 이 기기에서만 쓰던 것이면 계정 것과 합친다.
    await meta.set(() => ({ ...EMPTY_META, userId: id }));
    if (gen !== generation) return;
  }
  userId = id;

  appState = AppState.addEventListener('change', (state) => {
    if (state === 'active' && Date.now() - lastPull > 60_000) syncNow();
  });
  await syncNow();
}

export function stopSync() {
  generation += 1;
  appState?.remove();
  if (pushTimer) clearTimeout(pushTimer);
  appState = null;
  pushTimer = null;
  userId = null;
}

/**
 * 이 기기를 어느 계정과도 맞추지 않은 상태로 돌린다. 계정이 지워졌거나 이 앱 밖에서 로그인이 끊겼을 때 부른다.
 * 기기에 남은 내 약통은 이 기기 것으로 남고, 다음에 로그인하면 그 계정과 합친다.
 * onlyFor: 이 계정과 맞추던 중일 때만 잊는다 (다른 계정과 맞추던 기록은 그대로 둔다).
 *   계정이 지워졌는지 모를 때 쓴다: 다른 계정으로 로그인하면 합칠지 묻고, 같은 계정이면 이어서 맞춘다.
 */
export async function forgetAccount(onlyFor?: string) {
  stopSync();
  await meta.ready();
  if (onlyFor === undefined) {
    await meta.set(() => EMPTY_META);
    return;
  }
  if (meta.get().userId !== onlyFor) return;
  // 계정이 남아 있을 수도 있다: 같은 계정으로 다시 로그인하면 이어서 맞출 수 있게 맞춘 기록은 남긴다.
  await meta.set((m) => ({ ...m, userId: '', formerUserId: onlyFor }));
}
