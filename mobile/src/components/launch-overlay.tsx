import * as SplashScreen from 'expo-splash-screen';
import { useEffect, useState } from 'react';
import { StyleSheet } from 'react-native';
import Animated, {
  Easing,
  useAnimatedProps,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withSequence,
  withSpring,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';
import Svg, { Circle, G, Path } from 'react-native-svg';
import { scheduleOnRN } from 'react-native-worklets';

import { MARK, MARK_ASPECT, MARK_VIEW_BOX, YELLOW } from '@/constants/alrok-mark';

// 네이티브 시작 화면(app.json의 expo-splash-screen)과 같은 바탕색·로고 크기.
// 시작 화면 이미지(splash-icon.png)는 로고의 옛 모양을 그대로 그린 것이라, 이 화면의 첫 모습과 똑같다.
const BLUE = '#1B64DA';
const INK = '#FFFFFF';
export const LAUNCH_LOGO_WIDTH = 200;
const WIDTH = LAUNCH_LOGO_WIDTH;
const HEIGHT = WIDTH / MARK_ASPECT;

// 네이티브 시작 화면이 앱 화면보다 먼저 사라지지 않게 붙잡아 두고, 똑같이 그린 이 화면으로 바로 바꾼다.
SplashScreen.preventAutoHideAsync().catch(() => {});
SplashScreen.setOptions({ fade: false });

const AnimatedPath = Animated.createAnimatedComponent(Path);
const AnimatedCircle = Animated.createAnimatedComponent(Circle);

type Progress = SharedValue<number>;

/** 0 = 옛 모양(해례본 식), 1 = 지금 모양. 모음의 점(ㆍ)이 획으로 늘어나고, ㅇ 동그라미 속이 노랗게 찬다. */
function Mark({ aBar, oStem, dot }: { aBar: Progress; oStem: Progress; dot: Progress }) {
  const { stroke, oldDotStroke } = MARK;
  const a = MARK.aBar;
  const o = MARK.oStem;
  const aProps = useAnimatedProps(() => ({
    d: `M${a.x2 - (a.x2 - a.x1) * aBar.value} ${a.y} H${a.x2}`,
    strokeWidth: oldDotStroke - (oldDotStroke - stroke) * Math.min(aBar.value, 1),
  }));
  const oProps = useAnimatedProps(() => ({
    d: `M${o.x} ${o.dotY + (o.y1 - o.dotY) * oStem.value} V${o.dotY + (o.y2 - o.dotY) * oStem.value}`,
    strokeWidth: oldDotStroke - (oldDotStroke - stroke) * Math.min(oStem.value, 1),
  }));
  // 속 빈 동그라미 위에 노란 점이 가운데서부터 커져 테까지 덮는다.
  const fillProps = useAnimatedProps(() => ({ r: MARK.dot.r * dot.value }));

  return (
    <Svg width={WIDTH} height={HEIGHT} viewBox={MARK_VIEW_BOX}>
      <Circle
        cx={MARK.dot.cx}
        cy={MARK.dot.cy}
        r={MARK.dot.r - MARK.oldRingStroke / 2}
        fill="none"
        stroke={INK}
        strokeWidth={MARK.oldRingStroke}
      />
      <AnimatedCircle cx={MARK.dot.cx} cy={MARK.dot.cy} fill={YELLOW} animatedProps={fillProps} />
      <G fill="none" stroke={INK} strokeWidth={stroke} strokeLinecap="round" strokeLinejoin="round">
        {MARK.fixed.map((d) => (
          <Path key={d} d={d} />
        ))}
        <AnimatedPath animatedProps={aProps} />
        <AnimatedPath animatedProps={oProps} />
      </G>
    </Svg>
  );
}

/**
 * 앱을 열 때 애니메이션: 훈민정음 해례본 식 옛 글자(속 빈 ㅇ, 점으로 찍힌 모음)가
 * 획이 늘어나며 지금의 "알록"으로 바뀌고, ㅇ이 노랗게 차오르며 톡 튄 뒤 화면이 커지며 사라진다.
 * 동작 줄이기를 켠 기기에서는 짧게 사라지기만 한다.
 */
export function LaunchOverlay() {
  const [visible, setVisible] = useState(true);
  const reduceMotion = useReducedMotion();
  const aBar = useSharedValue(0);
  const oStem = useSharedValue(0);
  const dot = useSharedValue(0);
  const logo = useSharedValue(1);
  const backdrop = useSharedValue(1);

  useEffect(() => {
    const finish = () => setVisible(false);
    // 이 화면이 그려진 다음 프레임에 네이티브 시작 화면을 내린다 (둘이 똑같아 티가 나지 않는다).
    const frame = requestAnimationFrame(() => {
      SplashScreen.hide();
      if (reduceMotion) {
        backdrop.value = withTiming(0, { duration: 200 }, (done) => {
          if (done) scheduleOnRN(finish);
        });
        return;
      }
      // 점이 획으로: 살짝 튕기듯 늘어난다 (넘치는 만큼은 ㅣ·ㅡ에 겹쳐 보이지 않는다).
      const stretch = { damping: 13, stiffness: 170, mass: 0.9 };
      aBar.value = withDelay(180, withSpring(1, stretch));
      oStem.value = withDelay(320, withSpring(1, stretch));
      dot.value = withDelay(460, withTiming(1, { duration: 360, easing: Easing.bezier(0.2, 0.8, 0.2, 1) }));
      logo.value = withSequence(
        withDelay(820, withTiming(1.07, { duration: 110, easing: Easing.out(Easing.quad) })),
        withSpring(1, { damping: 10, stiffness: 260 }),
        withDelay(120, withTiming(1.3, { duration: 300, easing: Easing.in(Easing.cubic) })),
      );
      backdrop.value = withDelay(
        1180,
        withTiming(0, { duration: 300, easing: Easing.in(Easing.quad) }, (done) => {
          if (done) scheduleOnRN(finish);
        }),
      );
    });
    return () => cancelAnimationFrame(frame);
  }, [reduceMotion, aBar, oStem, dot, logo, backdrop]);

  const backdropStyle = useAnimatedStyle(() => ({ opacity: backdrop.value }));
  const logoStyle = useAnimatedStyle(() => ({ transform: [{ scale: logo.value }] }));

  if (!visible) return null;
  return (
    <Animated.View
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[StyleSheet.absoluteFill, styles.backdrop, backdropStyle]}>
      <Animated.View style={logoStyle}>
        <Mark aBar={aBar} oStem={oStem} dot={dot} />
      </Animated.View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    backgroundColor: BLUE,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 100,
  },
});
