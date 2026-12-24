import { router } from 'expo-router';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  AccessibilityInfo,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
  useWindowDimensions,
  type ScrollViewInstance,
} from 'react-native';
import Animated, {
  cancelAnimation,
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { scheduleOnRN } from 'react-native-worklets';

import { Icon } from '@/components/icon';
import { LoginButtons } from '@/components/login-buttons';
import { ART_SIZE, ArtScale, BagArt, PharmacyArt, SearchArt } from '@/components/onboarding-art';
import { ThemedText } from '@/components/themed-text';
import { MaxContentWidth } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { useAuth } from '@/lib/auth';
import { onboarding } from '@/lib/onboarding';

// 처음 실행했을 때 한 번 보여 주는 소개 화면 (디자인 캔버스 Onboarding-1·2·3).
// 3장이 위쪽 막대와 함께 저절로 넘어가고, 옆으로 밀거나 화면 왼쪽·오른쪽 가장자리를 눌러 넘길 수도 있다.
// VoiceOver를 켜 두면 저절로 넘기지 않고, 위쪽 막대에서 위아래로 쓸어 장을 넘긴다.
// 아래에는 로그인 버튼이 계속 붙어 있다.
const PAGE_MS = 5000;
// 마지막 장의 안내 상자(위아래 안쪽 여백 24 + 글줄)와 그 위아래 여백(30)이 차지할 자리. 기본 글자 크기에서 72.
const NOTE_LINE = 18;
function noteSpace(lines: number, fontScale: number): number {
  return 30 + 24 + Math.ceil(lines * NOTE_LINE * fontScale);
}

const PAGES: { title: string; body: string; art: ReactNode }[] = [
  {
    title: '사진 한 장으로\n이 약이 뭔지 찾아요',
    body: '낱알을 찍으면 가능성 높은 후보를 보여 드려요.',
    art: <SearchArt />,
  },
  { title: '약봉투를 찍으면\n내 약통에 정리돼요', body: '복약 알림까지 한 번에 만들 수 있어요.', art: <BagArt /> },
  { title: '지금 문 연 약국도\n바로 찾아요', body: '영업 중인 가장 가까운 약국을 알려 드려요.', art: <PharmacyArt /> },
];

function Bar({ index, page, progress }: { index: number; page: number; progress: SharedValue<number> }) {
  const theme = useTheme();
  const fill = useAnimatedStyle(() => ({
    width: `${(index < page ? 1 : index === page ? progress.value : 0) * 100}%`,
  }));
  return (
    <View style={[styles.bar, { backgroundColor: theme.toggleOff }]}>
      <Animated.View style={[styles.barFill, { backgroundColor: theme.accent }, fill]} />
    </View>
  );
}

/** VoiceOver(화면 읽기)가 켜져 있는지. 앱을 쓰는 중에 켜고 끄는 것도 따라간다. */
function useScreenReader(): boolean {
  const [enabled, setEnabled] = useState(false);
  useEffect(() => {
    let alive = true;
    AccessibilityInfo.isScreenReaderEnabled()
      .then((on) => alive && setEnabled(on))
      .catch(() => {});
    const subscription = AccessibilityInfo.addEventListener('screenReaderChanged', setEnabled);
    return () => {
      alive = false;
      subscription.remove();
    };
  }, []);
  return enabled;
}

export default function OnboardingScreen() {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const { width, fontScale } = useWindowDimensions();
  const auth = useAuth();
  const reduceMotion = useReducedMotion();
  const screenReader = useScreenReader();
  // 움직임 줄이기나 VoiceOver를 켜 두면 저절로 넘기지 않는다 (읽는 중에 장이 바뀌지 않게).
  const autoAdvance = !reduceMotion && !screenReader;
  const scroll = useRef<ScrollViewInstance>(null);
  const [page, setPage] = useState(0);
  // 같은 장을 처음부터 다시 채울 때 올린다 (첫 장에서 왼쪽을 누르면).
  const [round, setRound] = useState(0);
  const progress = useSharedValue(0);
  // 장마다 그림이 들어갈 자리. 가장 좁은 장에 맞춘 배율 하나로 세 그림을 같은 크기로 그린다.
  const [artBoxes, setArtBoxes] = useState<Record<number, { w: number; h: number }>>({});
  const last = PAGES.length - 1;
  // 글자를 키우면 안내 문구가 두세 줄로 내려가므로 그만큼 자리를 더 남긴다. 기본 크기에서는 한 줄(넘치면 살짝 작게).
  const noteLines = fontScale <= 1 ? 1 : fontScale <= 1.6 ? 2 : 3;
  const boxes = Object.entries(artBoxes).map(([i, b]) =>
    // 마지막 장은 그림 아래에 안내 상자 자리를 남긴다.
    // 아주 큰 글자에서는 남는 자리가 없을 수 있어 0 밑으로 내려가지 않게 한다 (음수 배율이면 높이가 음수가 된다).
    Number(i) === last ? { w: b.w, h: Math.max(0, b.h - noteSpace(noteLines, fontScale)) } : b,
  );
  const artScale =
    boxes.length === PAGES.length
      ? Math.min(...boxes.map((b) => Math.min(b.w / ART_SIZE.width, b.h / ART_SIZE.height)))
      : null;

  // 이 화면이 닫히면(둘러보기, 로그인) 다시 보여 주지 않는다.
  useEffect(() => () => void onboarding.finish(), []);

  // 여기서 로그인하면: 처음이면 가입 화면으로, 이미 가입했으면 닫는다.
  useEffect(() => {
    if (auth.status === 'needsSignup') router.replace('/signup');
    else if (auth.status === 'signedIn' && router.canGoBack()) router.back();
  }, [auth.status]);

  function goTo(next: number) {
    if (next === page) {
      setRound((r) => r + 1);
      return;
    }
    scroll.current?.scrollTo({ x: next * width, animated: true });
    setPage(next);
  }

  // 화면 왼쪽 1/3을 누르면 이전 장, 오른쪽 1/3을 누르면 다음 장 (이야기 넘기듯).
  function tap(x: number) {
    if (x < width / 3) goTo(Math.max(page - 1, 0));
    else if (x > (width * 2) / 3 && page < last) goTo(page + 1);
  }

  // 지금 장의 막대를 채우고, 다 차면 다음 장으로. 움직임 줄이기·VoiceOver를 켜 두면 저절로 넘기지 않는다.
  useEffect(() => {
    if (!autoAdvance) {
      cancelAnimation(progress);
      progress.value = 1;
      return;
    }
    progress.value = 0;
    progress.value = withTiming(1, { duration: PAGE_MS, easing: Easing.linear }, (finished) => {
      if (finished && page < last) scheduleOnRN(goTo, page + 1);
    });
    return () => cancelAnimation(progress);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page, round, autoAdvance]);

  return (
    <View style={[styles.screen, { backgroundColor: theme.background, paddingTop: insets.top + 12 }]}>
      <View
        style={[styles.bars, styles.inset]}
        accessible
        accessibilityRole="adjustable"
        accessibilityLabel="소개"
        accessibilityValue={{ text: `${PAGES.length}장 중 ${page + 1}장` }}
        accessibilityHint="위아래로 쓸어 장을 넘겨요"
        accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
        onAccessibilityAction={(e) => {
          if (e.nativeEvent.actionName === 'increment' && page < last) goTo(page + 1);
          else if (e.nativeEvent.actionName === 'decrement' && page > 0) goTo(page - 1);
        }}>
        {PAGES.map((_, i) => (
          <Bar key={i} index={i} page={page} progress={progress} />
        ))}
      </View>

      <ScrollView
        ref={scroll}
        horizontal
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        style={styles.pager}
        onMomentumScrollEnd={(e) => setPage(Math.round(e.nativeEvent.contentOffset.x / width))}>
        {PAGES.map((item, i) => (
          <Pressable
            key={item.title}
            accessible={false}
            // VoiceOver는 지금 장만 읽는다 (옆 장의 글로 넘어가 화면과 막대가 어긋나지 않게).
            accessibilityElementsHidden={i !== page}
            importantForAccessibility={i === page ? 'auto' : 'no-hide-descendants'}
            onPress={(e) => tap(e.nativeEvent.pageX)}
            style={[styles.page, { width }, i === last && styles.lastPage]}>
            <View style={styles.inset}>
              <ThemedText style={styles.title}>{item.title}</ThemedText>
              <ThemedText themeColor="textSecondary" style={styles.body}>
                {item.body}
              </ThemedText>
            </View>
            <View style={[styles.art, styles.inset]}>
              <View
                style={styles.artBox}
                onLayout={(e) => {
                  const { width: w, height: h } = e.nativeEvent.layout;
                  setArtBoxes((all) => (all[i]?.w === w && all[i]?.h === h ? all : { ...all, [i]: { w, h } }));
                }}>
                {i === last ? (
                  <>
                    <View style={artScale ? { height: ART_SIZE.height * artScale } : styles.artBox}>
                      <ArtScale.Provider value={artScale}>{item.art}</ArtScale.Provider>
                    </View>
                    {/* 그림과 로그인 버튼 사이 한가운데 (위아래 여백이 같게) */}
                    <View style={styles.noteSlot}>
                      <View style={[styles.note, { backgroundColor: theme.backgroundElement }]}>
                        <Icon name="shield" size={18} color={theme.accent} strokeWidth={2} />
                        <ThemedText
                          style={styles.noteText}
                          numberOfLines={noteLines}
                          adjustsFontSizeToFit
                          minimumFontScale={0.85}>
                          결과는 참고용이에요. 복용 전 약사와 상담하세요.
                        </ThemedText>
                      </View>
                    </View>
                  </>
                ) : (
                  <ArtScale.Provider value={artScale}>{item.art}</ArtScale.Provider>
                )}
              </View>
            </View>
          </Pressable>
        ))}
      </ScrollView>

      <View style={[styles.inset, { paddingBottom: insets.bottom + 12 }]}>
        <LoginButtons onSkip={() => router.back()} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
  },
  inset: {
    width: '100%',
    maxWidth: MaxContentWidth,
    alignSelf: 'center',
    paddingHorizontal: 24,
  },
  bars: {
    flexDirection: 'row',
    gap: 6,
  },
  bar: {
    flex: 1,
    height: 4,
    borderRadius: 2,
    overflow: 'hidden',
  },
  barFill: {
    height: '100%',
    borderRadius: 2,
  },
  pager: {
    flex: 1,
  },
  page: {
    paddingTop: 32,
    paddingBottom: 20,
  },
  // 안내 상자가 버튼 바로 위까지 쓰므로 아래 여백 없이 (여백은 상자 위아래로 똑같이 나뉜다)
  lastPage: {
    paddingBottom: 0,
  },
  title: {
    fontSize: 28,
    lineHeight: 36,
    fontWeight: 800,
    letterSpacing: -0.8,
  },
  body: {
    marginTop: 8,
    fontSize: 15,
    lineHeight: 23,
  },
  art: {
    flex: 1,
    marginTop: 28,
  },
  artBox: {
    flex: 1,
  },
  noteSlot: {
    flex: 1,
    justifyContent: 'center',
  },
  note: {
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderRadius: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  noteText: {
    flexShrink: 1,
    fontSize: 13,
    lineHeight: 18,
  },
});
