import { View } from 'react-native';
import Svg, { Circle, G, Path } from 'react-native-svg';

import { useColorScheme } from '@/hooks/use-color-scheme';

type Props = {
  /** 로고 높이. 너비는 시안 비율(205:100)을 따른다. */
  height?: number;
};

/** 시안(로고)의 한글 워드마크 "알록". 밝은 화면은 잉크 글자에 파란 점, 어두운 화면은 흰 글자에 노란 점. */
export function AlrokLogo({ height = 36 }: Props) {
  const dark = useColorScheme() === 'dark';
  const ink = dark ? '#FFFFFF' : '#191F28';
  const dot = dark ? '#FFC83D' : '#1B64DA';
  return (
    <View accessible accessibilityRole="header" accessibilityLabel="알록">
      <Svg width={(height * 205) / 100} height={height} viewBox="7 0 205 100">
        <G fill="none" stroke={ink} strokeWidth={10} strokeLinecap="round" strokeLinejoin="round">
          <Circle cx={30} cy={23} r={23} fill={dot} stroke="none" />
          <Path d="M76 5 V45 M76 25 H92" />
          <Path d="M12 65 H88 V80 H12 V95 H90" />
          <Path d="M126 5 H198 V20 H126 V35 H200" />
          <Path d="M162 49 V62 M117 62 H207" />
          <Path d="M128 80 H196 V95" />
        </G>
      </Svg>
    </View>
  );
}
