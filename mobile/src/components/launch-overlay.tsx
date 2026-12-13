import * as SplashScreen from 'expo-splash-screen';
import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, {
  Easing,
  interpolate,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withSequence,
  withSpring,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';
import Svg, { Path } from 'react-native-svg';
import { scheduleOnRN } from 'react-native-worklets';

import { AlrokLogo } from '@/components/alrok-logo';
import { BLUE, CAPSULE, YELLOW } from '@/constants/alrok-mark';

// 네이티브 시작 화면(app.json의 expo-splash-screen)과 같은 바탕색·캡슐 크기.
// splash-icon.png는 CAPSULE 상자(100×100)를 돌려 그린 것이고, app.json imageWidth가 이 CAPSULE_SIZE와 같다.
export const CAPSULE_SIZE = 150;
const WORD_HEIGHT = 92;

// 네이티브 시작 화면이 앱 화면보다 먼저 사라지지 않게 붙잡아 두고, 똑같이 그린 이 화면으로 바로 바꾼다.
SplashScreen.preventAutoHideAsync().catch(() => {});
SplashScreen.setOptions({ fade: false });

// 캡슐이 깨질 때 흩어지는 가루: [각도(도), 거리(pt), 지름(pt), 노란색인지]
const BITS: [number, number, number, boolean][] = [
  [-130, 96, 10, false],
  [-95, 78, 7, true],
  [-60, 104, 9, true],
  [-20, 84, 6, false],
  [15, 100, 8, true],
  [50, 90, 10, true],
  [85, 76, 6, false],
  [120, 102, 9, false],
  [160, 86, 7, true],
  [195, 98, 8, false],
];

function Bit({ burst, angle, distance, size, yellow }: { burst: SharedValue<number> } & BitProps) {
  const rad = (angle * Math.PI) / 180;
  const style = useAnimatedStyle(() => ({
    opacity: interpolate(burst.value, [0, 0.05, 0.6, 1], [0, 1, 1, 0]),
    transform: [
      { translateX: Math.cos(rad) * distance * burst.value },
      { translateY: Math.sin(rad) * distance * burst.value },
      { scale: 1 - 0.5 * burst.value },
    ],
  }));
  return (
    <Animated.View
      style={[
        styles.bit,
        { width: size, height: size, borderRadius: size / 2, backgroundColor: yellow ? YELLOW : '#FFFFFF' },
        style,
      ]}
    />
  );
}
type BitProps = { angle: number; distance: number; size: number; yellow: boolean };

function Half({ d, fill }: { d: string; fill: string }) {
  return (
    <Svg width={CAPSULE_SIZE} height={CAPSULE_SIZE} viewBox={`0 0 ${CAPSULE.box} ${CAPSULE.box}`}>
      <Path d={d} fill={fill} />
    </Svg>
  );
}

/**
 * 앱을 열 때 애니메이션: 대각선 캡슐이 움찔 떨다가 이음매에서 쪼개져 두 반쪽이 양쪽으로 날아가고,
 * 가루가 흩어지며 커지는 사이 가운데서 "알록"이 튀어나온다. 잠깐 머문 뒤 화면이 커지며 사라진다.
 * 동작 줄이기를 켠 기기에서는 짧게 사라지기만 한다.
 */
export function LaunchOverlay() {
  const [visible, setVisible] = useState(true);
  const reduceMotion = useReducedMotion();
  const shake = useSharedValue(0); // 캡슐 흔들림 (도)
  const squeeze = useSharedValue(1); // 깨지기 전 움츠림
  const split = useSharedValue(0); // 0 = 붙어 있음, 1 = 다 흩어짐
  const burst = useSharedValue(0);
  const word = useSharedValue(0);
  const exit = useSharedValue(0);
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
      const t = (ms: number) => ({ duration: ms, easing: Easing.inOut(Easing.quad) });
      shake.value = withDelay(
        120,
        withSequence(
          withTiming(-6, t(60)),
          withTiming(6, t(80)),
          withTiming(-5, t(70)),
          withTiming(4, t(70)),
          withTiming(0, t(60)),
        ),
      );
      squeeze.value = withDelay(120, withTiming(0.9, { duration: 340, easing: Easing.out(Easing.quad) }));
      split.value = withDelay(470, withTiming(1, { duration: 560, easing: Easing.out(Easing.cubic) }));
      burst.value = withDelay(470, withTiming(1, { duration: 680, easing: Easing.out(Easing.quad) }));
      word.value = withDelay(530, withSpring(1, { damping: 11, stiffness: 170 }));
      exit.value = withDelay(1300, withTiming(1, { duration: 300, easing: Easing.in(Easing.cubic) }));
      backdrop.value = withDelay(
        1300,
        withTiming(0, { duration: 300, easing: Easing.in(Easing.quad) }, (done) => {
          if (done) scheduleOnRN(finish);
        }),
      );
    });
    return () => cancelAnimationFrame(frame);
  }, [reduceMotion, shake, squeeze, split, burst, word, exit, backdrop]);

  const backdropStyle = useAnimatedStyle(() => ({ opacity: backdrop.value }));
  const capsuleStyle = useAnimatedStyle(() => ({
    transform: [{ rotate: `${CAPSULE.angle + shake.value}deg` }, { scale: squeeze.value * (1 + 0.7 * split.value) }],
  }));
  // 두 반쪽은 캡슐 축을 따라 서로 반대로 밀려나며 바깥으로 젖혀지고 사라진다.
  const leftStyle = useAnimatedStyle(() => ({
    opacity: interpolate(split.value, [0, 0.45, 1], [1, 1, 0]),
    transform: [{ translateX: -CAPSULE_SIZE * 0.5 * split.value }, { rotate: `${-28 * split.value}deg` }],
  }));
  const rightStyle = useAnimatedStyle(() => ({
    opacity: interpolate(split.value, [0, 0.45, 1], [1, 1, 0]),
    transform: [{ translateX: CAPSULE_SIZE * 0.5 * split.value }, { rotate: `${28 * split.value}deg` }],
  }));
  const wordStyle = useAnimatedStyle(() => ({
    opacity: Math.min(1, word.value * 1.6),
    transform: [{ scale: (0.55 + 0.45 * word.value) * (1 + 0.25 * exit.value) }],
  }));

  if (!visible) return null;
  return (
    <Animated.View
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[StyleSheet.absoluteFill, styles.backdrop, backdropStyle]}>
      <View style={styles.layer}>
        <Animated.View style={wordStyle}>
          <AlrokLogo height={WORD_HEIGHT} ink="#FFFFFF" />
        </Animated.View>
      </View>
      <View style={styles.layer}>
        {BITS.map(([angle, distance, size, yellow]) => (
          <Bit key={angle} burst={burst} angle={angle} distance={distance} size={size} yellow={yellow} />
        ))}
      </View>
      <View style={styles.layer}>
        <Animated.View style={[styles.capsule, capsuleStyle]}>
          <Animated.View style={[StyleSheet.absoluteFill, leftStyle]}>
            <Half d={CAPSULE.left} fill="#FFFFFF" />
          </Animated.View>
          <Animated.View style={[StyleSheet.absoluteFill, rightStyle]}>
            <Half d={CAPSULE.right} fill={YELLOW} />
          </Animated.View>
        </Animated.View>
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    backgroundColor: BLUE,
    zIndex: 100,
  },
  layer: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  capsule: {
    width: CAPSULE_SIZE,
    height: CAPSULE_SIZE,
  },
  bit: {
    position: 'absolute',
  },
});
