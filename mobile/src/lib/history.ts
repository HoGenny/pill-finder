import { createStore, newId } from '@/lib/store';

/**
 * 알림 탭의 "최근 기록" 한 줄: 약 등록, 알림 만들기·바꾸기, 먹음 표시, 회수 공지.
 * 'notified'는 예전 저장본과 맞추려고 남겨 둔 종류로, 지금은 기록하지 않는다.
 */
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
