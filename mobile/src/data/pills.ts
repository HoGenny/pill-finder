import type { Pill } from '@/lib/types';

import raw from './pills.json';

/**
 * 앱이 검색하는 약 목록.
 * 지금은 예시 데이터이고, `ml/scripts/fetch_pill_info.py`를 실행하면 식약처 데이터로 바뀐다.
 */
export const pills: Pill[] = raw as Pill[];

export const usingSampleData = pills.length > 0 && pills.every((p) => p.sample);

const byId = new Map(pills.map((p) => [p.id, p]));

export function findPill(id: string): Pill | undefined {
  return byId.get(id);
}

/** 모양 선택지. 식약처 데이터에서 쓰는 이름이다. */
export const SHAPES = ['원형', '타원형', '장방형', '삼각형', '사각형', '마름모형', '반원형', '오각형', '육각형', '팔각형', '기타'] as const;

/** 색 선택지와 화면에 칠할 색. 식약처 데이터에서 쓰는 이름이다. */
export const COLORS: { name: string; swatch: string }[] = [
  { name: '하양', swatch: '#FFFFFF' },
  { name: '노랑', swatch: '#F5D547' },
  { name: '주황', swatch: '#F29A3A' },
  { name: '분홍', swatch: '#F4A6C0' },
  { name: '빨강', swatch: '#E0463E' },
  { name: '갈색', swatch: '#8B5A3C' },
  { name: '연두', swatch: '#A7D86B' },
  { name: '초록', swatch: '#3FA36B' },
  { name: '청록', swatch: '#2FA7A0' },
  { name: '파랑', swatch: '#3C7FE0' },
  { name: '남색', swatch: '#2F3F8F' },
  { name: '자주', swatch: '#9C3D7A' },
  { name: '보라', swatch: '#8A5CD0' },
  { name: '회색', swatch: '#9AA0A6' },
  { name: '검정', swatch: '#222222' },
  { name: '투명', swatch: 'transparent' },
];
