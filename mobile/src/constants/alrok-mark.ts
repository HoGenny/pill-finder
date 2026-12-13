/**
 * 알록 로고 도형. 홈 로고, 시작 화면, 앱 아이콘이 모두 이 좌표를 쓴다.
 * 앱 아이콘·시작 화면 이미지는 scripts/make-logo-assets.py 가 같은 좌표로 그린다 (바꾸면 둘 다 고친다).
 */

export const BLUE = '#1B64DA';
/** 캡슐 한쪽과 워드마크 ㅇ 점 색 */
export const YELLOW = '#FFC83D';

/**
 * 한글 워드마크 "알록" (디자인 캔버스 Logo 아트보드).
 * 좌표계는 viewBox "7 0 205 100"이고, 획은 굵기 10에 끝과 꺾임이 둥글다.
 */
export const MARK = {
  viewBox: { x: 7, y: 0, width: 205, height: 100 },
  stroke: 10,
  /** ㅇ (점) */
  dot: { cx: 30, cy: 23, r: 23 },
  /** 획: ㅏ의 ㅣ와 짧은 획, 알의 ㄹ, 록의 ㄹ, ㅗ, ㄱ */
  paths: [
    'M76 5 V45',
    'M76 25 H92',
    'M12 65 H88 V80 H12 V95 H90',
    'M126 5 H198 V20 H126 V35 H200',
    'M162 49 V62',
    'M117 62 H207',
    'M128 80 H196 V95',
  ],
} as const;

export const MARK_VIEW_BOX = `${MARK.viewBox.x} ${MARK.viewBox.y} ${MARK.viewBox.width} ${MARK.viewBox.height}`;
export const MARK_ASPECT = MARK.viewBox.width / MARK.viewBox.height;

/**
 * 대각선 캡슐 (앱 아이콘·시작 화면). 100×100 상자 가운데에 가로로 놓고 angle만큼 돌린다.
 * 왼쪽(흰색) 반쪽과 오른쪽(노란색) 반쪽이 x=50에서 만난다.
 */
export const CAPSULE = {
  box: 100,
  angle: -40,
  /** 흰 반쪽: 둥근 끝이 왼쪽 */
  left: 'M50 30 H28 a20 20 0 0 0 0 40 H50 z',
  /** 노란 반쪽: 둥근 끝이 오른쪽 */
  right: 'M50 30 H72 a20 20 0 0 1 0 40 H50 z',
} as const;
