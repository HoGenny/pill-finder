import type { Pill } from './types';

/**
 * 사진에서 읽은 글자로 각인이 맞는 약을 찾는다.
 *
 * 사진 모델은 학습한 약(약 900종)만 알아보지만, 각인은 식약처 낱알식별 목록 2만 5천 종 전체에 적혀 있다.
 * 한쪽 면 각인만으로도 같은 글자를 쓰는 약은 보통 2종 안팎이라, 모델이 모르는 약도 후보에 올릴 수 있다.
 *
 * 글자 인식은 O↔0, I·L↔1, S↔5 같은 글자를 자주 헷갈리므로, 똑같이 맞으면 가장 높게, 헷갈리는 글자를
 * 같다고 보면 맞으면 그다음, 각인의 일부만 맞으면 낮게 친다.
 */

export type ImprintHit = {
  pill: Pill;
  score: number;
  /** 맞은 면의 데이터 쪽 각인(정규화한 것). 앞뒤가 모두 맞으면 앞·뒤 순서로 띄어 쓴다. 예: "YH 10" */
  matched: string;
  /** 가장 잘 맞은 면과 맞은, 사진에서 읽은 낱말 */
  token: string;
};

const EXACT = 1;
const LOOSE = 0.8;
const PARTIAL = 0.5;

/** 각인 비교용: 분할선·마크 같은 설명 말과 공백·기호를 지우고 대문자로. narrow.ts의 normalizeImprint와 같다. */
export function normalize(text: string): string {
  return text
    .replace(/분할선|마크/g, '')
    .replace(/[^0-9A-Za-z가-힣]/g, '')
    .toUpperCase();
}

/** 글자 인식이 헷갈리는 글자(O↔0, I·L↔1, Z↔2, S↔5, B↔8)를 하나로 모은다. 정규화한 글자에 쓴다. */
export function looseImprint(text: string): string {
  return text.replace(/O/g, '0').replace(/[IL]/g, '1').replace(/Z/g, '2').replace(/S/g, '5').replace(/B/g, '8');
}

/**
 * 인식한 글줄들에서 각인으로 쓸 만한 낱말을 뽑는다. 줄 전체와 띄어쓰기로 나눈 조각을 모두 쓴다.
 * 한 글자는 맞는 약이 너무 많아 뺀다.
 */
export function imprintTokens(lines: string[]): string[] {
  const tokens = new Set<string>();
  for (const line of lines) {
    for (const part of [line, ...line.split(/\s+/)]) {
      const token = normalize(part);
      if (token.length >= 2 && token.length <= 12) tokens.add(token);
    }
  }
  return [...tokens];
}

function sideScore(side: string, tokens: { strict: string; loose: string }[]): { score: number; token?: string } {
  let best: { score: number; token?: string } = { score: 0 };
  const sideLoose = looseImprint(side);
  for (const t of tokens) {
    let score = 0;
    if (t.strict === side) score = EXACT;
    else if (t.loose === sideLoose) score = LOOSE;
    else if (
      (t.strict.length >= 3 && side.includes(t.strict)) ||
      (side.length >= 3 && t.strict.includes(side)) ||
      (t.loose.length >= 3 && sideLoose.includes(t.loose))
    ) {
      score = PARTIAL;
    }
    if (score > best.score) best = { score, token: t.strict };
  }
  return best;
}

type Indexed = { pill: Pill; sides: string[] };
const indexes = new WeakMap<Pill[], Indexed[]>();

function indexOf(pills: Pill[]): Indexed[] {
  let index = indexes.get(pills);
  if (!index) {
    index = pills
      .map((pill) => ({
        pill,
        sides: [...new Set([normalize(pill.imprintFront), normalize(pill.imprintBack)])].filter(Boolean),
      }))
      .filter((p) => p.sides.length > 0);
    indexes.set(pills, index);
  }
  return index;
}

/**
 * 각인이 맞는 약을 점수 순으로 (점수가 같으면 이름순). 앞뒤가 서로 다른 낱말로 모두 통째로 맞으면 (사진에 양면이
 * 찍힌 경우) 점수를 더 준다. 다른 면이 일부만 맞은 것은 "LOT2024" 안의 "T20"처럼 노이즈일 수 있어 치지 않는다. 일부만 맞는 약은 너무 많을 수 있어 통째로 맞는 약이 있으면 뺀다.
 *
 * '10'처럼 흔한 각인은 수백 종이 같이 맞는다. 이름순으로 잘라 버리면 진짜 약이 빠질 수 있으니, 기본으로는 다
 * 돌려주고 모델 점수와 합치는 쪽(recognizer.ts)에서 고른다.
 */
export function findByImprint(tokens: string[], pills: Pill[], limit = Infinity): ImprintHit[] {
  if (tokens.length === 0) return [];
  const prepared = tokens.map((t) => ({ strict: t, loose: looseImprint(t) }));
  const hits: ImprintHit[] = [];
  for (const { pill, sides } of indexOf(pills)) {
    const scores = sides.map((side, i) => ({ side, i, ...sideScore(side, prepared) }));
    const sorted = [...scores].sort((a, b) => b.score - a.score);
    const [first, second] = sorted;
    if (first.score === 0) continue;
    const both = second && second.score >= LOOSE && second.token !== first.token;
    // 앞뒤가 모두 맞으면 데이터의 앞·뒤 순서로 붙여서, "이 각인으로 더 찾기"의 앞뒤 이어 붙인 비교에도 맞게 한다.
    const matched = both
      ? [first, second]
          .sort((a, b) => a.i - b.i)
          .map((s) => s.side)
          .join(' ')
      : first.side;
    hits.push({ pill, score: first.score + (both ? second.score / 2 : 0), matched, token: first.token! });
  }
  const strong = hits.some((h) => h.score >= LOOSE);
  return hits
    .filter((h) => !strong || h.score >= LOOSE)
    .sort((a, b) => b.score - a.score || a.pill.name.localeCompare(b.pill.name, 'ko'))
    .slice(0, limit);
}

/** 이 점수 이상이면 각인이 (헷갈리는 글자까지 쳐서) 통째로 맞은 것 */
export const STRONG_IMPRINT = LOOSE;
