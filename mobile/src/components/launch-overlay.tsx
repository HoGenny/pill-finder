import * as SplashScreen from 'expo-splash-screen';
import { useEffect, useState } from 'react';
import { StyleSheet } from 'react-native';
import Animated, {
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import Svg, { G, Path } from 'react-native-svg';
import { scheduleOnRN } from 'react-native-worklets';

// 네이티브 시작 화면(app.json의 expo-splash-screen)과 같은 바탕색·로고 크기.
// 로고는 아이콘 glyph.svg 좌표에서 splash-icon.png가 그리는 영역(16~104)만 잘라 112pt로 그린다.
const BLUE = '#1B64DA';
const SIZE = 112;
const VIEW_BOX = '16 16 88 88';

// 네이티브 시작 화면이 앱 화면보다 먼저 사라지지 않게 붙잡아 두고, 똑같이 그린 이 화면으로 바로 바꾼다.
SplashScreen.preventAutoHideAsync().catch(() => {});
SplashScreen.setOptions({ fade: false });

function Corners() {
  return (
    <Svg width={SIZE} height={SIZE} viewBox={VIEW_BOX}>
      <G fill="none" stroke="#FFFFFF" strokeWidth={7} strokeLinecap="round" strokeLinejoin="round">
        <Path d="M24 44 V35 a11 11 0 0 1 11 -11 H44" />
        <Path d="M76 24 H85 a11 11 0 0 1 11 11 V44" />
        <Path d="M96 76 V85 a11 11 0 0 1 -11 11 H76" />
        <Path d="M44 96 H35 a11 11 0 0 1 -11 -11 V76" />
      </G>
    </Svg>
  );
}

function Pill() {
  return (
    <Svg width={SIZE} height={SIZE} viewBox={VIEW_BOX}>
      <G transform="rotate(-40 60 60)">
        <Path d="M46 46 H60 V74 H46 a14 14 0 0 1 0 -28z" fill="#FFFFFF" />
        <Path d="M60 46 H74 a14 14 0 0 1 0 28 H60z" fill="#FFC83D" />
      </G>
    </Svg>
  );
}

/**
 * 앱을 열 때 애니메이션: 스캔 모서리가 알약을 향해 좁혀지고(찾았다), 알약이 톡 튄 뒤
 * 화면이 커지며 사라져 홈이 드러난다. 동작 줄이기를 켠 기기에서는 짧게 사라지기만 한다.
 */
export function LaunchOverlay() {
  const [visible, setVisible] = useState(true);
  const reduceMotion = useReducedMotion();
  const corners = useSharedValue(1);
  const pill = useSharedValue(1);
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
      const ease = Easing.out(Easing.cubic);
      corners.value = withDelay(
        150,
        withSequence(withTiming(0.84, { duration: 260, easing: ease }), withSpring(1, { damping: 12, stiffness: 220 })),
      );
      pill.value = withDelay(
        330,
        withSequence(withTiming(1.18, { duration: 150, easing: ease }), withSpring(1, { damping: 9, stiffness: 260 })),
      );
      logo.value = withDelay(720, withTiming(1.35, { duration: 320, easing: Easing.in(Easing.cubic) }));
      backdrop.value = withDelay(
        720,
        withTiming(0, { duration: 320, easing: Easing.in(Easing.quad) }, (done) => {
          if (done) scheduleOnRN(finish);
        }),
      );
    });
    return () => cancelAnimationFrame(frame);
  }, [reduceMotion, corners, pill, logo, backdrop]);

  const backdropStyle = useAnimatedStyle(() => ({ opacity: backdrop.value }));
  const logoStyle = useAnimatedStyle(() => ({ transform: [{ scale: logo.value }] }));
  const cornersStyle = useAnimatedStyle(() => ({ transform: [{ scale: corners.value }] }));
  const pillStyle = useAnimatedStyle(() => ({ transform: [{ scale: pill.value }] }));

  if (!visible) return null;
  return (
    <Animated.View
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[StyleSheet.absoluteFill, styles.backdrop, backdropStyle]}>
      <Animated.View style={[styles.logo, logoStyle]}>
        <Animated.View style={[StyleSheet.absoluteFill, cornersStyle]}>
          <Corners />
        </Animated.View>
        <Animated.View style={[StyleSheet.absoluteFill, pillStyle]}>
          <Pill />
        </Animated.View>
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
  logo: {
    width: SIZE,
    height: SIZE,
  },
});
