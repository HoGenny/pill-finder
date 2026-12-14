import AsyncStorage from '@react-native-async-storage/async-storage';
import { Alert, AppState, Platform, type NativeEventSubscription } from 'react-native';

import type { MedGroup } from '@/lib/cabinet';
import type { Reminder } from '@/lib/reminders';
import { createStore, onStoreChange, stores } from '@/lib/store';
import { supabase } from '@/lib/supabase';

/**
 * 내 약통과 복약 알림 설정을 계정(Supabase user_data 표)에 백업하고 다른 기기와 맞춘다.
 * 기기에 먼저 저장하고 나중에 올리는 방식이라, 인터넷이 없어도 앱은 그대로 쓸 수 있다.
 *
 * 키마다 "마지막으로 맞춘 서버 시각"과 "그 뒤 기기에서 바꿨는지"를 기억한다.
 * - 서버만 바뀜 → 서버 것을 받는다 (다른 기기에서 지운 것도 반영)
 * - 기기만 바뀜 → 올린다
 * - 둘 다 바뀜, 또는 이 계정으로 처음 맞춤 → 합쳐서 올린다
 * 이 기기가 다른 계정과 맞추던 중이었다면 기기 것을 새 계정에 합치지 않고, 새 계정의 백업으로 바꾼다.
 * 이때 기기에 내 약통·알림이 남아 있으면 지우기 전에 사용자에게 묻는다.
 */
export const SYNCED_KEYS = ['cabinet.v1', 'reminders.v1'] as const;
type SyncedKey = (typeof SYNCED_KEYS)[number];

type KeyMeta = { syncedAt: string; dirty: boolean };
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

/** 두 기기에서 따로 바꾼 값을 합친다. 같은 항목은 이 기기 것을 쓴다. */
export function merge(key: SyncedKey, local: unknown, remote: unknown): unknown {
  if (key === 'cabinet.v1') {
    const mine = (local as MedGroup[]) ?? [];
    const ids = new Set(mine.map((g) => g.id));
    return [...mine, ...((remote as MedGroup[]) ?? []).filter((g) => !ids.has(g.id))].sort((a, b) =>
      b.createdAt.localeCompare(a.createdAt),
    );
  }
  const mine = (local as ReminderState) ?? { reminders: [], taken: {} };
  const theirs = (remote as ReminderState) ?? { reminders: [], taken: {} };
  const groups = new Set(mine.reminders.map((r) => r.groupId));
  const taken: Record<string, string[]> = { ...theirs.taken };
  for (const [day, list] of Object.entries(mine.taken)) taken[day] = [...new Set([...(taken[day] ?? []), ...list])];
  return { reminders: [...mine.reminders, ...theirs.reminders.filter((r) => !groups.has(r.groupId))], taken };
}

let userId: string | null = null;
/** startSync·stopSync를 부를 때마다 늘린다. 기다리는 사이 다시 불렸으면 앞의 것은 그만둔다. */
let generation = 0;
let appState: NativeEventSubscription | null = null;
let pushTimer: ReturnType<typeof setTimeout> | null = null;
let running: Promise<void> | null = null;
/** 맞추는 중에 다시 맞추라는 요청이 왔는지 (끝나고 한 번 더 한다) */
let again = false;
let lastPull = 0;
/** 키마다 기기에서 바꾼 횟수. 올리는 사이 또 바뀌었는지 알려고 센다. */
const changes: Record<SyncedKey, number> = { 'cabinet.v1': 0, 'reminders.v1': 0 };
/** 계정에서 받은 값을 기기에 넣은 뒤 부른다 (알림 다시 예약 등). _layout에서 정한다. */
let afterPull: () => void = () => {};

export function setAfterPull(callback: () => void) {
  afterPull = callback;
}

// 로그인 여부와 상관없이 기기에서 바꾼 것을 기록한다. 로그아웃 중에 바꾼 것도 같은 계정으로 다시 로그인하면 올린다.
onStoreChange((key) => {
  if (!isSynced(key)) return;
  changes[key] += 1;
  meta.set((m) => ({ ...m, keys: { ...m.keys, [key]: { syncedAt: m.keys[key]?.syncedAt ?? '', dirty: true } } }));
  if (!userId) return;
  if (pushTimer) clearTimeout(pushTimer);
  pushTimer = setTimeout(syncNow, 2000);
});

async function push(id: string, keys: SyncedKey[]) {
  if (!supabase || keys.length === 0 || userId !== id) return;
  const before = { ...changes };
  const now = new Date().toISOString();
  const rows = keys.map((key) => ({ user_id: id, key, value: stores.get(key)?.get(), updated_at: now }));
  const { data, error } = await supabase.from('user_data').upsert(rows).select('key, updated_at');
  if (error) throw error;
  // 서버가 적은 그대로의 시각을 기억해야 다음에 서버 값과 바로 비교할 수 있다.
  const saved = new Map<string, string>((data ?? []).map((row) => [row.key as string, row.updated_at as string]));
  for (const key of keys) {
    const syncedAt = saved.get(key) ?? now;
    // 올리는 사이 또 바뀌었으면 바뀐 표시를 남겨 다음에 다시 올린다.
    const dirty = changes[key] !== before[key];
    await meta.set((m) => ({
      ...m,
      keys: { ...m.keys, [key]: { syncedAt, dirty } },
      lastSyncAt: new Date().toISOString(),
    }));
  }
}

async function pull(id: string) {
  if (!supabase) return;
  await meta.ready();
  await Promise.all(SYNCED_KEYS.map((key) => stores.get(key)?.ready()));
  const { data, error } = await supabase.from('user_data').select('key, value, updated_at').eq('user_id', id);
  if (error) throw error;
  // 받는 사이 로그아웃했거나 다른 계정으로 바뀌었으면 그만둔다.
  if (userId !== id) return;
  const remote = new Map(data.map((row) => [row.key as string, row as { value: unknown; updated_at: string }]));

  const toPush: SyncedKey[] = [];
  let changedLocal = false;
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
      const merged = merge(key, store.get(), row.value);
      await store.set(() => merged, { fromSync: true });
      changedLocal = true;
      toPush.push(key);
    } else if (serverChanged) {
      await store.set(() => row.value, { fromSync: true });
      await meta.set((m) => ({ ...m, keys: { ...m.keys, [key]: { syncedAt: row.updated_at, dirty: false } } }));
      changedLocal = true;
    } else if (known.dirty) {
      toPush.push(key);
    }
  }
  await push(id, toPush);
  if (userId === id) await meta.set((m) => ({ ...m, lastSyncAt: new Date().toISOString() }));
  // 받은 것은 이미 기기에 들어갔으니, 그사이 로그아웃했어도 알림은 다시 맞춘다.
  if (changedLocal) afterPull();
}

/** 지금 맞춘다. 이미 맞추는 중이면 그 작업이 끝난 뒤 한 번 더 맞추고, 그때까지 기다린다. 실패해도 다음 기회에 다시 한다. */
export function syncNow(): Promise<void> {
  if (running) {
    again = true;
    return running;
  }
  running = (async () => {
    do {
      again = false;
      const id = userId;
      if (!id) break;
      await pull(id).catch((err) => console.warn('동기화 실패', err));
    } while (again);
  })().finally(() => {
    running = null;
    lastPull = Date.now();
  });
  return running;
}

/** 작업이 끝나거나 timeoutMs가 지날 때까지 기다린다. */
async function within(task: Promise<void>, timeoutMs: number) {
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
