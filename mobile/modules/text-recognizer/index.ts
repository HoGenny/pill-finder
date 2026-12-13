import { requireOptionalNativeModule } from 'expo';

/** 사진 속 글자 한 줄. 위치는 사진 크기를 1로 둔 비율이고 왼쪽 위가 원점이다. */
export type TextLine = {
  text: string;
  x: number;
  y: number;
  width: number;
  height: number;
  /** 글줄의 기울기. 오른쪽으로 갈수록 아래로 내려가면 +. */
  slope?: number;
};

type NativeModule = {
  recognize(uri: string): Promise<TextLine[]>;
};

// Expo Go, 웹, 안드로이드에는 이 모듈이 없다. 그때는 null이 되고 화면에서 직접 입력으로 안내한다.
const native = requireOptionalNativeModule<NativeModule>('TextRecognizer');

export const textRecognitionAvailable = native != null;

export function recognizeText(uri: string): Promise<TextLine[]> {
  if (!native) return Promise.reject(new Error('이 환경에서는 글자 인식을 쓸 수 없어요.'));
  return native.recognize(uri);
}
