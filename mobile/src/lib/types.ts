/**
 * 약 한 종의 정보. 식약처 「의약품 낱알식별 정보」 API의 항목을 앱에서 쓰기 좋게 옮긴 형태다.
 * 괄호 안은 원본 API의 필드 이름이다.
 */
export type Pill = {
  /** 품목기준코드 (ITEM_SEQ) */
  id: string;
  /** 품목명 (ITEM_NAME) */
  name: string;
  /** 업체명 (ENTP_NAME) */
  company: string;
  /** 표시(앞) (PRINT_FRONT) */
  imprintFront: string;
  /** 표시(뒤) (PRINT_BACK) */
  imprintBack: string;
  /** 의약품 모양 (DRUG_SHAPE), 예: 원형, 타원형, 장방형 */
  shape: string;
  /** 색깔(앞) (COLOR_CLASS1) */
  colorFront: string;
  /** 색깔(뒤) (COLOR_CLASS2) */
  colorBack: string;
  /** 성상 (CHART) */
  appearance: string;
  /** 분류명 (CLASS_NAME) */
  className: string;
  /** 전문/일반 구분 (ETC_OTC_NAME) */
  otc: string;
  /** 큰 제품 이미지 (ITEM_IMAGE) */
  imageUrl?: string;
  /** 실제 약이 아닌 예시 데이터이면 true */
  sample?: boolean;
};

/** 인식 결과 후보 하나. score는 사진 모델의 0~1 사이 확신도다 (모델이 모르는 약이면 0). */
export type Candidate = {
  pill: Pill;
  score: number;
  /** 사진에서 읽은 글자가 이 약의 각인 한 면과 통째로 맞았다 (헷갈리는 글자 O↔0 등은 같게 본다) */
  imprint?: boolean;
};
