import { looseImprint, normalize } from './imprint';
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
 * imprint.ts의 normalize와 같다.
 */
export function normalizeImprint(text: string): string {
  return normalize(text);
}

/** 약 이름 순서. 한 번만 만들어 쓴다 (localeCompare에 'ko'를 넘기면 부를 때마다 새로 만든다). */
const collator = new Intl.Collator('ko');

/** 한 면 또는 앞뒤 각인을 그대로 쓴 것과, 헷갈리는 글자를 하나로 모은 것 */
type Sides = { front: string; back: string; frontBack: string; backFront: string };

/** 약마다 한 번만 만들어 두는 비교용 값. 글자 입력마다 2만 5천 종의 각인을 다시 정규화하지 않게 한다. */
type Prepared = { strict: Sides; loose: Sides; colors: string[] };

const prepared = new WeakMap<Pill, Prepared>();

function sidesOf(front: string, back: string): Sides {
  return { front, back, frontBack: front + back, backFront: back + front };
}

function prepare(pill: Pill): Prepared {
  let p = prepared.get(pill);
  if (!p) {
    const front = normalizeImprint(pill.imprintFront);
    const back = normalizeImprint(pill.imprintBack);
    p = {
      strict: sidesOf(front, back),
      loose: sidesOf(looseImprint(front), looseImprint(back)),
      colors: colorsOf(pill),
    };
    prepared.set(pill, p);
  }
  return p;
}

/** 식약처 데이터는 색 하나에 "청록, 투명"처럼 여러 색을 적기도 한다. */
function colorsOf(pill: Pill): string[] {
  return `${pill.colorFront},${pill.colorBack}`
    .split(',')
    .map((c) => c.trim())
    .filter(Boolean);
}

function shapeColorMatch(pill: Pill, p: Prepared, f: Filters): boolean {
  if (f.shape && pill.shape !== f.shape) return false;
  if (f.color && !p.colors.includes(f.color)) return false;
  return true;
}

/** 한 면, 앞뒤 이어 붙인 것, 뒤앞 이어 붙인 것 중 하나에 입력한 각인이 들어 있다. */
function contains(s: Sides, imprint: string): boolean {
  return (
    s.front.includes(imprint) ||
    s.back.includes(imprint) ||
    s.frontBack.includes(imprint) ||
    s.backFront.includes(imprint)
  );
}

/** 각인이 맞은 정도. 작을수록 잘 맞았다. */
const EXACT_SIDE = 0; // 한 면이 그대로 같다
const LOOSE_SIDE = 1; // 헷갈리는 글자(O↔0, I·L↔1 등)를 같게 보면 한 면이 같다
const WHOLE = 2; // 앞뒤(또는 뒤앞)를 이어 붙인 것이 같다
const SUBSTRING = 3; // 각인의 일부로 들어 있다
const RANKS = 4;

function imprintRank(p: Prepared, strict: string, loose: string): number {
  if (p.strict.front === strict || p.strict.back === strict) return EXACT_SIDE;
  if (p.loose.front === loose || p.loose.back === loose) return LOOSE_SIDE;
  if (
    p.strict.frontBack === strict ||
    p.strict.backFront === strict ||
    p.loose.frontBack === loose ||
    p.loose.backFront === loose
  ) {
    return WHOLE;
  }
  return SUBSTRING;
}

/**
 * `loose`가 true이면 O↔0, I·L↔1처럼 글자 인식이 헷갈리는 글자를 같게 본다.
 * 사진에서 읽은 각인("YH1O")이나 헷갈려 입력한 각인도 찾을 수 있게 한다.
 * 앞뒤를 바꿔 입력한 각인("10 YH" → 앞 YH, 뒤 10)도 맞는 것으로 본다.
 */
export function matches(pill: Pill, f: Filters, loose = false): boolean {
  const p = prepare(pill);
  if (!shapeColorMatch(pill, p, f)) return false;
  const imprint = normalizeImprint(f.imprint);
  if (!imprint) return true;
  return loose ? contains(p.loose, looseImprint(imprint)) : contains(p.strict, imprint);
}

type Hit = { pill: Pill; rank: number };

/** 이름순으로 앞의 `k`개만 고른다. 다 정렬하지 않고 앞쪽 `k`개만 이름순으로 유지한다. */
function firstByName(pills: Pill[], k: number): Pill[] {
  if (k <= 0) return [];
  const byName = (a: Pill, b: Pill) => collator.compare(a.name, b.name);
  if (pills.length <= k) return [...pills].sort(byName);
  const kept: Pill[] = [];
  for (const pill of pills) {
    if (kept.length === k && byName(pill, kept[k - 1]) >= 0) continue;
    // 같은 이름이면 원래 순서를 지키도록 같은 이름들 뒤에 넣는다 (정렬과 같은 결과).
    let lo = 0;
    let hi = kept.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (byName(pill, kept[mid]) < 0) hi = mid;
      else lo = mid + 1;
    }
    kept.splice(lo, 0, pill);
    if (kept.length > k) kept.pop();
  }
  return kept;
}

/**
 * 사용자가 고른 모양·색·각인으로 후보를 좁힌다.
 *
 * 모델이 틀렸을 수도 있으므로 모델의 상위 후보 안에서만 찾지 않고 전체 약 목록에서 찾는다.
 * 각인이 잘 맞은 약을 먼저 (한 면이 그대로 같음 → 헷갈리는 글자를 같게 보면 같음 → 앞뒤를 이어 붙이면 같음 →
 * 일부로 들어 있음), 같은 정도 안에서는 모델 후보에 든 약을 먼저, 그다음은 이름순으로 보여 준다.
 * 각인만으로도 그대로 맞는 약이 하나도 없을 때만 헷갈리는 글자를 같게 보고 다시 찾는다. 평소 검색 결과는 그대로 둔다.
 * 화면에는 앞의 `limit`개만 보여 주고, `total`은 조건에 맞는 전체 개수다.
 */
export function narrow(
  candidates: Candidate[],
  allPills: Pill[],
  f: Filters,
  limit = 50,
): { items: Candidate[]; total: number } {
  const modelScore = new Map(candidates.map((c) => [c.pill.id, c.score]));
  const strict = normalizeImprint(f.imprint);
  const loose = looseImprint(strict);

  // 한 번만 훑는다. 그대로 맞은 약과, 혹시 몰라 헷갈리는 글자를 같게 보고 맞은 약을 함께 모은다.
  const hits: Hit[] = [];
  const looseHits: Hit[] = [];
  // 모양·색과 상관없이 각인만으로 그대로 맞은 약이 있는가
  let imprintFound = false;
  for (const pill of allPills) {
    const p = prepare(pill);
    if (!strict) {
      if (shapeColorMatch(pill, p, f)) hits.push({ pill, rank: SUBSTRING });
      continue;
    }
    if (contains(p.strict, strict)) {
      imprintFound = true;
      if (shapeColorMatch(pill, p, f)) hits.push({ pill, rank: imprintRank(p, strict, loose) });
    } else if (!imprintFound && shapeColorMatch(pill, p, f) && contains(p.loose, loose)) {
      looseHits.push({ pill, rank: imprintRank(p, strict, loose) });
    }
  }
  // 모양·색 때문에 0건이면 그대로 둔다 (입력한 각인과 다른 약을 아무 표시 없이 보여 주지 않게).
  const found = hits.length === 0 && strict && !imprintFound ? looseHits : hits;

  // 맞은 정도별로 나누고, 화면에 보일 만큼만 정렬한다.
  const buckets: { scored: Pill[]; rest: Pill[] }[] = Array.from({ length: RANKS }, () => ({ scored: [], rest: [] }));
  for (const { pill, rank } of found) {
    const bucket = buckets[rank];
    if (modelScore.has(pill.id)) bucket.scored.push(pill);
    else bucket.rest.push(pill);
  }
  const items: Candidate[] = [];
  for (const { scored, rest } of buckets) {
    const room = limit - items.length;
    if (room <= 0) break;
    // 모델 후보는 많아야 수백 개라 다 정렬해도 된다.
    scored.sort((a, b) => modelScore.get(b.id)! - modelScore.get(a.id)! || collator.compare(a.name, b.name));
    const top = scored.slice(0, room);
    for (const pill of [...top, ...firstByName(rest, room - top.length)]) {
      items.push({ pill, score: modelScore.get(pill.id) ?? 0 });
    }
  }
  return { items, total: found.length };
}
