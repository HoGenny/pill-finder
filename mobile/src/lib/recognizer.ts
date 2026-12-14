import { findPill, pills } from '@/data/pills';
import { findByImprint, imprintTokens, normalize, STRONG_IMPRINT } from '@/lib/imprint';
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

export type PhotoResult = {
  candidates: Candidate[];
  /** 사진에서 읽은 각인 중 약과 맞은 것 (없으면 null). "각인으로 더 찾기"에 쓴다. */
  imprint: string | null;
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
  const [found, tokens] = await Promise.all([classifyPill(imageUri, recognizableIds.length), readImprint(imageUri)]);
  const modelScore = new Map(found.map((f) => [f.id, f.score]));
  const model: Candidate[] = [];
  for (const { id, score } of found) {
    const pill = findPill(id);
    if (pill) model.push({ pill, score });
    if (model.length === topK) break;
  }

  const hits = findByImprint(tokens, pills);
  if (hits.length === 0) return { candidates: model, imprint: null };

  // 각인도 맞고 모델도 어느 정도 본 약이 가장 믿을 만하다 → 맨 앞, 모델 확률 순
  const both = hits
    .filter((h) => (modelScore.get(h.pill.id) ?? 0) >= 0.01)
    .map((h) => ({ pill: h.pill, score: modelScore.get(h.pill.id)!, imprint: true }))
    .sort((a, b) => b.score - a.score);
  const imprintOnly = hits
    .filter((h) => (modelScore.get(h.pill.id) ?? 0) < 0.01)
    .slice(0, IMPRINT_ONLY)
    .map((h) => ({
      pill: h.pill,
      score: modelScore.get(h.pill.id) ?? 0,
      imprint: true,
      strong: h.score >= STRONG_IMPRINT,
    }));

  // 모델이 확신하면 모델 후보를, 아니면 각인이 통째로 맞은 약을 먼저 둔다.
  const confident = (model[0]?.score ?? 0) >= CONFIDENT;
  const ordered = confident
    ? [...both, ...model, ...imprintOnly]
    : [...both, ...imprintOnly.filter((c) => c.strong), ...model, ...imprintOnly.filter((c) => !c.strong)];

  const matched = new Set(hits.map((h) => h.pill.id));
  const seen = new Set<string>();
  const candidates: Candidate[] = [];
  for (const { pill, score } of ordered) {
    if (seen.has(pill.id)) continue;
    seen.add(pill.id);
    candidates.push(matched.has(pill.id) ? { pill, score, imprint: true } : { pill, score });
  }
  // 대표로 보여 줄 각인: 가장 잘 맞은 약의 각인과 겹치는 읽은 글자
  const best = hits[0].pill;
  const sides = [normalize(best.imprintFront), normalize(best.imprintBack)];
  const imprint = tokens.find((t) => sides.some((side) => side && (side.includes(t) || t.includes(side)))) ?? tokens[0];
  return { candidates: candidates.slice(0, topK + IMPRINT_ONLY), imprint };
}
