# 알약 찾기

낱알 하나를 찍으면 어떤 약인지 후보를 보여 주는 앱. 사진 인식 모델은 직접 학습한다.

| 폴더 | 내용 |
| --- | --- |
| `mobile/` | Expo(React Native) 앱. iOS·Android·웹 |
| `ml/` | 데이터 수집과 모델 학습 ([ml/README.md](ml/README.md)) |

## 지금 상태

- 촬영 → 후보 5개 → 모양·색·각인으로 좁히기 → 약 정보 화면까지 동작한다.
- 인식 모델은 아직 없어서 후보 순서는 임의 값이다 (`mobile/src/lib/recognizer.ts`).
- 약 목록은 식약처 낱알식별 정보 25,532개다 (`python3 ml/scripts/fetch_pill_info.py`로 갱신, 2026-12-13 기준).

## 앱 실행

```bash
cd mobile
npm install
npx expo start
```

폰에 Expo Go 앱을 깔고 터미널에 뜨는 QR 코드를 찍으면 폰에서 바로 볼 수 있다. 웹으로 보려면 `npx expo start --web`.

결과는 참고용이며, 복용 전에는 약사나 의사에게 확인해야 한다.
