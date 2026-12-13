# ml: 알약 인식 모델

**앱(`mobile/`)의 `src/lib/recognizer.ts`에 끼울 알약 인식 모델을 만드는 폴더입니다.**

지금 앱은 후보 순서를 임의로 만드는 임시 인식기로 동작합니다. 이 폴더에는 식약처 약 정보 수집 스크립트가 있고, 학습 코드는 앞으로 추가합니다.

## 데이터

| 데이터 | 쓰임 | 얻는 방법 |
| :--- | :--- | :--- |
| [AI Hub 경구약제 이미지](https://aihub.or.kr/aihubdata/data/view.do?currMenu=115&topMenu=100&dataSetSn=576) | 학습용 사진과 라벨 (5,000종, 약 279만 장, 전체 4.5TB) | AI Hub에서 사용 신청 (내국인만 가능). 전체가 아니라 일부 종만 받습니다. |
| [식약처 의약품 낱알식별 정보](https://www.data.go.kr/data/15057639/openapi.do) | 약 이름, 각인, 모양, 색, 제품 사진 | 공공데이터포털에서 활용신청 후 인증키를 `ml/.env`에 넣고 `scripts/fetch_pill_info.py` 실행 |
| [식약처 의약품 제품 허가정보](https://www.data.go.kr/data/15095677/openapi.do) | 제품별 주성분 | 같은 인증키로 활용신청 후 `scripts/fetch_dur.py` 실행 |
| [식약처 DUR 성분정보](https://www.data.go.kr/data/15056780/openapi.do) | 성분 조합 병용금기와 사유, 효능군 중복 | 〃 |
| [식약처 DUR 품목정보](https://www.data.go.kr/data/15059486/openapi.do) | 제품 단위 병용금기 (앱 데이터 검증용) | 〃 |
| [국립중앙의료원 전국 약국 정보](https://www.data.go.kr/data/15000576/openapi.do) | 약국 위치, 요일별·공휴일 영업시간 | 같은 인증키로 활용신청 후 `scripts/fetch_pharmacy.py` 실행 |
| [식약처 의약품 회수·판매중지 정보](https://www.data.go.kr/data/15059114/openapi.do) | 회수 품목·사유·제조번호·회수 명령일 | 같은 인증키로 활용신청. GitHub Actions가 매일 `scripts/fetch_recalls.py` 실행 |
| [한국천문연구원 특일 정보](https://www.data.go.kr/data/15012690/openapi.do) | 올해·내년 공휴일 (대체공휴일 포함) | 〃 (없으면 공휴일 영업시간 없이 만듦) |

`ml/.env`, `ml/data/`, 모델 파일은 git에서 제외했습니다.

## AI Hub 데이터 이용 조건

AI Hub 경구약제 이미지는 한국지능정보사회진흥원(NIA)의 이용 조건을 따릅니다. 이 프로젝트에서는 아래처럼 지킵니다.

| 조건 | 이 프로젝트에서 |
| :--- | :--- |
| NIA 사업 결과임을 밝힌다 (2차적 저작물 포함) | 학습한 모델도 2차적 저작물이므로 README, 이 문서, 앱의 정보 화면에 출처를 적습니다. 출처 문구는 아래와 같습니다. |
| 국외 반출은 별도 합의가 필요하다 | 데이터는 이 맥(국내)에서만 받고 학습합니다. 해외 클라우드 GPU(Colab 등)에 올리지 않고, 사진·라벨 파일을 해외 서비스(AI 도구 포함)에 올리거나 붙여 넣지 않습니다. |
| 인공지능 학습용으로만 쓴다 | 학습과 평가에만 씁니다. 앱 화면의 약 사진은 식약처 제품 사진을 씁니다. |
| 다른 사람에게 보여 주거나 넘기지 않는다 | 사진·라벨은 git(공개 저장소)에 넣지 않습니다 (`ml/data/`). 포트폴리오와 테스트에는 데이터셋 사진 대신 직접 찍은 사진을 씁니다. 모델 파일도 저장소에 올리지 않고 앱 빌드에만 넣습니다. |
| 상업적 이용은 수행기관과 협의한다 | 앱은 무료이고 광고·유료 기능이 없습니다. 수익을 내게 되면 그 전에 협의합니다. |
| 개인정보를 발견하면 신고하고 지운다 | 사진에 사람·개인정보가 보이면 AI Hub에 신고하고 받은 데이터에서 지웁니다. |

출처 문구:

> 이 모델은 과학기술정보통신부와 한국지능정보사회진흥원의 지원으로 구축된 AI Hub 「경구약제 이미지 데이터」를 활용해 학습했습니다. (https://aihub.or.kr)

## 계획

1. **200종 기준선:** AI Hub에서 200종만 받아 사전학습된 작은 이미지 모델(MobileNet, EfficientNet 계열 등)을 미세조정하고 상위 1개·5개 정확도를 잽니다. AI Hub가 제시한 기준은 상위 5개 정확도 90%입니다.
2. **1,000종 + 임베딩 방식:** 분류기 대신 "같은 약인지"를 학습하는 임베딩 모델로 바꿔, 약이 늘어도 다시 학습하지 않고 기준 사진만 추가하면 되게 합니다.
3. **실제 촬영 조건 평가:** 데이터셋 사진이 아니라 휴대폰으로 직접 찍은 사진으로 따로 평가해, 실제 환경에서 정확도가 얼마나 떨어지는지 기록합니다.
4. **경량화와 앱 탑재:** 양자화로 크기를 수십 MB 이하로 줄여 휴대폰에서 돌립니다. 모델 실행 라이브러리는 네이티브 모듈이라 이 단계부터는 Expo Go 대신 개발용 빌드(`npx expo run:ios`)가 필요합니다.

## 학습 (1단계: 200종 기준선)

`train/`은 데이터 준비 → 미세조정 → 평가를 하는 코드입니다. 학습은 이 맥의 Apple GPU(MPS)에서 돌립니다. MobileNetV3-Large 기준 초당 약 350장이라, 200종(학습 사진 약 4만 장)이면 에포크당 2분 정도 걸립니다.

```bash
uv venv ml/.venv -p 3.13 && uv pip install -p ml/.venv -r ml/requirements.txt   # 처음 한 번
cd ml
.venv/bin/python -m train.prepare          # 라벨·사진(TS_76·46·38·48)에서 알약을 잘라 data/pill200 에 저장
.venv/bin/python -m train.train            # 미세조정 (기본 10에포크) → runs/<날짜_모델>/
.venv/bin/python -m train.evaluate runs/<날짜_모델>   # 평가 데이터로 조건별·약별 자세히
```

| 파일 | 하는 일 |
| :--- | :--- |
| `train/prepare.py` | 라벨의 상자를 중심으로 사진을 정사각형으로 잘라(알약이 가운데 약 45%) 320px로 저장하고, 학습·검증·평가 목록(`index.json`)을 만듭니다. 사진은 zip 그대로 두어도 되고, 멈췄다 다시 실행하면 이어서 만듭니다. |
| `train/data.py` | 잘라 둔 사진을 읽고 늘립니다. 알약은 어느 방향으로든 놓이므로 360° 돌리고, 각인이 거울상이 되는 뒤집기는 하지 않으며, 색은 약을 가르는 단서라 색 변화는 약하게 줍니다. |
| `train/train.py` | ImageNet으로 사전학습된 모델(MobileNetV3-Large 기본, EfficientNet-B0 등 선택)의 마지막 층을 약 종류 수로 바꿔 미세조정합니다. 에포크마다 검증 상위 1·5개 정확도를 재서 가장 좋은 모델(`best.pt`)을 남깁니다. |
| `train/evaluate.py` | 평가 데이터로 전체·촬영 조건별 정확도와 가장 많이 틀린 약(무엇과 헷갈렸는지)을 봅니다. |
| `train/shortcut_check.py` | 평가 사진에서 알약을 가리거나 배경을 가리고 정확도를 재서, 모델이 알약이 아니라 배경을 보고 맞히는지 확인합니다. |
| `tests/make_fake_aihub.py` | AI Hub와 같은 구조의 가짜 데이터를 만들어 진짜 데이터 없이 코드가 끝까지 도는지 확인합니다. |

**학습·검증·평가 나누기:** 약마다 앞·뒷면 × 조명 3가지로 찍혀 있습니다 (배경은 약 대부분이 1가지, 200종 중 6종만 3가지). 사진을 무작위로 나누면 거의 같은 사진이 학습과 평가에 함께 들어가 점수가 부풀기 때문에, 약마다 "면 + 조명" 조합 하나를 검증으로, 다른 하나를 평가로 떼어 둡니다. 모든 약이 두 면과 세 조명을 다 학습하면서도, 점수는 "그 약을 못 본 면·조명 조합에서도 맞히는가"를 뜻합니다. AI Hub의 검증 데이터(VS)는 학습 데이터와 겹치지 않는 다른 500종이라, 2단계(처음 보는 약 알아보기)를 평가할 때 씁니다.

## 결과 기록

| 실행 | 모델 | 평가 상위1 | 평가 상위5 | 알약만 보일 때 상위1·5 | 배경만 보일 때 상위1·5 |
| :--- | :--- | ---: | ---: | ---: | ---: |
| 2026-12-13 기준선 | MobileNetV3-Large, 10에포크 (약 22분) | 99.3% | 100.0% | 52.0% · 84.7% | 2.9% · 8.3% |

- 데이터셋 안에서는 거의 다 맞히지만, 배경을 가리면 상위1이 52%로 떨어집니다. 약마다 배경·촬영 장비가 같아서 알약 주변 모습에 기대는 것으로 보이고, 실제 휴대폰 사진(다른 배경)에서는 정확도가 크게 낮을 수 있습니다. 배경을 바꿔 가며 학습하는 방법으로 보완할 예정입니다.
- 많이 틀리는 약은 생김새가 비슷한 캡슐(탐스로신 계열 등)끼리입니다.

## 스크립트

| 명령 | 하는 일 |
| :--- | :--- |
| `python3 -I ml/scripts/test_fetch_pill_info.py` | API 응답 변환 테스트 (네트워크 불필요) |
| `python3 ml/scripts/fetch_pill_info.py --max-pages 1` | 100개만 받아 인증키 확인 |
| `python3 ml/scripts/fetch_pill_info.py` | 전체 받기 (약 3분). 원본은 `ml/data/pill_info_raw.json`, 앱 데이터는 `mobile/src/data/pills.json`에 저장 |
| `python3 ml/scripts/fetch_dur.py` | 주성분·DUR 받기 (약 3분, 낱알식별을 먼저 받은 뒤). 원본은 `ml/data/`, 앱 데이터는 `mobile/src/data/dur.json`에 저장 |
| `python3 ml/scripts/fetch_dur.py --from-raw` | 받아 둔 원본으로 앱 데이터만 다시 만들기 |
| `python3 ml/scripts/fetch_pharmacy.py` | 약국·공휴일 받기. 원본은 `ml/data/`, 앱 데이터는 `mobile/src/data/pharmacies.json`에 저장 |
| `python3 ml/scripts/fetch_recalls.py` | 회수·판매중지 목록 받기 (`ml/data/recalls.json`). 앱이 받는 파일은 Actions가 `data` 브랜치에 올림 |
| `python3 -I ml/scripts/test_fetch_recalls.py` | 회수 목록 변환 테스트 (네트워크 없이) |
| `python3 -I ml/scripts/test_fetch_pharmacy.py` | 약국 응답 변환 테스트 (네트워크 불필요) |
| `python3 ml/scripts/aihub_inventory.py` | 받아 둔 AI Hub 라벨 zip을 훑어 사진 묶음별 약 종류·사진 수를 셈 (약 10초). 결과는 `ml/data/aihub_inventory.json` |
