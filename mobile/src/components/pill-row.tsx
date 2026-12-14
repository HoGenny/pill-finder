import { router } from 'expo-router';
import { Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';

import { PillImage } from '@/components/pill-image';
import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { shortName } from '@/lib/cabinet';
import type { Candidate } from '@/lib/types';

type Props = {
  candidate: Candidate;
  rank?: number;
  /** 모델 점수를 보여 줄지. 모델이 없거나 조건 검색 결과면 끈다. */
  showScore: boolean;
};

export function PillRow({ candidate, rank, showScore }: Props) {
  const theme = useTheme();
  // 글자를 크게 키우면 이름(함량)과 각인이 잘리지 않게 줄을 늘린다. 기본 크기에서는 한 줄이다.
  const { fontScale } = useWindowDimensions();
  const nameLines = fontScale > 1.3 ? 3 : fontScale > 1 ? 2 : 1;
  const detailLines = fontScale > 1 ? 2 : 1;
  const { pill, score } = candidate;
  const imprint = [pill.imprintFront, pill.imprintBack].filter(Boolean).join(' / ');
  const color = [pill.colorFront, pill.colorBack].filter(Boolean).join('·');
  const percent = showScore && score >= 0.01 ? Math.round(score * 100) : undefined;
  const imprintMatch = showScore && !!candidate.imprint;

  // VoiceOver는 줄을 한 번에 읽는다: "1위, 타이레놀정500밀리그람, 각인 앞 TYLENOL, 뒤 500, 장방형, 하양, 가능성 87%, 각인 일치"
  const imprintLabel = pill.imprintBack
    ? `각인 앞 ${pill.imprintFront || '없음'}, 뒤 ${pill.imprintBack}`
    : pill.imprintFront && `각인 ${pill.imprintFront}`;
  const label = [
    rank !== undefined && `${rank}위`,
    shortName(pill.name),
    imprintLabel,
    pill.shape,
    color,
    percent !== undefined && `가능성 ${percent}%`,
    imprintMatch && '각인 일치',
  ]
    .filter(Boolean)
    .join(', ');

  return (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={label}
      onPress={() => router.push({ pathname: '/pill/[id]', params: { id: pill.id } })}
      style={({ pressed }) => [
        styles.row,
        {
          backgroundColor: pressed ? theme.backgroundSelected : theme.backgroundElement,
        },
      ]}>
      {rank !== undefined && (
        <ThemedText type="smallBold" themeColor="textSecondary" style={styles.rank}>
          {rank}
        </ThemedText>
      )}
      <PillImage
        uri={pill.imageUrl}
        fit="cover"
        placeholderSize={20}
        style={[styles.thumb, { backgroundColor: theme.background }]}
      />
      <View style={styles.body}>
        <ThemedText type="smallBold" numberOfLines={nameLines}>
          {pill.name}
        </ThemedText>
        <ThemedText type="small" themeColor="textSecondary" numberOfLines={detailLines}>
          {[imprint && `각인 ${imprint}`, pill.shape, color].filter(Boolean).join(' · ')}
        </ThemedText>
      </View>
      <View style={styles.side}>
        {percent !== undefined && (
          <ThemedText type="smallBold" style={{ color: theme.accent }}>
            {percent}%
          </ThemedText>
        )}
        {imprintMatch && (
          <View style={[styles.badge, { backgroundColor: theme.accentSoft }]}>
            <ThemedText style={[styles.badgeText, { color: theme.accent }]}>각인 일치</ThemedText>
          </View>
        )}
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three - 4,
    padding: Spacing.three - 4,
    borderRadius: 14,
  },
  rank: {
    width: 16,
    textAlign: 'center',
  },
  thumb: {
    width: 48,
    height: 48,
    borderRadius: 10,
  },
  body: {
    flex: 1,
    gap: 2,
  },
  side: {
    alignItems: 'flex-end',
    gap: 4,
  },
  badge: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
  },
  badgeText: {
    fontSize: 11,
    lineHeight: 15,
    fontWeight: 700,
  },
});
