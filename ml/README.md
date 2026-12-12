# ml: 알약 인식 모델

앱(`mobile/`)의 `src/lib/recognizer.ts`에 끼울 모델을 만드는 곳이다. 지금 앱은 임의 순위를 내는 가짜 인식기로 돌고 있다.

## 데이터

| 데이터 | 쓰임 | 얻는 법 |
| --- | --- | --- |
| [AI Hub 경구약제 이미지](https://aihub.or.kr/aihubdata/data/view.do?currMenu=115&topMenu=100&dataSetSn=576) | 학습용 사진과 라벨 (5,000종, 약 279만 장, 전체 4.5TB) | 본인 계정으로 신청 (내국인만 가능). 전부 받지 말고 일부 종만 |
| [식약처 의약품 낱알식별 정보](https://www.data.go.kr/data/15057639/openapi.do) | 약 이름·각인·모양·색·제품 이미지 | 활용신청 후 인증키를 `ml/.env`에 넣고 `scripts/fetch_pill_info.py` 실행 |

`ml/.env`, `ml/data/`, 모델 파일은 git에 올리지 않는다 (`.gitignore`).

## 계획

1. **200종 기준선**: AI Hub에서 200종만 받아 사전학습된 작은 이미지 모델(예: MobileNet, EfficientNet 계열)을 미세조정한다. 상위 1개·5개 정확도를 잰다. AI Hub가 내건 기준은 상위 5개 정확도 90%다.
2. **1,000종 + 임베딩 방식**: 분류기 대신 "같은 약인지"를 학습하는 임베딩 모델로 바꿔, 약이 늘어도 재학습 없이 기준 사진만 추가하면 되게 한다.
3. **실제 촬영 조건 평가**: 데이터셋 사진이 아니라 폰으로 직접 찍은 사진으로 따로 시험해, 실제로 얼마나 떨어지는지 기록한다.
4. **경량화와 앱 탑재**: 양자화로 수십 MB 이하로 줄이고 폰에서 돌린다. Expo에서 쓸 실행 라이브러리는 그때 SDK 버전에 맞춰 고른다 (네이티브 모듈이라 Expo Go 대신 개발 빌드가 필요하다).

## 스크립트

```bash
python3 -I ml/scripts/test_fetch_pill_info.py   # 변환 로직 확인 (네트워크 불필요)
python3 ml/scripts/fetch_pill_info.py --max-pages 1   # 인증키 확인용으로 100개만
python3 ml/scripts/fetch_pill_info.py   # 전체 받기
```
