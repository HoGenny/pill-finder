import raw from '@/data/ingredients.json';

/**
 * 식약처 의약품 제품 허가정보의 주성분. `ml/scripts/fetch_dur.py`가 만든다.
 * products: 품목기준코드 → 성분 번호들 (ingredients의 순서)
 */
type IngredientData = {
  source: string;
  /** 원본을 받은 날 (YYYY-MM-DD) */
  date: string;
  ingredients: string[];
  products: Record<string, number[]>;
};

// JSON 타입 추론은 키마다 다른 모양을 만들어 한 번 unknown을 거친다.
const data = raw as unknown as IngredientData;

/** 약 상세 화면용: 이 약의 주성분 이름. 정보가 없으면 빈 배열 */
export function ingredientsOf(pillId: string): string[] {
  return (data.products[pillId] ?? []).map((i) => data.ingredients[i]);
}
