import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSyncExternalStore } from 'react';

/** 읽기에 실패하면 이만큼 기다렸다 다시 읽는다 (그래도 안 되면 실패로 두고, 다음에 쓸 때 다시 읽는다). */
const READ_RETRY_MS = [100, 400];
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** 저장된 값이 깨져 처음 값으로 시작한 저장소 키. 계정 동기화가 듣기 시작하면 알려 준다. */
const corruptKeys = new Set<string>();
const corruptListeners = new Set<(key: string) => void>();

/**
 * 기기 저장소(AsyncStorage)에 JSON으로 저장하는 작은 상태 저장소.
 * 처음 쓸 때 한 번 읽어 오고, 바꿀 때마다 화면에 알리고 저장한다.
 *
 * 읽기에 실패하면 "저장된 값 없음"으로 치지 않는다: 몇 번 다시 읽고, 그래도 안 되면 실패로 두어
 * ready()와 set()이 오류를 던진다 (빈 값 위에 저장하거나, 빈 값으로 알림을 지우거나 계정에 올리지 않게).
 * 다음에 ready()·set()·화면이 부르면 다시 읽는다.
 * 저장된 값이 깨졌으면(JSON이 아니거나 모양이 다름) 원래 글자를 '<key>.corrupt'에 남기고 처음 값으로 시작한다.
 */
export function createStore<T>(key: string, initial: T) {
  let value = initial;
  let loading: Promise<void> | null = null;
  let failed = false;
  const listeners = new Set<() => void>();
  const emit = () => listeners.forEach((listener) => listener());

  /** 저장된 글자를 값으로 바꾼다. 깨졌으면 undefined. */
  function parse(raw: string): T | undefined {
    try {
      const saved = JSON.parse(raw);
      if (Array.isArray(initial)) return Array.isArray(saved) ? (saved as T) : undefined;
      if (!saved || typeof saved !== 'object' || Array.isArray(saved)) return undefined;
      // 객체면 새로 생긴 필드에 기본값이 들어가도록 합친다.
      return { ...initial, ...saved };
    } catch {
      return undefined;
    }
  }

  async function read(): Promise<void> {
    let raw: string | null = null;
    for (let attempt = 0; ; attempt++) {
      try {
        raw = await AsyncStorage.getItem(key);
        break;
      } catch (error) {
        if (attempt >= READ_RETRY_MS.length) throw error;
        await wait(READ_RETRY_MS[attempt]);
      }
    }
    if (!raw) return;
    const saved = parse(raw);
    if (saved !== undefined) {
      value = saved;
      return;
    }
    // 깨진 값은 버리지 않고 옆에 남긴다. 남기지 못하면 덮어쓰지 않게 실패로 둔다.
    await AsyncStorage.setItem(`${key}.corrupt`, raw);
    console.warn(`저장된 값이 깨져 처음 값으로 시작해요: ${key}`);
    value = initial;
    corruptKeys.add(key);
    corruptListeners.forEach((listener) => listener(key));
  }

  function load(): Promise<void> {
    loading ??= read().then(
      () => {
        failed = false;
        emit();
      },
      (error) => {
        // 다음에 부르면 다시 읽는다.
        failed = true;
        loading = null;
        emit();
        throw error;
      },
    );
    return loading;
  }

  const store = {
    key,
    /**
     * 저장소에서 다 읽어 올 때까지 기다린다. 알림 예약처럼 화면 밖에서 쓸 때 부른다.
     * 읽지 못했으면 오류를 던진다 (그때 get()은 저장된 값이 아니라 처음 값이다).
     */
    ready: load,
    get: () => value,
    /** 마지막으로 읽기에 실패했는지 (다음에 다시 읽기 전까지) */
    failed: () => failed,
    /** fromSync: 계정에서 받아 온 값으로 바꿀 때. 이때는 다시 올리지 않는다. 저장소를 읽지 못했으면 바꾸지 않고 던진다. */
    async set(update: (current: T) => T, { fromSync = false } = {}) {
      await load();
      value = update(value);
      emit();
      await AsyncStorage.setItem(key, JSON.stringify(value));
      if (!fromSync) changeListeners.forEach((listener) => listener(key));
    },
    /** 처음 값으로 되돌리고 기기 저장소에서도 지운다. 계정에는 올리지 않는다 (이 기기의 데이터 지우기). */
    async reset() {
      // 읽지 못했어도 지우는 것은 한다.
      await load().catch(() => {});
      value = initial;
      failed = false;
      emit();
      await AsyncStorage.removeItem(key);
    },
    use(): T {
      return useSyncExternalStore(
        (listener) => {
          listeners.add(listener);
          load().catch((error) => console.warn(`저장소를 읽지 못했어요: ${key}`, error));
          return () => listeners.delete(listener);
        },
        () => value,
      );
    },
  };
  stores.set(key, store as unknown as AnyStore);
  return store;
}

type AnyStore = {
  key: string;
  ready: () => Promise<void>;
  get: () => unknown;
  failed: () => boolean;
  set: (update: (current: unknown) => unknown, options?: { fromSync?: boolean }) => Promise<void>;
  reset: () => Promise<void>;
};

/** 만들어진 저장소 전체 (계정 동기화가 키로 찾는다) */
export const stores = new Map<string, AnyStore>();

const changeListeners = new Set<(key: string) => void>();

/** 사용자가 어떤 저장소든 바꾸면 알린다. 돌려준 함수로 그만 듣는다. */
export function onStoreChange(listener: (key: string) => void) {
  changeListeners.add(listener);
  return () => {
    changeListeners.delete(listener);
  };
}

/**
 * 저장된 값이 깨져 처음 값으로 시작한 저장소가 있으면 알린다. 듣기 전에 생긴 것도 바로 알린다.
 * 계정 동기화가 이 저장소의 "마지막으로 맞춘 기록"을 버려, 빈 값으로 계정 백업을 덮어쓰지 않고 합치게 한다.
 */
export function onStoreCorrupt(listener: (key: string) => void) {
  corruptListeners.add(listener);
  corruptKeys.forEach((key) => listener(key));
  return () => {
    corruptListeners.delete(listener);
  };
}

export function newId(): string {
  return `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
}

/** 기기 시간대 기준 날짜 "2026-12-13" */
export function dayKey(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** "2026-12-13" + n일 */
export function addDays(day: string, n: number): string {
  const [y, m, d] = day.split('-').map(Number);
  return dayKey(new Date(y, m - 1, d + n));
}

/** "12월 13일" */
export function formatDay(day: string): string {
  const [, m, d] = day.split('-').map(Number);
  return `${m}월 ${d}일`;
}
