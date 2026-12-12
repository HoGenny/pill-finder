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
      {showScore && score > 0 && (
        <ThemedText type="smallBold" style={{ color: theme.accent }}>
          {Math.round(score * 100)}%
        </ThemedText>
      )}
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
});
