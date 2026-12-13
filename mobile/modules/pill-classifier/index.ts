import { requireOptionalNativeModule } from 'expo';

/** 모델이 낸 후보 하나: 품목기준코드와 확률(0~1). */
export type Classification = { id: string; score: number };

type NativeModule = {
  available: boolean;
  classify(uri: string, limit: number): Promise<Classification[]>;
};

// Expo Go, 웹, 안드로이드에는 이 모듈이 없다. 모델 파일이 빠진 빌드도 available이 false다.
const native = requireOptionalNativeModule<NativeModule>('PillClassifier');

export const pillClassifierAvailable = native?.available === true;

export function classifyPill(uri: string, limit: number): Promise<Classification[]> {
  if (!native || !pillClassifierAvailable) return Promise.reject(new Error('이 기기에서는 사진 인식을 쓸 수 없어요.'));
  return native.classify(uri, limit);
}
