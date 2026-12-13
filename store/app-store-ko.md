# 알록 — App Store Connect 입력 내용 (한국어)

App Store Connect → 앱 → 배포 → 1.0 준비 중 화면에 그대로 붙여 넣는다. 글자 수는 Apple 한도 기준이다.

## 앱 정보

| 항목 | 내용 |
| :--- | :--- |
| 이름 (30자) | 알록 - 알약 찾기와 복약 알림 |
| 부제 (30자) | 사진·각인으로 알약 찾고 같이 먹어도 되는지 확인 |
| 카테고리 | 의료 (보조: 건강 및 피트니스) |
| 연령 등급 | 4+ (설문에서 의료·치료 정보 "드물게/경미하게" 선택 시 등급이 바뀔 수 있으니 결과 그대로 둔다) |
| 저작권 | 2026 신호진 |
| 지원 URL | https://hogenny.github.io/pill-finder/ |
| 개인정보 처리방침 URL | https://hogenny.github.io/pill-finder/privacy/ |
| 마케팅 URL | (비워 둠) |

## 프로모션 텍스트 (170자)

모르는 알약, 찍거나 각인을 넣어 찾아보세요. 먹는 약은 약봉투를 찍어 내 약통에 담고, 같이 먹어도 되는지와 회수 소식까지 알록이 챙겨 드려요.

## 설명 (4000자)

알록은 알약이 어떤 약인지 찾고, 먹는 약을 챙기는 앱이에요.

■ 사진으로 찾기
알약 한 알을 밝은 곳에 놓고 찍으면 어떤 약인지 후보를 보여 줘요. 사진 인식은 기기 안에서 이루어지고, 사진은 서버로 보내지 않아요. 지금은 많이 쓰이는 약 189종을 알아봐요. 처음 보는 약은 비슷한 다른 약으로 나올 수 있으니 각인과 모양을 꼭 함께 확인하세요.

■ 모양·색·각인으로 찾기
사진이 없어도 알약에 새겨진 글자, 모양, 색을 골라 찾을 수 있어요. 식약처 낱알식별 정보에 있는 약을 모두 찾아봐요.

■ 약 정보 한눈에
제조사, 일반·전문의약품 구분, 주성분, 앞뒤 각인, 모양과 색, 성상을 낱알 사진과 함께 보여 줘요.

■ 같이 먹어도 될까?
여러 약을 고르면 식약처 DUR 정보로 병용금기 조합과 겹치는 성분이 있는지 알려 줘요.

■ 내 약통과 약봉투 등록
약봉투를 찍으면 약 이름과 복용법을 읽어 내 약통에 정리해요. 내 약통에 있는 약이 회수·판매중지되면 알려 드려요.

■ 복약 알림
아침·점심·저녁·자기 전 시간과 식전·식후를 정해 알림을 받아요. "먹었어요"를 누르지 않으면 10분 뒤에 다시 물어봐요.

■ 지금 문 연 약국
가까운 약국을 영업 중, 심야, 휴일로 나눠 보여 주고 바로 길을 찾을 수 있어요.

■ 로그인 없이 바로
모든 기능을 로그인 없이 쓸 수 있어요. 기기를 바꿔도 내 약통을 이어 쓰고 싶다면 Apple 또는 카카오 계정으로 백업할 수 있고, 설정에서 언제든 계정을 삭제할 수 있어요.

꼭 읽어 주세요
알록이 보여 주는 결과는 참고용이에요. 약을 먹거나 바꾸기 전에는 반드시 약사나 의사에게 확인하세요. 알록은 진단이나 치료를 대신하지 않아요.

데이터 출처
· 식품의약품안전처 의약품 낱알식별 정보, 의약품 제품 허가정보, DUR 성분정보, 의약품 회수·판매중지 정보 (공공데이터포털)
· 국립중앙의료원 전국 약국 정보 (공공데이터포털)
· 사진 인식 모델은 과학기술정보통신부의 재원으로 한국지능정보사회진흥원의 지원을 받아 구축된 "약품식별 인공지능 개발을 위한 경구약제 이미지 데이터"를 활용하여 학습했습니다.

## 키워드 (100자, 쉼표 사이 띄어쓰기 없이)

알약,약,식별,각인,낱알,복약,알림,약봉투,약통,병용금기,DUR,약국,심야약국,복용,처방,회수

## 스크린샷 (6.9인치, 1320×2868)

`store/screenshots/` 의 01~06을 순서대로 올린다. 6.9인치만 올리면 작은 화면 크기는 Apple이 줄여서 쓴다.

## 앱 심사 정보

- 로그인 필요: **아니요** (데모 계정 없음)
- 연락처: 신호진 · tyui3024@gachon.ac.kr
- 메모 (영어로 붙여 넣기):

```
Alrok helps users identify pills and manage their medications. All features work without signing in.

- Photo search: tap the camera button and take or choose a photo of a single pill. Recognition runs on-device with a Core ML model; photos are not uploaded. It currently recognizes 189 common pills, so the results screen also offers search by shape, color and imprint.
- Search by imprint/shape/color: Home > "모양·색·각인".
- Interaction check: Home > "같이 먹어도 될까?" uses the Korean MFDS DUR data.
- Nearby pharmacies: the 약국 tab uses location only while the app is in use. Pharmacy data covers South Korea only, so outside Korea the list shows distant pharmacies.
- Medication reminders use local notifications.

Sign in (optional) only backs up the user's medicine cabinet. You can test it with Sign in with Apple; Kakao login needs a Korean Kakao account. Account deletion: Settings > 계정 삭제.

Alrok is an information and reminder tool. It does not diagnose, prescribe, sell medicine, or connect users with medical providers. All drug, interaction, recall and pharmacy information comes from public government open data (Korean Ministry of Food and Drug Safety and National Medical Center, data.go.kr), and every result screen tells users to confirm with a pharmacist or doctor. The photo model was trained on a public dataset provided by NIA (AI Hub), and the app states how many pills it recognizes.
```

### 제출 직전에 확인할 것

- Supabase 무료 프로젝트는 7일 동안 쓰지 않으면 멈춘다. 심사 중에 멈추면 로그인이 실패해 리젝되니, 제출 직전에 대시보드에서 켜져 있는지 보고 심사가 끝날 때까지 가끔 로그인해 둔다.
- 판매 국가는 **대한민국만** 고른다 (약·약국 데이터가 한국 것뿐).
- TestFlight로 실제 아이폰에서 사진 찾기·약봉투·알림·로그인·계정 삭제를 한 번씩 해 본다 (실기기에서 꺼지면 2.1로 리젝).

## 앱 개인정보 보호 (설문 답 참고)

개인정보 처리방침(docs/privacy)과 같은 내용으로 답한다.

| 수집 항목 | 언제 | 사용자와 연결 | 추적 | 목적 |
| :--- | :--- | :--- | :--- | :--- |
| 건강 및 피트니스 > 건강 (내 약통·복약 알림) | 로그인해 백업할 때만 | 예 | 아니요 | 앱 기능 |
| 연락처 정보 > 이메일 주소 | 로그인할 때 | 예 | 아니요 | 앱 기능 |
| 식별자 > 사용자 ID | 로그인할 때 | 예 | 아니요 | 앱 기능 |

- 위치, 사진, 카메라는 기기 안에서만 쓰고 보내지 않으므로 "수집"에 넣지 않는다.
- 광고·분석 도구가 없으므로 추적은 "아니요".
