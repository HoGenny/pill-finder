import { createContext, useContext, useState, type ReactNode } from 'react';
import { StyleSheet, Text, View, type ViewStyle } from 'react-native';
import Svg, { Defs, LinearGradient, Path, Rect, Stop } from 'react-native-svg';

import { Icon } from '@/components/icon';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { useTheme } from '@/hooks/use-theme';

// 첫 실행 소개 화면의 그림 3장 (디자인 캔버스 Onboarding-1·2·3).
// 세 장 모두 시안 크기(342 × 340) 그대로 그리고, 화면에 남은 자리에 맞춰 통째로 줄이거나 늘린다.
const W = 342;
const H = 340;
export const ART_SIZE = { width: W, height: H };

/** 여러 장의 그림을 같은 크기로 맞출 때 쓰는 공통 배율. 없으면 각자 남은 자리에 맞춘다. */
export const ArtScale = createContext<number | null>(null);

/** 시안 크기(W × H)로 그린 그림을 비율 그대로 키우거나 줄인다. */
function Scene({ children }: { children: ReactNode }) {
  const shared = useContext(ArtScale);
  const [box, setBox] = useState<{ w: number; h: number } | null>(null);
  const height = H;
  const scale = shared ?? (box ? Math.min(box.w / W, box.h / H) : 0);
  return (
    <View
      style={styles.sceneBox}
      onLayout={(e) => setBox({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}>
      {scale > 0 && (
        <View style={{ width: W * scale, height: height * scale }}>
          <View style={{ width: W, height, transform: [{ scale }], transformOrigin: 'top left' }}>{children}</View>
        </View>
      )}
    </View>
  );
}

function Corner({ style }: { style: ViewStyle }) {
  return <View style={[styles.corner, style]} />;
}

/** 1. 사진 한 장으로 찾기: 뷰파인더 속 캡슐과 인식 결과 카드 */
export function SearchArt() {
  const theme = useTheme();
  return (
    <Scene>
      <View style={[styles.card, { height: H, backgroundColor: '#1B64DA' }]}>
        <Corner style={{ left: 44, top: 40, borderLeftWidth: 4, borderTopWidth: 4, borderTopLeftRadius: 14 }} />
        <Corner style={{ right: 44, top: 40, borderRightWidth: 4, borderTopWidth: 4, borderTopRightRadius: 14 }} />
        <Corner style={{ left: 44, top: 176, borderLeftWidth: 4, borderBottomWidth: 4, borderBottomLeftRadius: 14 }} />
        <Corner
          style={{ right: 44, top: 176, borderRightWidth: 4, borderBottomWidth: 4, borderBottomRightRadius: 14 }}
        />
        <View style={styles.capsule}>
          <Svg width={166} height={68}>
            <Defs>
              <LinearGradient id="capsule" x1="0.3" y1="0.2" x2="0.75" y2="1">
                <Stop offset="0" stopColor="#FFFFFF" />
                <Stop offset="0.55" stopColor="#FFFFFF" />
                <Stop offset="1" stopColor="#D5DBE6" />
              </LinearGradient>
            </Defs>
            <Rect width={166} height={68} rx={34} fill="url(#capsule)" />
            <Rect x={82} y={10} width={2} height={48} fill="#C4CBD8" />
          </Svg>
        </View>
        <View style={[styles.result, { backgroundColor: theme.backgroundElement }]}>
          <View style={[styles.resultIcon, { backgroundColor: theme.accentSoft }]}>
            <View style={[styles.miniCapsule, { borderColor: theme.accent }]} />
          </View>
          <View style={styles.resultText}>
            <View style={[styles.line, { width: '70%', height: 10, backgroundColor: theme.text }]} />
            <View style={[styles.meter, { backgroundColor: theme.border }]}>
              <View style={[styles.meterFill, { backgroundColor: theme.accent }]} />
            </View>
          </View>
        </View>
      </View>
    </Scene>
  );
}

/** 2. 약봉투를 찍으면 내 약통에 정리: 약봉투, 정리된 약 3개, 복약 알림 */
export function BagArt() {
  const theme = useTheme();
  const dark = useColorScheme() === 'dark';
  const paper = theme.backgroundElement;
  const ink = theme.text;
  const faint = theme.toggleOff;
  const pills = [
    <View key="a" style={[styles.rowPill, { borderColor: '#8B95A1', backgroundColor: paper }]} />,
    <View key="b" style={styles.rowDot} />,
    <View key="c" style={[styles.rowPill, { borderWidth: 0, backgroundColor: '#FF8A3D' }]} />,
  ];
  return (
    <Scene>
      <View style={[styles.card, { height: H, backgroundColor: dark ? theme.accentSoft : '#DCE8FD' }]}>
        <View style={[styles.receipt, { backgroundColor: paper }]}>
          <View style={[styles.receiptHead, { backgroundColor: '#1B64DA' }]} />
          <View style={[styles.line, { width: '80%', height: 8, backgroundColor: ink }]} />
          <View style={[styles.line, { width: '100%', backgroundColor: faint }]} />
          <View style={[styles.line, { width: '64%', backgroundColor: faint }]} />
          <View style={[styles.rule, { backgroundColor: theme.border }]} />
          <View style={[styles.line, { width: '72%', height: 8, backgroundColor: ink }]} />
          <View style={[styles.line, { width: '100%', backgroundColor: faint }]} />
          <View style={[styles.line, { width: '50%', backgroundColor: faint }]} />
        </View>
        <View style={styles.rows}>
          {pills.map((pill) => (
            <View key={pill.key} style={[styles.row, { backgroundColor: paper }]}>
              {pill}
              <View style={[styles.line, styles.rowLine, { backgroundColor: ink }]} />
              <Icon name="check" size={18} color={theme.accent} strokeWidth={3} />
            </View>
          ))}
        </View>
        <View style={styles.chipWrap}>
          <View style={[styles.chip, { backgroundColor: '#1B64DA' }]}>
            <Icon name="bell" size={18} color="#FFFFFF" strokeWidth={2} />
            <Text style={styles.chipText}>점심 12:30</Text>
          </View>
        </View>
      </View>
    </Scene>
  );
}

/** 3. 지금 문 연 약국: 지도, 내 위치, 약국 핀 */
export function PharmacyArt() {
  const theme = useTheme();
  const dark = useColorScheme() === 'dark';
  const road = dark ? '#3A3F47' : '#FFFFFF';
  const block = dark ? '#2E333B' : '#D5DCE5';
  return (
    <Scene>
      <View style={[styles.card, { height: H, backgroundColor: dark ? '#22262C' : '#E4E9EF' }]}>
        <View style={[styles.abs, { left: -20, right: -20, top: 116, height: 22, backgroundColor: road }]} />
        <View style={[styles.abs, { left: 118, top: -20, bottom: -20, width: 22, backgroundColor: road }]} />
        <View
          style={[
            styles.abs,
            { left: -40, right: -40, top: 234, height: 16, backgroundColor: road, transform: [{ rotate: '-9deg' }] },
          ]}
        />
        <View style={[styles.block, { left: 22, top: 42, width: 78, height: 56, backgroundColor: block }]} />
        <View style={[styles.block, { left: 160, top: 40, width: 110, height: 58, backgroundColor: block }]} />
        <View
          style={[
            styles.block,
            { right: -10, top: 156, width: 90, height: 50, backgroundColor: dark ? '#1B2A44' : '#C9DDF7' },
          ]}
        />
        <View style={[styles.block, { left: 24, top: 158, width: 76, height: 48, backgroundColor: block }]} />
        <View style={[styles.block, { left: 168, top: 282, width: 120, height: 48, backgroundColor: block }]} />
        <View style={styles.meHalo}>
          <View style={styles.me} />
        </View>
        <Svg width={64} height={76} viewBox="0 0 24 28" style={styles.pin}>
          <Path d="M12 27s9-8 9-15a9 9 0 1 0-18 0c0 7 9 15 9 15z" fill="#1B64DA" />
          <Path d="M12 8v8M8 12h8" stroke="#FFFFFF" strokeWidth={2.4} strokeLinecap="round" />
        </Svg>
        <View style={[styles.place, { backgroundColor: theme.backgroundElement, shadowColor: '#191F28' }]}>
          <Text style={[styles.placeText, { color: theme.text }]}>350m · 22시까지</Text>
        </View>
      </View>
    </Scene>
  );
}

const styles = StyleSheet.create({
  sceneBox: {
    flex: 1,
    alignItems: 'center',
  },
  card: {
    width: W,
    borderRadius: 32,
    overflow: 'hidden',
  },
  abs: {
    position: 'absolute',
  },
  corner: {
    position: 'absolute',
    width: 34,
    height: 34,
    borderColor: '#FFFFFF',
  },
  capsule: {
    position: 'absolute',
    left: 88,
    top: 92,
    width: 166,
    height: 68,
    transform: [{ rotate: '-18deg' }],
  },
  result: {
    position: 'absolute',
    left: 24,
    right: 24,
    bottom: 24,
    height: 76,
    paddingHorizontal: 16,
    borderRadius: 22,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
  },
  resultIcon: {
    width: 48,
    height: 48,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  miniCapsule: {
    width: 30,
    height: 13,
    borderRadius: 7,
    borderWidth: 1.5,
    backgroundColor: '#FFFFFF',
  },
  resultText: {
    flex: 1,
    gap: 8,
  },
  line: {
    height: 7,
    borderRadius: 4,
  },
  meter: {
    height: 8,
    borderRadius: 4,
    overflow: 'hidden',
  },
  meterFill: {
    width: '82%',
    height: '100%',
    borderRadius: 4,
  },
  receipt: {
    position: 'absolute',
    left: 30,
    top: 44,
    width: 150,
    height: 210,
    paddingVertical: 16,
    paddingHorizontal: 14,
    borderRadius: 14,
    gap: 10,
    transform: [{ rotate: '-7deg' }],
    shadowColor: '#1B64DA',
    shadowOpacity: 0.16,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 10 },
  },
  receiptHead: {
    height: 22,
    borderRadius: 7,
  },
  rule: {
    height: 1,
  },
  rows: {
    position: 'absolute',
    right: 22,
    top: 96,
    width: 156,
    gap: 10,
  },
  row: {
    height: 52,
    paddingHorizontal: 12,
    borderRadius: 16,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  rowPill: {
    width: 26,
    height: 11,
    borderRadius: 6,
    borderWidth: 1.5,
  },
  rowDot: {
    width: 18,
    height: 18,
    marginHorizontal: 4,
    borderRadius: 9,
    backgroundColor: '#FFD84D',
  },
  rowLine: {
    flex: 1,
    height: 8,
  },
  chipWrap: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 24,
    alignItems: 'center',
  },
  chip: {
    height: 40,
    paddingHorizontal: 16,
    borderRadius: 20,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  chipText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: 700,
  },
  block: {
    position: 'absolute',
    borderRadius: 12,
  },
  meHalo: {
    position: 'absolute',
    left: 52,
    top: 244,
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: 'rgba(27, 100, 218, 0.18)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  me: {
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 4,
    borderColor: '#FFFFFF',
    backgroundColor: '#1B64DA',
  },
  pin: {
    position: 'absolute',
    left: 176,
    top: 112,
  },
  place: {
    position: 'absolute',
    left: 150,
    top: 200,
    height: 40,
    paddingHorizontal: 14,
    borderRadius: 14,
    justifyContent: 'center',
    shadowOpacity: 0.12,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 6 },
  },
  placeText: {
    fontSize: 14,
    fontWeight: 700,
  },
});
