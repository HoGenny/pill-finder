/**
 * "알록" 한글 로고의 도형 (디자인 캔버스 Logo 아트보드). 홈 로고, 시작 화면, 앱 아이콘이 모두 이 좌표를 쓴다.
 * 좌표계는 viewBox "7 0 205 100"이고, 획은 굵기 10에 끝과 꺾임이 둥글다.
 *
 * 지금 글자와 함께, 시작 애니메이션의 첫 모습인 "옛 모양"(훈민정음 해례본 식)도 둔다.
 * 해례본에서 ㅇ은 속이 빈 동그라미이고, 모음의 짧은 획은 둥근 점(ㆍ)이었다.
 * - ㅇ: 속 빈 동그라미 → 속이 찬 점
 * - ㅏ의 짧은 획: ㅣ 오른쪽의 둥근 점 → 짧은 가로획
 * - ㅗ의 짧은 획: ㅡ 위의 둥근 점 → 짧은 세로획
 * 시작 화면 이미지(splash-icon.png)는 옛 모양, 앱 아이콘은 지금 모양을 그린다 (scripts/make-logo-assets.py).
 *
 * 색은 파랑 하나로 통일한다. 흰 바탕에서는 ㅇ이 파란 점이고, 파란 바탕(아이콘·시작 화면)에서는
 * 흰 고리 안으로 바탕 파랑이 보이는 모양이다.
 */
export const MARK = {
  viewBox: { x: 7, y: 0, width: 205, height: 100 },
  stroke: 10,
  /** ㅇ (점) */
  dot: { cx: 30, cy: 23, r: 23 },
  /** 모양이 바뀌지 않는 획: ㅏ의 ㅣ, 알의 ㄹ, 록의 ㄹ, ㅗ의 ㅡ, ㄱ */
  fixed: [
    'M76 5 V45',
    'M12 65 H88 V80 H12 V95 H90',
    'M126 5 H198 V20 H126 V35 H200',
    'M117 62 H207',
    'M128 80 H196 V95',
  ],
  /** ㅏ의 짧은 획: 옛 모양은 (92,25)의 점, 지금은 76→92 */
  aBar: { y: 25, x1: 76, x2: 92 },
  /** ㅗ의 짧은 획: 옛 모양은 (162,46)의 점, 지금은 49→62 */
  oStem: { x: 162, y1: 49, y2: 62, dotY: 46 },
  /** 옛 모양의 점(ㆍ) 굵기와 ㅇ 동그라미 테 굵기 */
  oldDotStroke: 14,
  oldRingStroke: 8,
  /** 파란 바탕에서 ㅇ 고리 굵기 (글자 획과 같다) */
  ringStroke: 10,
} as const;

export const MARK_VIEW_BOX = `${MARK.viewBox.x} ${MARK.viewBox.y} ${MARK.viewBox.width} ${MARK.viewBox.height}`;
export const MARK_ASPECT = MARK.viewBox.width / MARK.viewBox.height;
