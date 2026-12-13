import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';

import { nameKey } from '@/lib/bag-parser';
import { cabinet, shortName, type MedGroup } from '@/lib/cabinet';
import { logEvent } from '@/lib/history';
import { createStore } from '@/lib/store';

/**
 * 식약처 회수·판매중지 목록. GitHub Actions가 매일 식약처 API로 받아 저장소의 data 브랜치에 올린다
 * (.github/workflows/recalls.yml). 앱은 인증키 없이 이 파일만 받는다.
 */
export const RECALLS_URL = 'https://raw.githubusercontent.com/HoGenny/pill-finder/data/recalls.json';
export const RECALL_SOURCE = '식약처 회수·판매중지 정보 기준';

/** 하루 두 번 넘게 받지 않는다. */
const CHECK_EVERY_MS = 12 * 60 * 60 * 1000;

export type Recall = {
  id: string;
  /** 품목기준코드. 없으면 이름으로 맞춘다. */
  itemSeq?: string;
  name: string;
  company: string;
  reason: string;
  /** 회수 대상 제조번호. 비었으면 전체 */
  lots?: string;
  /** 회수 명령 일자 YYYY-MM-DD */
  orderedAt?: string;
  /** 식약처 명령에 따른 강제 회수 (아니면 업체 자진 회수) */
  forced?: boolean;
};

type RecallFile = { updated: string; recalls: Recall[] };

type RecallState = {
  /** 마지막으로 받아 본 시각 (실패해도 기록하지 않음) */
  checkedAt: string;
  /** 식약처 목록을 만든 시각 */
  updated: string;
  recalls: Recall[];
  /** 이미 알린 "회수 id:약 키" */
  notified: string[];
};

const store = createStore<RecallState>('recalls.v1', { checkedAt: '', updated: '', recalls: [], notified: [] });

export const recallStore = store;
export const useRecalls = store.use;

export type RecallMatch = { recall: Recall; medName: string; pillId?: string; key: string };

/**
 * 약 하나의 회수 기록. 품목기준코드가 있으면 코드로, 직접 입력해 코드가 없는 약(또는 코드 없는 회수 기록)은 이름으로 맞춘다.
 */
export function recallsFor(pillId: string | undefined, name: string, recalls: Recall[]): Recall[] {
  const key = nameKey(name);
  return recalls.filter(
    (r) => (pillId && r.itemSeq === pillId) || ((!pillId || !r.itemSeq) && !!key && nameKey(r.name) === key),
  );
}

/** 내 약통에서 회수 대상인 약 (최근 회수 명령 순) */
export function recallMatches(groups: MedGroup[], recalls: Recall[]): RecallMatch[] {
  if (recalls.length === 0) return [];
  const matches: RecallMatch[] = [];
  const seen = new Set<string>();
  for (const med of groups.flatMap((g) => g.meds)) {
    for (const recall of recallsFor(med.pillId, med.name, recalls)) {
      const key = `${recall.id}:${med.pillId ?? nameKey(med.name)}`;
      if (seen.has(key)) continue;
      seen.add(key);
      matches.push({ recall, medName: med.name, pillId: med.pillId, key });
    }
  }
  return matches.sort((a, b) => (b.recall.orderedAt ?? '').localeCompare(a.recall.orderedAt ?? ''));
}

/** "THJ410, THJ425, … 외 3개" */
export function lotsText(recall: Recall, max = 5): string {
  if (!recall.lots) return '대상: 전체 제조번호';
  const lots = recall.lots.split(', ');
  const shown = lots.slice(0, max).join(', ');
  return `대상 제조번호: ${shown}${lots.length > max ? ` 외 ${lots.length - max}개` : ''}`;
}

async function download(): Promise<RecallFile | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15_000);
  try {
    const res = await fetch(RECALLS_URL, { signal: controller.signal, headers: { 'Cache-Control': 'no-cache' } });
    if (!res.ok) return null;
    const file = (await res.json()) as RecallFile;
    return Array.isArray(file.recalls) ? file : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

let running: Promise<boolean> | null = null;

/**
 * 회수 목록을 받아 내 약통과 맞춰 보고, 새로 걸린 약이 있으면 알림을 보낸다.
 * 앱을 켤 때, 앱으로 돌아올 때, 백그라운드 작업에서 부른다. 12시간 안에 받았으면 건너뛴다.
 * 돌려주는 값: 새 목록을 받았는지
 */
export function checkRecalls({ force = false } = {}): Promise<boolean> {
  running ??= (async () => {
    await Promise.all([store.ready(), cabinet.ready()]);
    const last = Date.parse(store.get().checkedAt);
    if (!force && Number.isFinite(last) && Date.now() - last < CHECK_EVERY_MS) {
      await notifyNew();
      return false;
    }
    const file = await download();
    if (!file) return false;
    await store.set((s) => ({
      ...s,
      checkedAt: new Date().toISOString(),
      updated: file.updated,
      recalls: file.recalls,
    }));
    await notifyNew();
    return true;
  })().finally(() => {
    running = null;
  });
  return running;
}

/** 아직 알리지 않은 회수 대상 약을 알린다. 약을 새로 등록했을 때도 부른다. */
export async function notifyNew() {
  await Promise.all([store.ready(), cabinet.ready()]);
  const state = store.get();
  const notified = new Set(state.notified);
  const fresh = recallMatches(cabinet.get(), state.recalls).filter((m) => !notified.has(m.key));
  if (fresh.length === 0) return;

  await store.set((s) => ({ ...s, notified: [...s.notified, ...fresh.map((m) => m.key)].slice(-500) }));
  const names = [...new Set(fresh.map((m) => shortName(m.medName)))];
  const title =
    names.length === 1 ? `${names[0]} 회수·판매중지 안내` : `내 약통의 약 ${names.length}개 회수·판매중지 안내`;
  for (const name of names) await logEvent('recall', `${name} 회수·판매중지 안내가 있어요`);

  if (Platform.OS === 'web') return;
  const permission = await Notifications.getPermissionsAsync();
  if (!permission.granted) return;
  await Notifications.scheduleNotificationAsync({
    content: {
      title,
      body: '제조번호와 회수 사유를 확인하고, 먹기 전에 약사에게 문의하세요.',
      data: { kind: 'recall' },
    },
    trigger: null,
  });
}
