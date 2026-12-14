import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSyncExternalStore } from 'react';

/**
 * 기기 저장소(AsyncStorage)에 JSON으로 저장하는 작은 상태 저장소.
 * 처음 쓸 때 한 번 읽어 오고, 바꿀 때마다 화면에 알리고 저장한다.
 */
export function createStore<T>(key: string, initial: T) {
  let value = initial;
  let loading: Promise<void> | null = null;
  const listeners = new Set<() => void>();
  const emit = () => listeners.forEach((listener) => listener());

  function load(): Promise<void> {
    loading ??= AsyncStorage.getItem(key)
      .then((raw) => {
        if (!raw) return;
        const saved = JSON.parse(raw);
        // 객체면 새로 생긴 필드에 기본값이 들어가도록 합친다.
        value = Array.isArray(initial) ? saved : { ...initial, ...saved };
      })
      .catch(() => {})
      .then(emit);
    return loading;
  }

  const store = {
    key,
    /** 저장소에서 다 읽어 올 때까지 기다린다. 알림 예약처럼 화면 밖에서 쓸 때 부른다. */
    ready: load,
    get: () => value,
    /** fromSync: 계정에서 받아 온 값으로 바꿀 때. 이때는 다시 올리지 않는다. */
    async set(update: (current: T) => T, { fromSync = false } = {}) {
      await load();
      value = update(value);
      emit();
      await AsyncStorage.setItem(key, JSON.stringify(value));
      if (!fromSync) changeListeners.forEach((listener) => listener(key));
    },
    /** 처음 값으로 되돌리고 기기 저장소에서도 지운다. 계정에는 올리지 않는다 (이 기기의 데이터 지우기). */
    async reset() {
      await load();
      value = initial;
      emit();
      await AsyncStorage.removeItem(key);
    },
    use(): T {
      return useSyncExternalStore(
        (listener) => {
          listeners.add(listener);
          load();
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
