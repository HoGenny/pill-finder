import { router, useFocusEffect } from 'expo-router';
import { useCallback, type ReactNode } from 'react';
import { Pressable, StyleSheet, useWindowDimensions, View, type StyleProp, type ViewStyle } from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';

import { Icon, type IconName } from '@/components/icon';
import { Notice } from '@/components/notice';
import { AlrokLogo } from '@/components/alrok-logo';
import { TabScreen } from '@/components/tab-screen';
import { TodayCard } from '@/components/today-card';
import { ThemedText } from '@/components/themed-text';
import { usingSampleData } from '@/data/pills';
import { useTheme } from '@/hooks/use-theme';
import { refreshLocation, useLocation } from '@/lib/location';
import { closest, describe, hasPharmacyData, isCovered, nearby } from '@/lib/pharmacies';
import { useNow } from '@/lib/pharmacy-distance';
import { findByPhoto, openResult } from '@/lib/photo';

/** 홈 약국 카드 문구: 위치가 있으면 지금 문 연 가장 가까운 약국 (5km 안에 없으면 더 먼 곳까지) */
function nearestPharmacyText(location: ReturnType<typeof useLocation>, now: Date): string {
  if (!hasPharmacyData) return '곧 찾아 드릴게요';
  if (location.status === 'servicesOff') return '위치 서비스를 켜면 찾아 드려요';
  if (location.status === 'checking') return '내 위치를 찾고 있어요';
  if (location.status === 'unavailable') return '위치를 찾지 못했어요';
  if (location.status !== 'granted') return '위치를 허용하면 찾아 드려요';
  if (!location.coords) return '내 위치를 찾고 있어요';
  const { lat, lon } = location.coords;
  const [near] = nearby(lat, lon, now, { filters: ['open'], limit: 1 });
  // 한국 밖이면 약국 정보가 없다.
  if (!near && !isCovered(lat, lon)) return '대한민국 약국만 찾을 수 있어요';
  // 5km 안에 없으면 약국 탭처럼 더 먼 곳까지 찾는다.
  const first = near ?? closest(lat, lon, now, { filters: ['open'], limit: 1 })[0];
  // '정확한 위치'가 꺼져 있으면 위치가 몇 km까지 어긋나므로 가장 가까운 약국과 거리를 짚지 않는다.
  if (location.approximate) {
    if (near) return '근처에 문 연 약국이 있어요';
    return first ? '조금 먼 곳에 문 연 약국이 있어요' : '근처에서 문 연 약국을 못 찾았어요';
  }
  if (first) return `${first.pharmacy.name} · ${describe(first)}`;
  return '가까운 곳에 지금 문 연 약국이 없어요';
}

/** 홈 약국 카드 위 작은 글씨. 대략적인 위치면 '가장 가까운'이라 하지 않는다. */
function nearestPharmacyCaption(location: ReturnType<typeof useLocation>): string {
  if (location.status === 'granted' && location.approximate && location.coords)
    return '지금 문 연 약국 · 대략적인 위치';
  return '지금 문 연 가장 가까운 약국';
}

function Card({
  onPress,
  label,
  style,
  children,
}: {
  onPress: () => void;
  label: string;
  style?: StyleProp<ViewStyle>;
  children: ReactNode;
}) {
  const theme = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed }) => [
        styles.card,
        { backgroundColor: pressed ? theme.backgroundSelected : theme.backgroundElement },
        style,
      ]}>
      {children}
    </Pressable>
  );
}

function Tile({
  icon,
  title,
  caption,
  onPress,
}: {
  icon: IconName;
  title: string;
  caption: string;
  onPress: () => void;
}) {
  const theme = useTheme();
  return (
    <Card label={title} onPress={onPress} style={styles.tile}>
      <Icon name={icon} size={26} color={theme.accent} />
      <View style={styles.tileText}>
        <ThemedText style={styles.cardTitle}>{title}</ThemedText>
        <ThemedText themeColor="textSecondary" style={styles.caption}>
          {caption}
        </ThemedText>
      </View>
    </Card>
  );
}

/** 상황별 약 안내 카드의 안내(i) 아이콘. Icon과 같은 24×24 선 아이콘이다. */
function GuideIcon({ color }: { color: string }) {
  return (
    <Svg width={22} height={22} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={1.8} strokeLinecap="round">
      <Circle cx={12} cy={12} r={9} />
      <Path d="M12 11v5.5M12 7.5v.01" strokeWidth={2.2} />
    </Svg>
  );
}

/** 시안 속 파란 카드 오른쪽의 알약 두 개. 장식이라 읽지 않게 한다. 글자를 키우면 글자와 겹치므로 그리지 않는다. */
function HeroPills() {
  const { fontScale } = useWindowDimensions();
  if (fontScale > 1.1) return null;
  return (
    <View
      pointerEvents="none"
      style={StyleSheet.absoluteFill}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants">
      <View style={styles.capsule}>
        <View style={styles.scoreLine} />
      </View>
      <View style={styles.tablet} />
    </View>
  );
}

export default function HomeScreen() {
  const theme = useTheme();
  const location = useLocation();
  // 카드를 띄워 둔 동안에도 1분마다 영업 여부를 다시 본다.
  const now = useNow();
  useFocusEffect(
    useCallback(() => {
      refreshLocation(60_000);
    }, []),
  );
  const nearestText = nearestPharmacyText(location, now);
  const nearestCaption = nearestPharmacyCaption(location);

  return (
    <TabScreen
      logo={<AlrokLogo />}
      action={
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="설정"
          onPress={() => router.push('/settings')}
          style={({ pressed }) => [
            styles.roundButton,
            { backgroundColor: theme.backgroundElement, opacity: pressed ? 0.7 : 1 },
          ]}>
          <Icon name="person" color={theme.text} />
        </Pressable>
      }>
      <View style={[styles.hero, { backgroundColor: theme.accentFill }]}>
        <HeroPills />
        <View style={styles.heroText}>
          <ThemedText style={styles.heroTitle}>사진으로 찾기</ThemedText>
          <ThemedText style={styles.heroCaption}>알약 한 알을 찍어 찾아요</ThemedText>
        </View>
        <View style={styles.heroButtons}>
          <Pressable
            accessibilityRole="button"
            onPress={findByPhoto}
            style={({ pressed }) => [styles.heroButton, styles.heroPrimary, { opacity: pressed ? 0.85 : 1 }]}>
            <Icon name="camera" size={20} color="#191F28" strokeWidth={2} />
            <ThemedText style={[styles.heroButtonLabel, { color: '#191F28' }]}>촬영하기</ThemedText>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            onPress={() => openResult()}
            style={({ pressed }) => [styles.heroButton, styles.heroSecondary, { opacity: pressed ? 0.7 : 1 }]}>
            <ThemedText style={[styles.heroButtonLabel, { color: '#FFFFFF' }]}>모양·색·각인</ThemedText>
          </Pressable>
        </View>
      </View>

      <View style={styles.grid}>
        <Tile
          icon="receipt"
          title="약봉투 찍어 등록"
          caption="내 약통에 자동 정리"
          onPress={() => router.push('/bag')}
        />
        <Tile
          icon="shield"
          title="같이 먹어도 될까?"
          caption="병용금기·중복 성분"
          onPress={() => router.push('/interaction')}
        />
      </View>

      <Card
        label="상황별 약 안내. 술 마셨을 때, 두통·생리통"
        onPress={() => router.push('/guide')}
        style={styles.rowCard}>
        <View style={[styles.rowIcon, { backgroundColor: theme.accentSoft }]}>
          <GuideIcon color={theme.accent} />
        </View>
        <View style={styles.rowText}>
          <ThemedText style={styles.cardTitle}>상황별 약 안내</ThemedText>
          <ThemedText themeColor="textSecondary" style={styles.caption}>
            술 마셨을 때 · 두통·생리통
          </ThemedText>
        </View>
        <Icon name="chevron" size={18} color={theme.textSecondary} strokeWidth={2} />
      </Card>

      <TodayCard />

      <Card
        label={`${nearestCaption}. ${nearestText}`}
        onPress={() => router.navigate({ pathname: '/pharmacy', params: { open: String(Date.now()) } })}
        style={styles.rowCard}>
        <View style={[styles.rowIcon, { backgroundColor: theme.accentSoft }]}>
          <Icon name="pin" color={theme.accent} />
        </View>
        <View style={styles.rowText}>
          <ThemedText themeColor="textSecondary" style={styles.caption}>
            {nearestCaption}
          </ThemedText>
          {/* 큰 글씨에서 영업 끝나는 시각이 잘리지 않게 두 줄까지 */}
          <ThemedText numberOfLines={2} style={styles.cardTitle}>
            {nearestText}
          </ThemedText>
        </View>
        <Icon name="chevron" size={18} color={theme.textSecondary} strokeWidth={2} />
      </Card>

      {usingSampleData && <Notice>개발 중인 앱이에요. 지금은 실제 약이 아닌 예시 데이터로만 동작해요.</Notice>}
      <ThemedText themeColor="textSecondary" style={styles.disclaimer}>
        결과는 참고용이에요. 복용 전에는 약사·의사에게 확인하세요.
      </ThemedText>
    </TabScreen>
  );
}

const styles = StyleSheet.create({
  roundButton: {
    width: 44,
    height: 44,
    marginRight: -4,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
  // 높이 대신 최소 높이: 기본 글자 크기에서는 164 그대로, 글자를 키우면 카드가 늘고 버튼이 다음 줄로 내려간다.
  hero: {
    minHeight: 164,
    padding: 20,
    borderRadius: 28,
    overflow: 'hidden',
    justifyContent: 'space-between',
    // 기본 크기에서는 글과 버튼 사이가 이보다 넓어 그대로다.
    gap: 12,
  },
  capsule: {
    position: 'absolute',
    right: -30,
    top: 20,
    width: 150,
    height: 62,
    borderRadius: 31,
    backgroundColor: '#FFFFFF',
    boxShadow: 'inset -9px -10px 16px #D5DBE6',
    transform: [{ rotate: '-24deg' }],
  },
  scoreLine: {
    position: 'absolute',
    left: 74,
    top: 9,
    bottom: 9,
    width: 2,
    backgroundColor: '#C4CBD8',
  },
  tablet: {
    position: 'absolute',
    right: 22,
    top: 96,
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: '#FFD84D',
    boxShadow: 'inset -5px -6px 10px #E8B92B',
  },
  heroText: {
    gap: 3,
  },
  heroTitle: {
    color: '#FFFFFF',
    fontSize: 22,
    lineHeight: 29,
    fontWeight: 800,
    letterSpacing: -0.5,
  },
  heroCaption: {
    color: '#FFFFFF',
    fontSize: 13.5,
    lineHeight: 20,
  },
  heroButtons: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  heroButton: {
    minHeight: 46,
    maxWidth: '100%',
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 16,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  heroPrimary: {
    backgroundColor: '#FFFFFF',
  },
  heroSecondary: {
    borderWidth: 1.5,
    borderColor: '#FFFFFF',
  },
  heroButtonLabel: {
    flexShrink: 1,
    fontSize: 15,
    lineHeight: 20,
    fontWeight: 700,
  },
  grid: {
    flexDirection: 'row',
    gap: 12,
  },
  card: {
    borderRadius: 24,
  },
  tile: {
    flex: 1,
    minHeight: 108,
    padding: 16,
    justifyContent: 'space-between',
    gap: 12,
  },
  tileText: {
    gap: 2,
  },
  cardTitle: {
    fontSize: 15,
    lineHeight: 21,
    fontWeight: 700,
  },
  caption: {
    fontSize: 12.5,
    lineHeight: 18,
    fontWeight: 500,
  },
  rowCard: {
    minHeight: 72,
    paddingHorizontal: 14,
    paddingVertical: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  rowIcon: {
    width: 44,
    height: 44,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rowText: {
    flex: 1,
    gap: 1,
  },
  disclaimer: {
    fontSize: 11.5,
    lineHeight: 17,
    fontWeight: 400,
    textAlign: 'center',
  },
});
