import { findPill } from '@/data/pills';
import type { Candidate } from '@/lib/types';

import { classifyPill, pillClassifierAvailable } from '../../modules/pill-classifier';
import recognizableIds from '../data/recognizable.json';

/**
 * 사진 한 장을 받아 가능성이 높은 약 후보를 돌려준다.
 *
 * 기기 안의 Core ML 모델(modules/pill-classifier)로 분류한다. 모델은 AI Hub 경구약제 이미지 데이터로 학습했고
 * ml/train/export_coreml.py 로 만든다. 모델이 없는 환경(안드로이드, Expo Go, 웹)에서는 사진 찾기를 쓰지 않는다.
 */
export const photoSearchAvailable = pillClassifierAvailable;

/** 모델이 아는 약 중 앱의 약 목록(식약처 낱알식별)에 있는 것. 목록에 없는 약은 결과에서 뺀다. */
export const recognizableCount = (recognizableIds as string[]).filter((id) => findPill(id)).length;

export async function recognize(imageUri: string, topK: number): Promise<Candidate[]> {
  // 목록에 없는 약을 빼고도 topK개가 남도록 모델이 아는 전부를 받는다.
  const found = await classifyPill(imageUri, recognizableIds.length);
  const candidates: Candidate[] = [];
  for (const { id, score } of found) {
    const pill = findPill(id);
    if (pill) candidates.push({ pill, score });
    if (candidates.length === topK) break;
  }
  return candidates;
}
