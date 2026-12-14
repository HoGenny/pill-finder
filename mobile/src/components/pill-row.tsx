import { router } from 'expo-router';
import { Pressable, StyleSheet, View } from 'react-native';

import { PillImage } from '@/components/pill-image';
import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import type { Candidate } from '@/lib/types';

type Props = {
  candidate: Candidate;
  rank?: number;
  /** 모델 점수를 보여 줄지. 모델이 없거나 조건 검색 결과면 끈다. */
  showScore: boolean;
};

export function PillRow({ candidate, rank, showScore }: Props) {
  const theme = useTheme();
  const { pill, score } = candidate;
  const imprint = [pill.imprintFront, pill.imprintBack].filter(Boolean).join(' / ');
  const color = [pill.colorFront, pill.colorBack].filter(Boolean).join('·');

  return (
    <Pressable
      accessibilityRole="link"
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
        <ThemedText type="smallBold" numberOfLines={1}>
          {pill.name}
        </ThemedText>
        <ThemedText type="small" themeColor="textSecondary" numberOfLines={1}>
          {[imprint && `각인 ${imprint}`, pill.shape, color].filter(Boolean).join(' · ')}
        </ThemedText>
      </View>
      <View style={styles.side}>
        {showScore && score >= 0.01 && (
          <ThemedText type="smallBold" style={{ color: theme.accent }}>
            {Math.round(score * 100)}%
          </ThemedText>
        )}
        {showScore && candidate.imprint && (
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
