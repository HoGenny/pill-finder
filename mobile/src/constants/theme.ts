import '@/global.css';

import { Platform } from 'react-native';

// 홈 화면 시안의 색. 라이트가 기준이고 다크는 같은 역할로 맞췄다.
// accent는 글자·아이콘·테두리에, accentFill은 흰 글자(onAccent)를 올리는 바탕(버튼, 고른 칩, 체크 상자)에 쓴다.
// 라이트는 둘이 같은 색이다. 다크는 한 색으로 둘 다 4.5:1을 넘길 수 없어 나눴다
// (다크 accent: accentSoft 위 4.90, 카드 위 5.50, 바탕 위 6.40 / 흰 글자와 accentFill 5.21).
export const Colors = {
  light: {
    text: '#191F28',
    background: '#F2F4F6',
    backgroundElement: '#FFFFFF',
    backgroundSelected: '#E5E8EB',
    textSecondary: '#4E5968',
    border: '#E5E8EB',
    toggleOff: '#C9CFD8',
    accent: '#1B64DA',
    accentFill: '#1B64DA',
    accentSoft: '#E8F0FE',
    onAccent: '#FFFFFF',
    warningBackground: '#FFF4E0',
    warningText: '#7A4B00',
    // 회수 대상·지우기(빨강), 주의(주황), 영업 중·괜찮음(초록)
    danger: '#C42B1C',
    dangerSoft: '#FDECEA',
    caution: '#B93A0A',
    cautionSoft: '#FFF1E8',
    safe: '#0B6B49',
    safeSoft: '#E3F4EC',
    shadow: 'rgba(25, 31, 40, 0.10)',
  },
  dark: {
    text: '#F2F4F6',
    background: '#101215',
    backgroundElement: '#1E2126',
    backgroundSelected: '#2B2F36',
    textSecondary: '#A9B1BC',
    border: '#30343B',
    toggleOff: '#454A52',
    accent: '#5897F5',
    accentFill: '#2A68D4',
    accentSoft: '#1B2A44',
    onAccent: '#FFFFFF',
    warningBackground: '#3A2C12',
    warningText: '#F5C97A',
    danger: '#FF8A80',
    dangerSoft: '#3A1A1A',
    caution: '#FFB088',
    cautionSoft: '#3A2116',
    safe: '#7FD6A8',
    safeSoft: '#12301F',
    shadow: 'rgba(0, 0, 0, 0.45)',
  },
} as const;

export type ThemeColor = keyof typeof Colors.light & keyof typeof Colors.dark;

export const Fonts = Platform.select({
  ios: {
    /** iOS `UIFontDescriptorSystemDesignDefault` */
    sans: 'system-ui',
    /** iOS `UIFontDescriptorSystemDesignSerif` */
    serif: 'ui-serif',
    /** iOS `UIFontDescriptorSystemDesignRounded` */
    rounded: 'ui-rounded',
    /** iOS `UIFontDescriptorSystemDesignMonospaced` */
    mono: 'ui-monospace',
  },
  default: {
    sans: 'normal',
    serif: 'serif',
    rounded: 'normal',
    mono: 'monospace',
  },
  web: {
    sans: 'var(--font-display)',
    serif: 'var(--font-serif)',
    rounded: 'var(--font-rounded)',
    mono: 'var(--font-mono)',
  },
});

export const Spacing = {
  half: 2,
  one: 4,
  two: 8,
  three: 16,
  four: 24,
  five: 32,
  six: 64,
} as const;

export const MaxContentWidth = 640;
