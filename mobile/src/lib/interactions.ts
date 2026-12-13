import raw from '@/data/dur.json';

/**
 * `ml/scripts/fetch_dur.py`가 만든 데이터.
 * products: 품목기준코드 → [성분 번호들, DUR 성분 번호들]
 * pairs: [DUR 성분 번호, DUR 성분 번호, 금기 사유 번호] (앞 번호가 작다)
 */
type DurData = {
  source: string;
  ingredients: string[];
  dur: [name: string, group: number][];
  groups: string[];
  reasons: string[];
  pairs: [number, number, number][];
  products: Record<string, [number[], number[]]>;
};

const data = raw as unknown as DurData;
const pairReason = new Map(data.pairs.map(([a, b, r]) => [`${a}:${b}`, r]));

export const DUR_SOURCE = '식약처 DUR 정보 기준';

/** 확인할 약 하나. 내 약통의 약이나 검색으로 고른 약. */
export type CheckedMed = { pillId?: string; name: string };

export type Finding =
  | { kind: 'taboo'; meds: [CheckedMed, CheckedMed]; ingredients: [string, string]; reason: string }
  | { kind: 'duplicate'; meds: CheckedMed[]; ingredients: string[] }
  | { kind: 'class'; meds: [CheckedMed, CheckedMed]; group: string };

export type CheckResult = {
  findings: Finding[];
  /** 성분 정보가 없어 확인하지 못한 약 */
  unknown: CheckedMed[];
};

export function hasIngredientInfo(pillId?: string): boolean {
  return !!pillId && pillId in data.products;
}

/** 약 상세 화면용: 이 약의 주성분 이름 */
export function ingredientsOf(pillId: string): string[] {
  return (data.products[pillId]?.[0] ?? []).map((i) => data.ingredients[i]);
}

/**
 * 약 목록에서 주의할 조합을 찾는다.
 * - 병용금기: 두 약의 DUR 성분이 식약처 병용금기 조합에 있다.
 * - 중복 성분: 두 약 이상에 같은 주성분이 들어 있다.
 * - 효능군 중복: 성분은 달라도 같은 계열(예: 비스테로이드성 소염제)의 약이 둘 이상이다.
 * 같은 약(품목)이 두 번 있으면 한 번만 본다.
 */
export function checkMeds(meds: CheckedMed[]): CheckResult {
  const seen = new Set<string>();
  const known: { med: CheckedMed; ingr: number[]; dur: number[] }[] = [];
  const unknown: CheckedMed[] = [];
  for (const med of meds) {
    const key = med.pillId ?? med.name;
    if (seen.has(key)) continue;
    seen.add(key);
    const product = med.pillId ? data.products[med.pillId] : undefined;
    if (product) known.push({ med, ingr: product[0], dur: product[1] });
    else unknown.push(med);
  }

  const taboo: Finding[] = [];
  const classes: Finding[] = [];
  for (let i = 0; i < known.length; i++) {
    for (let j = i + 1; j < known.length; j++) {
      const a = known[i];
      const b = known[j];
      const sharedIngr = new Set(a.ingr.filter((x) => b.ingr.includes(x)));
      const reported = new Set<string>();
      const reportedGroups = new Set<number>();
      for (const da of a.dur) {
        for (const db of b.dur) {
          const key = da < db ? `${da}:${db}` : `${db}:${da}`;
          const reason = pairReason.get(key);
          if (reason !== undefined && !reported.has(key)) {
            reported.add(key);
            taboo.push({
              kind: 'taboo',
              meds: [a.med, b.med],
              ingredients: [data.dur[da][0], data.dur[db][0]],
              reason: data.reasons[reason],
            });
          }
          const group = data.dur[da][1];
          if (group >= 0 && group === data.dur[db][1] && da !== db && !reportedGroups.has(group)) {
            reportedGroups.add(group);
            // 같은 성분이 겹치는 경우는 중복 성분으로 이미 알려 준다.
            if (sharedIngr.size === 0) classes.push({ kind: 'class', meds: [a.med, b.med], group: data.groups[group] });
          }
        }
      }
    }
  }

  // 중복 성분: 같은 약들 사이에 겹치는 성분은 한 묶음으로 알려 준다.
  const holders = new Map<number, number[]>();
  known.forEach((k, idx) => k.ingr.forEach((x) => holders.set(x, [...(holders.get(x) ?? []), idx])));
  const byMeds = new Map<string, { meds: number[]; ingredients: string[] }>();
  for (const [ingr, idxs] of holders) {
    if (idxs.length < 2) continue;
    const key = idxs.join(',');
    const entry = byMeds.get(key) ?? { meds: idxs, ingredients: [] };
    entry.ingredients.push(data.ingredients[ingr]);
    byMeds.set(key, entry);
  }
  const duplicates: Finding[] = [...byMeds.values()].map((d) => ({
    kind: 'duplicate',
    meds: d.meds.map((i) => known[i].med),
    ingredients: d.ingredients,
  }));

  return { findings: [...taboo, ...duplicates, ...classes], unknown };
}

/** 받침이 있으면 첫째, 없으면 둘째 조사를 붙인다 ("아세트아미노펜이", "카페인이"). 한글이 아니면 받침 없음으로 본다. */
export function josa(word: string, withFinal: string, without: string): string {
  const code = (word.trim().at(-1) ?? '').charCodeAt(0) - 0xac00;
  const hasFinal = code >= 0 && code <= 11171 && code % 28 !== 0;
  return word + (hasFinal ? withFinal : without);
}
