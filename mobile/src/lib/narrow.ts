import type { Candidate, Pill } from './types';

export type Filters = {
  shape?: string;
  color?: string;
  imprint: string;
};

export const emptyFilters: Filters = { imprint: '' };

export function hasFilters(f: Filters): boolean {
  return Boolean(f.shape || f.color || normalizeImprint(f.imprint));
}

/**
 * 각인 비교용: 공백과 기호를 지우고 대문자로 바꾼다. "ab 10" → "AB10"
 * 식약처 데이터는 각인 사이의 분할선과 로고를 "Y분할선H", "마크"처럼 글자로 적기 때문에 그 말도 지운다.
 */
export function normalizeImprint(text: string): string {
  return text
    .replace(/분할선|마크/g, '')
    .replace(/[^0-9A-Za-z가-힣]/g, '')
    .toUpperCase();
}

/** 식약처 데이터는 색 하나에 "청록, 투명"처럼 여러 색을 적기도 한다. */
function colorsOf(pill: Pill): string[] {
  return `${pill.colorFront},${pill.colorBack}`
    .split(',')
    .map((c) => c.trim())
    .filter(Boolean);
}

export function matches(pill: Pill, f: Filters): boolean {
  if (f.shape && pill.shape !== f.shape) return false;
  if (f.color && !colorsOf(pill).includes(f.color)) return false;
  const imprint = normalizeImprint(f.imprint);
  if (imprint) {
    const front = normalizeImprint(pill.imprintFront);
    const back = normalizeImprint(pill.imprintBack);
    if (!front.includes(imprint) && !back.includes(imprint) && !(front + back).includes(imprint)) {
      return false;
    }
  }
  return true;
}

/**
 * 사용자가 고른 모양·색·각인으로 후보를 좁힌다.
 *
 * 모델이 틀렸을 수도 있으므로 모델의 상위 후보 안에서만 찾지 않고 전체 약 목록에서 찾는다.
 * 모델 후보에 든 약을 먼저, 그다음은 이름순으로 보여 준다.
 * 화면에는 앞의 `limit`개만 보여 주고, `total`은 조건에 맞는 전체 개수다.
 */
export function narrow(
  candidates: Candidate[],
  allPills: Pill[],
  f: Filters,
  limit = 50,
): { items: Candidate[]; total: number } {
  const modelScore = new Map(candidates.map((c) => [c.pill.id, c.score]));
  const hits = allPills.filter((p) => matches(p, f));
  hits.sort((a, b) => {
    const sa = modelScore.get(a.id) ?? -1;
    const sb = modelScore.get(b.id) ?? -1;
    if (sa !== sb) return sb - sa;
    return a.name.localeCompare(b.name, 'ko');
  });
  return {
    items: hits.slice(0, limit).map((pill) => ({ pill, score: modelScore.get(pill.id) ?? 0 })),
    total: hits.length,
  };
}
