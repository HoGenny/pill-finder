import raw from '@/data/easy.json';
import { findPill } from '@/data/pills';
import { checkMeds, ingredientsOf, normalizeIngredient, type CheckedMed, type Finding } from '@/lib/interactions';
import type { Pill } from '@/lib/types';

/**
 * 식약처 e약은요(의약품개요정보)에서 뽑은 설명서 문장. ml/scripts/fetch_easy_drug.py 가 만든다.
 *
 * 앱은 약을 고르거나 권하지 않는다. 식약처가 공개한 설명서 문장을 그대로 보여 주고,
 * 내 약통과 겹치는 성분·병용금기만 알려 준 뒤 판단은 약사에게 맡긴다.
 */

export type Topic = 'alcohol' | 'stomach' | 'liver' | 'pregnancy';
export type Symptom = 'headache' | 'period';

type RawGroup = {
  name: string;
  family: boolean;
  products: string[];
  combos: Record<string, string[]>;
  only: Record<string, Symptom>;
  counts: Record<Symptom, number>;
  notes: Partial<Record<Topic, string[]>>;
};
type RawData = {
  source: string;
  updated: string;
  covered: string[];
  alcohol: Record<string, string[]>;
  /** 두통·생리통 진통제 성분 묶음 (진통제 효능에는 둘이 대개 함께 적혀 있어 한 목록이다) */
  pain: RawGroup[];
};

// JSON 타입 추론은 키마다 다른 모양을 만들어 한 번 unknown을 거친다.
const data = raw as unknown as RawData;
const covered = new Set(data.covered);

export const EASY_SOURCE = '식약처 e약은요 기준';
/** e약은요 자료가 마지막으로 바뀐 날 (YYYY-MM-DD) */
export const EASY_UPDATED = data.updated;

export const TOPIC_LABEL: Record<Topic, string> = {
  alcohol: '술',
  stomach: '위장',
  liver: '간',
  pregnancy: '임신·수유',
};

export const SYMPTOM_LABEL: Record<Symptom, string> = {
  headache: '두통',
  period: '생리통',
};

/** e약은요에 설명서가 있는 약인지 (대부분 일반의약품이다) */
export function hasEasyInfo(pillId?: string): boolean {
  return !!pillId && covered.has(pillId);
}

/** 설명서에서 술(음주·알코올)을 말하는 문장. 없으면 빈 배열 */
export function alcoholNotes(pillId?: string): string[] {
  return (pillId && data.alcohol[pillId]) || [];
}

export type AlcoholCheck =
  /** 설명서에 술 관련 문장이 있다 */
  | { med: CheckedMed; status: 'notes'; notes: string[] }
  /** e약은요 설명서는 있지만 술 관련 문장은 없다 (그렇다고 괜찮다는 뜻은 아니다) */
  | { med: CheckedMed; status: 'none' }
  /** e약은요에 설명서가 없다 (처방약 대부분, 직접 입력한 약) */
  | { med: CheckedMed; status: 'unknown' };

/** 약마다 술 관련 설명서 문장을 찾는다. 같은 약은 한 번만, 문장이 있는 약을 앞에 둔다. */
export function checkAlcohol(meds: CheckedMed[]): AlcoholCheck[] {
  const seen = new Set<string>();
  const out: AlcoholCheck[] = [];
  for (const med of meds) {
    const key = med.pillId ?? med.name;
    if (seen.has(key)) continue;
    seen.add(key);
    const notes = alcoholNotes(med.pillId);
    if (notes.length > 0) out.push({ med, status: 'notes', notes });
    else if (hasEasyInfo(med.pillId)) out.push({ med, status: 'none' });
    else out.push({ med, status: 'unknown' });
  }
  const order = { notes: 0, unknown: 1, none: 2 };
  return out.sort((a, b) => order[a.status] - order[b.status]);
}

export type GuideGroup = {
  /** 성분 계열 이름 (예: 아세트아미노펜) 또는 계열이 아닌 약의 주성분 조합 */
  name: string;
  /** 진통 성분 계열이면 true, 그 밖의 성분(예: 진경제)이면 false */
  family: boolean;
  /** 이 계열의 약. 그 성분만 든 약이 앞, 다른 성분이 함께 든 약이 뒤 */
  products: Pill[];
  /** 다른 성분이 함께 든 약: 약 id → 함께 든 성분 */
  combos: Record<string, string[]>;
  /** 효능에 두통·생리통 중 하나만 적힌 약: 약 id → 그 증상. 없는 약은 둘 다 적혀 있다. */
  only: Record<string, Symptom>;
  /** 효능에 그 증상이 적힌 약 수 */
  counts: Record<Symptom, number>;
  /** 이 계열 약들의 설명서에 공통으로 많이 적힌 문장 (주제별 최대 3개) */
  notes: Partial<Record<Topic, string[]>>;
  /** 내 약통과 비교할 대표 약 (그 성분만 든 첫 약, 없으면 첫 약) */
  representative: Pill;
};

/** 효능에 두통이나 생리통이 적힌 일반의약품의 성분 계열. 가나다순이며, 순서는 권하는 순위가 아니다. */
export function painGuide(): GuideGroup[] {
  return data.pain
    .map((g) => {
      const products = g.products.map((id) => findPill(id)).filter((p): p is Pill => !!p);
      const representative = products.find((p) => !(p.id in g.combos)) ?? products[0];
      return representative ? { ...g, products, representative } : null;
    })
    .filter((g): g is GuideGroup => !!g);
}

/** 계열 대표 약을 내 약통에 더했을 때 생기는 주의 조합 (병용금기·중복 성분·효능군 중복) 중 대표 약이 끼인 것 */
export function conflictsWith(group: GuideGroup, meds: CheckedMed[]): Finding[] {
  const rep: CheckedMed = { pillId: group.representative.id, name: group.representative.name };
  const others = meds.filter((m) => m.pillId !== rep.pillId);
  if (others.length === 0) return [];
  return checkMeds([...others, rep]).findings.filter((f) => f.meds.some((m) => m.pillId === rep.pillId));
}

/**
 * 이 계열 목록의 복합제(다른 성분이 함께 든 약)마다, 내 약통에 더했을 때 함께 든 성분 때문에 새로 생기는 주의 조합.
 * 대표 약(conflictsWith, base)에서 이미 나온 조합과 계열 성분 자체가 겹치는 것은 빼서, 같은 경고를 두 번 보여 주지 않는다.
 * 예: 내 약통의 그밤엔(디펜히드라민) ↔ 졸리민정(아세트아미노펜+디펜히드라민) → 졸리민정에 "디펜히드라민 중복".
 * 돌려주는 값: 복합제 id → 주의 조합 (없는 약은 빠진다)
 */
export function comboConflicts(group: GuideGroup, meds: CheckedMed[], base: Finding[]): Record<string, Finding[]> {
  const out: Record<string, Finding[]> = {};
  if (meds.length === 0) return out;
  const familyKeys = new Set(ingredientsOf(group.representative.id).map(normalizeIngredient));
  const medKey = (m: CheckedMed) => m.pillId ?? m.name;
  // 대표 약에서 이미 알려 준 조합: "종류|내 약통 약|효능군 또는 성분"
  const seen = new Set<string>();
  for (const f of base) {
    const mine = f.meds.filter((m) => m.pillId !== group.representative.id).map(medKey);
    for (const k of mine) {
      if (f.kind === 'class') seen.add(`class|${k}|${f.group}`);
      if (f.kind === 'taboo') seen.add(`taboo|${k}|${[...f.ingredients].sort().join('+')}`);
    }
  }
  for (const pill of group.products) {
    if (!(pill.id in group.combos)) continue;
    const others = meds.filter((m) => m.pillId !== pill.id);
    if (others.length === 0) continue;
    const found: Finding[] = [];
    for (const f of checkMeds([...others, { pillId: pill.id, name: pill.name }]).findings) {
      if (!f.meds.some((m) => m.pillId === pill.id)) continue;
      const mine = f.meds.filter((m) => m.pillId !== pill.id).map(medKey);
      if (f.kind === 'duplicate') {
        // 계열 성분(예: 아세트아미노펜)이 겹치는 것은 계열 카드에서 이미 알려 준다.
        const extra = f.ingredients.filter((name) => !familyKeys.has(normalizeIngredient(name)));
        if (extra.length > 0) found.push({ ...f, ingredients: extra });
      } else if (f.kind === 'class') {
        if (!mine.every((k) => seen.has(`class|${k}|${f.group}`))) found.push(f);
      } else if (!mine.every((k) => seen.has(`taboo|${k}|${[...f.ingredients].sort().join('+')}`))) {
        found.push(f);
      }
    }
    if (found.length > 0) out[pill.id] = found;
  }
  return out;
}

/** 두 계열을 함께 먹으면 생기는 주의 조합 (예: 소염진통제 두 가지 → 효능군 중복) */
export function conflictsBetween(a: GuideGroup, b: GuideGroup): Finding[] {
  return checkMeds([
    { pillId: a.representative.id, name: a.name },
    { pillId: b.representative.id, name: b.name },
  ]).findings;
}
