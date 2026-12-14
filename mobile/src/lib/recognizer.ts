import { findPill, pills } from '@/data/pills';
import { findByImprint, imprintTokens, looseImprint, STRONG_IMPRINT, type ImprintHit } from '@/lib/imprint';
import type { Candidate } from '@/lib/types';

import { classifyPill, pillClassifierAvailable } from '../../modules/pill-classifier';
import { recognizeText, textRecognitionAvailable } from '../../modules/text-recognizer';
import recognizableIds from '../data/recognizable.json';

/**
 * 사진 한 장을 받아 가능성이 높은 약 후보를 돌려준다. 두 가지를 함께 쓴다.
 *
 * 1. 사진 모델: 기기 안의 Core ML 모델(modules/pill-classifier)로 분류한다. AI Hub 경구약제 이미지 데이터로
 *    학습했고 ml/train/export_coreml.py 로 만든다. 학습한 약(약 900종)만 알아본다.
 * 2. 각인: Apple Vision(modules/text-recognizer)으로 사진 속 글자를 읽어 식약처 목록 전체(2만 5천 종)의 각인과
 *    맞춰 본다. 모델이 모르는 약도 찾을 수 있다.
 *
 * 모델이 없는 환경(안드로이드, Expo Go, 웹)에서는 사진 찾기를 쓰지 않는다.
 */
export const photoSearchAvailable = pillClassifierAvailable;

/** 모델이 아는 약 중 앱의 약 목록(식약처 낱알식별)에 있는 것. 목록에 없는 약은 결과에서 뺀다. */
export const recognizableCount = (recognizableIds as string[]).filter((id) => findPill(id)).length;

// 1순위 확률이 이보다 높으면 모델을 각인만 맞은 약보다 믿는다.
const CONFIDENT = 0.5;
// 각인만 맞은 약(모델이 모르거나 낮게 본 약)은 이만큼까지 후보에 넣는다.
const IMPRINT_ONLY = 5;
// 가장 잘 맞은 각인을 쓰는 약이 이 수 이하일 때만 각인이 약을 가려낸다고 본다. '10'처럼 수백 종이 같이 쓰는
// 각인은 모델이 모르는 약을 이름순으로 아무거나 올리게 되므로, 각인만 맞은 약은 후보에 넣지 않는다.
const SPECIFIC = 3;
// 각인도 맞고 모델도 본 약은 모델 1순위 확률의 이 비율 이상이면 모델 후보보다 앞에 둔다.
// 모델 1%짜리가 모델 90%짜리를 앞지르지 않게 한다.
const LIFT_RATIO = 0.25;

export type PhotoResult = {
  candidates: Candidate[];
  /** 사진에서 읽은 각인 중 약과 맞은 것 (없으면 null). "각인으로 더 찾기"에 쓴다. */
  imprint: string | null;
  /**
   * 사진 모델은 확신했지만 모델 1순위가 각인이 맞은 약이 아니어서, 각인이 가장 잘 맞은 약을 먼저 뒀다.
   * 모델은 학습한 약만 알아서 모르는 약도 아는 약 중 하나로 확신할 수 있다. 화면에서 둘을 비교하라고 알린다.
   */
  mismatch: boolean;
};

async function readImprint(imageUri: string): Promise<string[]> {
  if (!textRecognitionAvailable) return [];
  try {
    const lines = await recognizeText(imageUri);
    return imprintTokens(lines.map((l) => l.text));
  } catch {
    return [];
  }
}

export async function recognize(imageUri: string, topK: number): Promise<PhotoResult> {
  // 목록에 없는 약을 빼고도 topK개가 남도록 모델이 아는 전부를 받는다.
  // 모델이 실패해도 함께 읽은 각인만으로 찾을 수 있게 빈 결과로 바꾼다.
  const [found, tokens] = await Promise.all([
    classifyPill(imageUri, recognizableIds.length).catch(() => []),
    readImprint(imageUri),
  ]);
  const modelScore = new Map(found.map((f) => [f.id, f.score]));
  const model: Candidate[] = [];
  for (const { id, score } of found) {
    const pill = findPill(id);
    if (pill) model.push({ pill, score });
    if (model.length === topK) break;
  }

  // 각인이 통째로 맞은 약만 순서를 올리고 '각인 일치'로 표시한다. 일부만 맞은 것은 날짜·로트번호 같은 글자에도
  // 흔히 걸려서 후보에 넣지 않는다.
  const hits = findByImprint(tokens, pills);
  const strong = hits.filter((h) => h.score >= STRONG_IMPRINT);
  if (strong.length === 0) return { candidates: model, imprint: partialImprint(hits), mismatch: false };

  const top = model[0]?.score ?? 0;
  const confident = top >= CONFIDENT;
  const scoreOf = (h: ImprintHit) => modelScore.get(h.pill.id) ?? 0;
  // 가장 잘 맞은 점수의 약들 (앞뒤가 모두 맞은 약이 있으면 그 약들)
  const leaders = strong.filter((h) => h.score === strong[0].score);
  const specific = leaders.length <= SPECIFIC;
  const byId = new Map(strong.map((h) => [h.pill.id, h]));
  // 모델이 확신한 1순위가 각인이 통째로 맞은 약 중에 없다: 사진과 각인이 서로 다른 약을 가리킨다.
  // 모델은 학습한 약만 알아서 모르는 약도 아는 약 중 하나로 확신할 수 있으니, 각인이 약을 가려내면 각인을 먼저 본다.
  const mismatch = confident && specific && model.length > 0 && !byId.has(model[0].pill.id);

  // 각인도 맞고 모델도 어느 정도 본 약이 가장 믿을 만하다 → 모델 확률 순
  const both = strong
    .filter((h) => scoreOf(h) >= 0.01)
    .map((h) => ({ pill: h.pill, score: scoreOf(h), leader: h.score === strong[0].score }))
    .sort((a, b) => b.score - a.score);
  const lifted = both.filter((c) => c.score >= top * LIFT_RATIO);
  // 각인만 맞은 약(모델이 모르거나 거의 안 본 약)은 각인이 약을 가려낼 때만 넣는다.
  const imprintOnly = specific
    ? leaders
        .filter((h) => scoreOf(h) < 0.01)
        .slice(0, IMPRINT_ONLY)
        .map((h) => ({ pill: h.pill, score: scoreOf(h) }))
    : [];

  // 각인이 약을 가려내고, 모델이 확신하지 못하거나 모델 1순위가 각인과 다르면 각인이 가장 잘 맞은 약(앞뒤가 모두
  // 맞으면 그 약)을 먼저, 아니면(모델 1순위도 각인이 맞은 약이면) 모델 후보를 먼저 둔다. 가장 잘 맞지 않은 각인 일치
  // 약은 어느 쪽이든 모델 확률이 충분할 때만 올린다.
  const ordered =
    specific && (!confident || mismatch)
      ? [...both.filter((c) => c.leader), ...imprintOnly, ...lifted, ...model, ...both]
      : [...lifted, ...model, ...both, ...imprintOnly];

  const seen = new Set<string>();
  const candidates: Candidate[] = [];
  for (const { pill, score } of ordered) {
    if (seen.has(pill.id)) continue;
    seen.add(pill.id);
    candidates.push(byId.has(pill.id) ? { pill, score, imprint: true } : { pill, score });
  }
  const shown = candidates.slice(0, topK + IMPRINT_ONLY);
  // 대표로 보여 줄 각인: 화면에서 가장 앞의 '각인 일치' 약에 적힌 각인 (사진에서 읽은 글자 그대로는 잘못 읽은
  // 글자나 줄 전체가 섞일 수 있다)
  const first = shown.find((c) => c.imprint);
  const imprint = (first && byId.get(first.pill.id)?.matched) ?? strong[0].matched;
  return { candidates: shown, imprint, mismatch };
}

/** 통째로 맞은 약이 없을 때: 약 각인의 일부로 들어 있는 읽은 낱말 (각인 일부만 읽힌 경우). 없으면 null */
function partialImprint(hits: ImprintHit[]): string | null {
  const hit = hits.find((h) => h.matched.split(' ').some((side) => looseImprint(side).includes(looseImprint(h.token))));
  return hit?.token ?? null;
}
