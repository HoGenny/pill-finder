import { AppState, type NativeEventSubscription } from 'react-native';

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
 */
export const SYNCED_KEYS = ['cabinet.v1', 'reminders.v1'] as const;
type SyncedKey = (typeof SYNCED_KEYS)[number];

type KeyMeta = { syncedAt: string; dirty: boolean };
type Meta = { userId: string; keys: Partial<Record<SyncedKey, KeyMeta>>; lastSyncAt: string };

const meta = createStore<Meta>('sync.meta.v1', { userId: '', keys: {}, lastSyncAt: '' });
export const useSyncMeta = meta.use;

const isSynced = (key: string): key is SyncedKey => (SYNCED_KEYS as readonly string[]).includes(key);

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
let unsubscribe: (() => void) | null = null;
let appState: NativeEventSubscription | null = null;
let pushTimer: ReturnType<typeof setTimeout> | null = null;
let running: Promise<void> | null = null;
let lastPull = 0;
/** 계정에서 받은 값을 기기에 넣은 뒤 부른다 (알림 다시 예약 등). _layout에서 정한다. */
let afterPull: () => void = () => {};

export function setAfterPull(callback: () => void) {
  afterPull = callback;
}

async function setMeta(key: SyncedKey, value: KeyMeta) {
  await meta.set((m) => ({ ...m, keys: { ...m.keys, [key]: value }, lastSyncAt: new Date().toISOString() }));
}

async function push(keys: SyncedKey[]) {
  if (!supabase || !userId || keys.length === 0) return;
  const now = new Date().toISOString();
  const rows = keys.map((key) => ({ user_id: userId!, key, value: stores.get(key)?.get(), updated_at: now }));
  const { error } = await supabase.from('user_data').upsert(rows);
  if (error) throw error;
  for (const key of keys) await setMeta(key, { syncedAt: now, dirty: false });
}

async function pull() {
  if (!supabase || !userId) return;
  await meta.ready();
  await Promise.all(SYNCED_KEYS.map((key) => stores.get(key)?.ready()));
  const { data, error } = await supabase.from('user_data').select('key, value, updated_at');
  if (error) throw error;
  const remote = new Map(data.map((row) => [row.key as string, row as { value: unknown; updated_at: string }]));

  const toPush: SyncedKey[] = [];
  let changedLocal = false;
  for (const key of SYNCED_KEYS) {
    const store = stores.get(key);
    if (!store) continue;
    const row = remote.get(key);
    const known = meta.get().keys[key];
    if (!row) {
      toPush.push(key);
    } else if (!known || (known.dirty && row.updated_at !== known.syncedAt)) {
      const merged = merge(key, store.get(), row.value);
      await store.set(() => merged, { fromSync: true });
      changedLocal = true;
      toPush.push(key);
    } else if (row.updated_at !== known.syncedAt) {
      await store.set(() => row.value, { fromSync: true });
      await setMeta(key, { syncedAt: row.updated_at, dirty: false });
      changedLocal = true;
    } else if (known.dirty) {
      toPush.push(key);
    }
  }
  await push(toPush);
  if (toPush.length === 0) await meta.set((m) => ({ ...m, lastSyncAt: new Date().toISOString() }));
  if (changedLocal) afterPull();
}

/** 지금 맞춘다. 이미 맞추는 중이면 그 작업을 기다린다. 실패해도 다음 기회에 다시 한다. */
export function syncNow(): Promise<void> {
  running ??= pull()
    .catch((err) => console.warn('동기화 실패', err))
    .finally(() => {
      running = null;
      lastPull = Date.now();
    });
  return running;
}

/** 로그인(가입 완료)한 뒤 부른다. 바뀔 때마다 올리고, 앱으로 돌아올 때 받는다. */
export async function startSync(id: string) {
  stopSync();
  userId = id;
  await meta.ready();
  // 다른 계정으로 로그인했으면 처음 맞추는 것으로 친다 (기기 것과 계정 것을 합침).
  if (meta.get().userId !== id) await meta.set(() => ({ userId: id, keys: {}, lastSyncAt: '' }));

  unsubscribe = onStoreChange((key) => {
    if (!isSynced(key)) return;
    const known = meta.get().keys[key];
    meta.set((m) => ({ ...m, keys: { ...m.keys, [key]: { syncedAt: known?.syncedAt ?? '', dirty: true } } }));
    if (pushTimer) clearTimeout(pushTimer);
    pushTimer = setTimeout(syncNow, 2000);
  });
  appState = AppState.addEventListener('change', (state) => {
    if (state === 'active' && Date.now() - lastPull > 60_000) syncNow();
  });
  await syncNow();
}

export function stopSync() {
  unsubscribe?.();
  appState?.remove();
  if (pushTimer) clearTimeout(pushTimer);
  unsubscribe = null;
  appState = null;
  pushTimer = null;
  userId = null;
}
