import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';

import { nameKey } from '@/lib/bag-parser';
import { cabinet, shortName, type MedGroup } from '@/lib/cabinet';
import { logEvent } from '@/lib/history';
import { createStore, dayKey } from '@/lib/store';

/**
 * 식약처 회수·판매중지 목록. GitHub Actions가 매일 식약처 API로 받아 저장소의 data 브랜치에 올린다
 * (.github/workflows/recalls.yml). 앱은 인증키 없이 이 파일만 받는다.
 */
export const RECALLS_URL = 'https://raw.githubusercontent.com/HoGenny/pill-finder/data/recalls.json';
export const RECALL_SOURCE = '식약처 회수·판매중지 정보 기준';
/** 회수 목록이 오래됐을 때 직접 확인해 보도록 안내하는 식약처 의약품안전나라 */
export const RECALL_CHECK_URL = 'https://nedrug.mfds.go.kr';
export const RECALL_CHECK_NAME = '식약처 의약품안전나라';

/** 하루 두 번 넘게 받지 않는다. */
const CHECK_EVERY_MS = 12 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

export type Recall = {
  id: string;
  /** 품목기준코드. 없으면 이름으로 맞춘다. */
  itemSeq?: string;
  name: string;
  company: string;
  reason: string;
  /** 회수 대상 제조번호. 비었으면 전체 */
  lots?: string;
  /** 회수 공표 일자 YYYY-MM-DD (식약처 API의 회수명령일자. 자진 회수도 이 날짜가 들어온다) */
  orderedAt?: string;
  /** 식약처 명령에 따른 강제 회수 (아니면 업체 자진 회수) */
  forced?: boolean;
};

/** updated: 목록을 만든 시각 (ISO 8601, 예: 2026-12-14T21:03:11+00:00. ml/scripts/fetch_recalls.py) */
type RecallFile = { updated?: unknown; recalls: Recall[] };

type RecallState = {
  /** 마지막으로 받아 본 시각 (실패해도 기록하지 않음) */
  checkedAt: string;
  /** 식약처 목록을 만든 시각 (GitHub Actions가 만든 시각, ISO 8601). 모르면 '' */
  updated: string;
  recalls: Recall[];
  /** 지난 알림에 이미 남긴 "회수 id:약 키" */
  notified: string[];
  /** 푸시로 이미 보낸 "회수 id:약 키". 권한이 없어 못 보낸 것은 넣지 않아, 나중에 허용하면 보낸다.
   *  예전 저장본에는 없다(undefined): 그때는 notified를 보낸 것으로 친다. */
  pushed?: string[];
};

const store = createStore<RecallState>('recalls.v1', { checkedAt: '', updated: '', recalls: [], notified: [] });

/**
 * 회수 공표 후 이 기간이 지나면 내 약통과 맞춰 보지 않는다 (알림 탭·내 약통 태그·푸시).
 * 회수는 특정 제조번호만 대상인 경우가 대부분이고, 흔한 유통기한(2~3년)을 생각하면
 * 2년 넘은 회수의 제조번호가 지금 처방받은 약일 가능성은 낮다. 약 정보 화면에는 지난 회수도 그대로 보인다.
 * 공표 일자가 없는 기록은 판단할 수 없으니 최근 것으로 친다.
 */
export const RECALL_RECENT_DAYS = 730;

export function isRecentRecall(recall: Recall, now = new Date()): boolean {
  if (!recall.orderedAt) return true;
  const at = Date.parse(`${recall.orderedAt}T00:00:00`);
  if (!Number.isFinite(at)) return true;
  return now.getTime() - at <= RECALL_RECENT_DAYS * DAY_MS;
}

/**
 * 회수 목록이 이 기간보다 오래 갱신되지 않았으면 "해당하는 약이 없어요"를 보여 주지 않는다.
 * 목록은 Actions가 매일 만드는데, 인증키 만료·API 변경·GitHub의 예약 작업 중지 등으로 멈추면
 * 앱은 같은 파일을 계속 받는다. 받은 시각(checkedAt)이 아니라 목록을 만든 시각(updated)으로 판단한다.
 */
export const RECALL_STALE_DAYS = 3;

export type RecallFreshness =
  /** 목록이 최근에 만들어졌다 */
  | { status: 'fresh'; listedAt: Date }
  /** 목록이 RECALL_STALE_DAYS일 넘게 갱신되지 않았다. days: 만든 날부터 오늘까지 지난 날 수 */
  | { status: 'stale'; listedAt: Date; days: number }
  /** 목록을 만든 시각이 없거나 읽을 수 없다 (예전 저장본, 잘못된 파일) */
  | { status: 'unknown' };

/**
 * 회수 목록이 얼마나 최근 것인지. 날짜(기기 시간대) 단위로 센다.
 * today는 "YYYY-MM-DD"로, 화면에서는 useToday()를 넘겨 자정이 지나면 다시 계산되게 한다.
 */
export function recallFreshness(updated: string | undefined, today = dayKey(new Date())): RecallFreshness {
  const at = updated ? Date.parse(updated) : NaN;
  const now = Date.parse(`${today}T00:00:00`);
  if (!Number.isFinite(at) || !Number.isFinite(now)) return { status: 'unknown' };
  const listedAt = new Date(at);
  const listedDay = Date.parse(`${dayKey(listedAt)}T00:00:00`);
  // 서머타임이 있는 시간대에서도 하루 차이가 정수로 나오게 반올림한다. 기기 시계가 늦어 미래로 보이면 0일.
  const days = Math.max(0, Math.round((now - listedDay) / DAY_MS));
  return days > RECALL_STALE_DAYS ? { status: 'stale', listedAt, days } : { status: 'fresh', listedAt };
}

/** 제조번호를 따로 적지 않은 회수(전체 제조번호 대상)인지 */
export function wholeRecall(recall: Recall): boolean {
  return !recall.lots;
}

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

/** 내 약통의 약에 걸린 최근 회수 공지 (최근 공표 순). 2년 넘은 회수는 뺀다 (RECALL_RECENT_DAYS) */
export function recallMatches(groups: MedGroup[], recalls: Recall[], now = new Date()): RecallMatch[] {
  const recent = recalls.filter((r) => isRecentRecall(r, now));
  if (recent.length === 0) return [];
  const matches: RecallMatch[] = [];
  const seen = new Set<string>();
  for (const med of groups.flatMap((g) => g.meds)) {
    for (const recall of recallsFor(med.pillId, med.name, recent)) {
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
      // 날짜가 빠졌거나 문자열이 아니면 ''로 두어 화면에서 '기준 날짜를 알 수 없음'으로 보인다.
      updated: typeof file.updated === 'string' ? file.updated : '',
      recalls: file.recalls,
    }));
    await notifyNew();
    return true;
  })().finally(() => {
    running = null;
  });
  return running;
}

const namesOf = (matches: RecallMatch[]) => [...new Set(matches.map((m) => shortName(m.medName)))];

let notifying: Promise<void> = Promise.resolve();

/**
 * 아직 알리지 않은 회수 공지를 알린다. 약을 새로 등록했을 때도 부른다.
 * 지난 알림 기록(notified)과 푸시(pushed)는 따로 센다: 알림 권한이 없으면 기록만 남기고,
 * 나중에 권한을 주면 그때 푸시를 보낸다. 여러 곳에서 겹쳐 불러도 같은 회수를 두 번 알리지 않게 차례로 돈다.
 */
export function notifyNew(): Promise<void> {
  notifying = notifying.catch(() => {}).then(notifyOnce);
  return notifying;
}

async function notifyOnce() {
  await Promise.all([store.ready(), cabinet.ready()]);
  const granted = Platform.OS !== 'web' && (await Notifications.getPermissionsAsync()).granted;
  // 예전 저장본에는 pushed가 없다: 지금 권한이 있으면 이미 알린 것은 푸시로도 보냈다고 친다.
  if (!store.get().pushed) await store.set((s) => ({ ...s, pushed: granted ? s.notified : [] }));

  const state = store.get();
  const matches = recallMatches(cabinet.get(), state.recalls);

  const notified = new Set(state.notified);
  const unlogged = matches.filter((m) => !notified.has(m.key));
  if (unlogged.length > 0) {
    await store.set((s) => ({ ...s, notified: [...s.notified, ...unlogged.map((m) => m.key)].slice(-500) }));
    for (const name of namesOf(unlogged)) await logEvent('recall', `${name} 회수 공지가 있어요`);
  }

  if (!granted) return;
  const pushed = new Set(store.get().pushed);
  const unpushed = matches.filter((m) => !pushed.has(m.key));
  if (unpushed.length === 0) return;

  const names = namesOf(unpushed);
  const title = names.length === 1 ? `${names[0]} 회수 공지` : `내 약통의 약 ${names.length}개에 회수 공지`;
  await Notifications.scheduleNotificationAsync({
    content: {
      title,
      body: '가진 약의 제조번호가 회수 대상인지 확인하세요. 대상이면 먹기 전에 약사에게 문의하세요.',
      data: { kind: 'recall' },
    },
    trigger: null,
  });
  // 실제로 보낸 뒤에만 기록한다.
  await store.set((s) => ({ ...s, pushed: [...(s.pushed ?? []), ...unpushed.map((m) => m.key)].slice(-500) }));
}
