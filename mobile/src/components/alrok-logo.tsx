import { View } from 'react-native';
import Svg, { Circle, G, Path } from 'react-native-svg';

import { MARK, MARK_ASPECT, MARK_VIEW_BOX, YELLOW } from '@/constants/alrok-mark';
import { useColorScheme } from '@/hooks/use-color-scheme';

type Props = {
  /** 로고 높이. 너비는 시안 비율(205:100)을 따른다. */
  height?: number;
  /** 글자 색. 주지 않으면 밝은 화면은 잉크, 어두운 화면은 흰색. */
  ink?: string;
};

/** 한글 워드마크 "알록". ㅇ은 늘 노란 점. */
export function AlrokLogo({ height = 36, ink }: Props) {
  const dark = useColorScheme() === 'dark';
  const color = ink ?? (dark ? '#FFFFFF' : '#191F28');
  return (
    <View accessible accessibilityRole="header" accessibilityLabel="알록">
      <Svg width={height * MARK_ASPECT} height={height} viewBox={MARK_VIEW_BOX}>
        <Circle cx={MARK.dot.cx} cy={MARK.dot.cy} r={MARK.dot.r} fill={YELLOW} />
        <G fill="none" stroke={color} strokeWidth={MARK.stroke} strokeLinecap="round" strokeLinejoin="round">
          {MARK.paths.map((d) => (
            <Path key={d} d={d} />
          ))}
        </G>
      </Svg>
    </View>
  );
}
