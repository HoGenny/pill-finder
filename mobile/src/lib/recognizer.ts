import type { Candidate, Pill } from './types';

/**
 * 사진 한 장을 받아 가능성이 높은 약 후보를 돌려주는 인식기.
 *
 * 지금은 학습한 모델이 없어서 `mockRecognizer`가 사진 주소로 순서를 섞어 흉내만 낸다.
 * 모델을 학습하면 같은 모양의 인식기를 하나 더 만들어 `recognizer`만 바꿔 끼우면 된다.
 */
export type Recognizer = {
  /** 실제 모델이면 true. 화면에 "임의 결과" 안내를 띄울지 정하는 데 쓴다. */
  isModel: boolean;
  recognize(imageUri: string | undefined, pills: Pill[], topK: number): Promise<Candidate[]>;
};

function hash(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** 같은 사진이면 늘 같은 결과가 나오도록 사진 주소를 씨앗으로 쓰는 난수. */
function seededRandom(seed: number) {
  let s = seed || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return (s >>> 0) / 4294967296;
  };
}

export const mockRecognizer: Recognizer = {
  isModel: false,
  async recognize(imageUri, pills, topK) {
    await new Promise((resolve) => setTimeout(resolve, 500));
    const random = seededRandom(hash(imageUri ?? 'no-photo'));
    const scored = pills.map((pill) => ({ pill, logit: random() * 4 }));
    scored.sort((a, b) => b.logit - a.logit);
    const top = scored.slice(0, topK);
    const total = scored.reduce((sum, s) => sum + Math.exp(s.logit), 0);
    return top.map(({ pill, logit }) => ({ pill, score: Math.exp(logit) / total }));
  },
};

export const recognizer: Recognizer = mockRecognizer;
