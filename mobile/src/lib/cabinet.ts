import { stripParens, type FoundMed } from '@/lib/bag-parser';
import { logEvent } from '@/lib/history';
import { createStore, newId } from '@/lib/store';

export { newId };

/** 내 약통의 약 한 가지. pillId가 있으면 식약처 데이터의 약과 이어진다. */
export type Med = Omit<FoundMed, 'pillId'> & { id: string; pillId?: string };

/** 한 번에 등록한 약 묶음. 약봉투 하나가 묶음 하나다. */
export type MedGroup = {
  id: string;
  createdAt: string;
  source: 'bag' | 'manual';
  meds: Med[];
  /** 마지막으로 약을 바꾼 때. 두 기기에서 같은 묶음을 바꿨으면 더 나중 것을 쓴다. 예전 저장본에는 없다. */
  updatedAt?: string;
};

const store = createStore<MedGroup[]>('cabinet.v1', []);

/** 내 약통 목록. 처음 부를 때 기기 저장소에서 읽어 온다. 새로 등록한 것이 먼저 온다. */
export const useCabinet = store.use;
export const cabinet = store;

export async function addGroup(meds: Med[], source: MedGroup['source']): Promise<MedGroup> {
  const group: MedGroup = { id: newId(), createdAt: new Date().toISOString(), source, meds };
  await store.set((groups) => [group, ...groups]);
  await logEvent(
    'registered',
    source === 'bag'
      ? `약봉투에서 ${meds.length}개를 내 약통에 등록했어요`
      : `약 ${meds.length}개를 내 약통에 등록했어요`,
  );
  return group;
}

/** 묶음 안의 약들을 한꺼번에 바꾼다 (먹는 법 한 번에 정하기 등). */
export function updateGroupMeds(id: string, update: (meds: Med[]) => Med[]) {
  const updatedAt = new Date().toISOString();
  return store.set((groups) => groups.map((g) => (g.id === id ? { ...g, meds: update(g.meds), updatedAt } : g)));
}

export function removeGroup(id: string) {
  return store.set((groups) => groups.filter((g) => g.id !== id));
}

/** 묶음 제목: "12월 13일 약봉투 · 3일분" */
export function groupTitle(group: MedGroup): string {
  const date = new Date(group.createdAt);
  const day = `${date.getMonth() + 1}월 ${date.getDate()}일`;
  const days = groupDays(group);
  const label = group.source === 'bag' ? `${day} 약봉투` : `${day} 등록`;
  return days ? `${label} · ${days}일분` : label;
}

/** 묶음에서 가장 긴 복용 일수 */
export function groupDays(group: MedGroup): number | undefined {
  const days = group.meds.map((m) => m.days ?? 0);
  const max = Math.max(0, ...days);
  return max > 0 ? max : undefined;
}

/** "타이레놀정500밀리그람 외 2개" */
export function groupSummary(meds: { name: string }[]): string {
  if (meds.length === 0) return '';
  const first = shortName(meds[0].name);
  return meds.length > 1 ? `${first} 외 ${meds.length - 1}개` : first;
}

/** 화면에 보일 이름: 괄호 속 성분명과 수출명은 뺀다. 괄호가 겹쳐도 다 뺀다 ("스티렌정(애엽…(20→1))" → "스티렌정"). */
export function shortName(name: string): string {
  return stripParens(name);
}
