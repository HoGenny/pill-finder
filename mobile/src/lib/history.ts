import { createStore, newId } from '@/lib/store';

/** 알림 탭의 "지난 알림" 한 줄. */
export type HistoryItem = {
  id: string;
  at: string;
  kind: 'registered' | 'reminder' | 'taken' | 'notified' | 'recall';
  text: string;
};

const MAX_ITEMS = 50;
const store = createStore<HistoryItem[]>('history.v1', []);

export const useHistory = store.use;

export function logEvent(kind: HistoryItem['kind'], text: string) {
  return store.set((items) =>
    [{ id: newId(), at: new Date().toISOString(), kind, text }, ...items].slice(0, MAX_ITEMS),
  );
}
