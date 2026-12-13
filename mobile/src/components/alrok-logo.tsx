import { View } from 'react-native';
import Svg, { Circle, G, Path } from 'react-native-svg';

import { MARK, MARK_ASPECT, MARK_VIEW_BOX } from '@/constants/alrok-mark';
import { useColorScheme } from '@/hooks/use-color-scheme';

type Props = {
  /** 로고 높이. 너비는 시안 비율(205:100)을 따른다. */
  height?: number;
};

/** 시안(로고)의 한글 워드마크 "알록". 밝은 화면은 잉크 글자, 어두운 화면은 흰 글자에 ㅇ은 늘 파란 점. */
export function AlrokLogo({ height = 36 }: Props) {
  const dark = useColorScheme() === 'dark';
  const ink = dark ? '#FFFFFF' : '#191F28';
  const dot = dark ? '#3D7FEA' : '#1B64DA';
  const { aBar, oStem } = MARK;
  return (
    <View accessible accessibilityRole="header" accessibilityLabel="알록">
      <Svg width={height * MARK_ASPECT} height={height} viewBox={MARK_VIEW_BOX}>
        <Circle cx={MARK.dot.cx} cy={MARK.dot.cy} r={MARK.dot.r} fill={dot} />
        <G fill="none" stroke={ink} strokeWidth={MARK.stroke} strokeLinecap="round" strokeLinejoin="round">
          {MARK.fixed.map((d) => (
            <Path key={d} d={d} />
          ))}
          <Path d={`M${aBar.x1} ${aBar.y} H${aBar.x2}`} />
          <Path d={`M${oStem.x} ${oStem.y1} V${oStem.y2}`} />
        </G>
      </Svg>
    </View>
  );
}
