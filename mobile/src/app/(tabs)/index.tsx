import { router } from 'expo-router';
import type { ReactNode } from 'react';
import { Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { Icon, type IconName } from '@/components/icon';
import { Notice } from '@/components/notice';
import { TabScreen } from '@/components/tab-screen';
import { ThemedText } from '@/components/themed-text';
import { usingSampleData } from '@/data/pills';
import { useTheme } from '@/hooks/use-theme';
import { findByPhoto, openResult, showMessage } from '@/lib/photo';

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

function comingSoon(feature: string) {
  showMessage('준비 중이에요', `${feature} 기능은 곧 추가할 예정이에요.`);
}

/** 시안 속 파란 카드 오른쪽의 알약 두 개. 장식이라 읽지 않게 한다. */
function HeroPills() {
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

  return (
    <TabScreen
      eyebrow="알약 찾기"
      title="이 약, 뭐지?"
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
      <View style={[styles.hero, { backgroundColor: theme.accent }]}>
        <HeroPills />
        <View style={styles.heroText}>
          <ThemedText style={styles.heroTitle}>사진으로 찾기</ThemedText>
          <ThemedText style={styles.heroCaption}>한 알도, 여러 알도 한 번에</ThemedText>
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
          onPress={() => comingSoon('약봉투 등록')}
        />
        <Tile
          icon="shield"
          title="같이 먹어도 될까?"
          caption="병용금기·중복 성분"
          onPress={() => comingSoon('병용금기 확인')}
        />
      </View>

      <View style={[styles.card, styles.today, { backgroundColor: theme.backgroundElement }]}>
        <View style={styles.todayHeader}>
          <ThemedText style={styles.cardTitle}>오늘 복약</ThemedText>
          <ThemedText themeColor="textSecondary" style={styles.todayMeta}>
            등록된 약 없음
          </ThemedText>
        </View>
        <View style={[styles.todayEmpty, { backgroundColor: theme.background }]}>
          <ThemedText themeColor="textSecondary" style={styles.caption}>
            약봉투를 등록하면 아침·점심·저녁 복용 시간을 여기서 챙겨 드려요.
          </ThemedText>
        </View>
      </View>

      <Card label="지금 문 연 가장 가까운 약국" onPress={() => router.navigate('/pharmacy')} style={styles.pharmacy}>
        <View style={[styles.pharmacyIcon, { backgroundColor: theme.accentSoft }]}>
          <Icon name="pin" color={theme.accent} />
        </View>
        <View style={styles.pharmacyText}>
          <ThemedText themeColor="textSecondary" style={styles.caption}>
            지금 문 연 가장 가까운 약국
          </ThemedText>
          <ThemedText style={styles.cardTitle}>위치를 허용하면 찾아 드려요</ThemedText>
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
  hero: {
    height: 164,
    padding: 20,
    borderRadius: 28,
    overflow: 'hidden',
    justifyContent: 'space-between',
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
    gap: 8,
  },
  heroButton: {
    height: 46,
    paddingHorizontal: 16,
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
  today: {
    padding: 16,
    gap: 12,
  },
  todayHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  todayMeta: {
    fontSize: 13,
    lineHeight: 18,
    fontWeight: 500,
  },
  todayEmpty: {
    minHeight: 56,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 16,
    justifyContent: 'center',
  },
  pharmacy: {
    minHeight: 72,
    paddingHorizontal: 14,
    paddingVertical: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  pharmacyIcon: {
    width: 44,
    height: 44,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pharmacyText: {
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
