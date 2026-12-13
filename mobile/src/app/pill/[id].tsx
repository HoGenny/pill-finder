import { Stack, useLocalSearchParams } from 'expo-router';
import { ScrollView, StyleSheet, View } from 'react-native';

import { Notice } from '@/components/notice';
import { PillImage } from '@/components/pill-image';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { MaxContentWidth, Spacing } from '@/constants/theme';
import { findPill } from '@/data/pills';
import { useTheme } from '@/hooks/use-theme';
import { ingredientsOf } from '@/lib/interactions';

export default function PillDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const theme = useTheme();
  const pill = findPill(id);

  if (!pill) {
    return (
      <ThemedView style={[styles.screen, styles.missing]}>
        <ThemedText themeColor="textSecondary">약 정보를 찾을 수 없어요.</ThemedText>
      </ThemedView>
    );
  }

  const rows: [string, string][] = [
    ['업체', pill.company],
    ['구분', pill.otc],
    ['분류', pill.className],
    ['주성분', ingredientsOf(pill.id).join(', ') || '정보 없음'],
    ['각인 (앞)', pill.imprintFront || '없음'],
    ['각인 (뒤)', pill.imprintBack || '없음'],
    ['모양', pill.shape],
    ['색', [pill.colorFront, pill.colorBack].filter(Boolean).join(' / ')],
    ['성상', pill.appearance],
  ];

  return (
    <ThemedView style={styles.screen}>
      <Stack.Screen options={{ title: pill.name }} />
      <ScrollView contentInsetAdjustmentBehavior="automatic" contentContainerStyle={styles.content}>
        <PillImage
          uri={pill.imageUrl}
          fit="contain"
          placeholderSize={72}
          style={[styles.imageBox, { backgroundColor: theme.backgroundElement }]}
        />

        <ThemedText type="subtitle">{pill.name}</ThemedText>

        {pill.sample && <Notice>실제 약이 아닌 예시 데이터예요.</Notice>}

        <ThemedView type="backgroundElement" style={styles.table}>
          {rows
            .filter(([, value]) => value)
            .map(([label, value]) => (
              <View key={label} style={[styles.row, { borderColor: theme.border }]}>
                <ThemedText type="small" themeColor="textSecondary" style={styles.label}>
                  {label}
                </ThemedText>
                <ThemedText type="small" style={styles.value}>
                  {value}
                </ThemedText>
              </View>
            ))}
        </ThemedView>

        <ThemedText type="small" themeColor="textSecondary">
          출처: 식품의약품안전처 의약품 낱알식별 정보 · 품목기준코드 {pill.id}
        </ThemedText>
        <Notice>이 정보는 참고용이에요. 복용하기 전에는 반드시 약사나 의사에게 확인하세요.</Notice>
      </ScrollView>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
  },
  missing: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  content: {
    padding: Spacing.three,
    gap: Spacing.three,
    width: '100%',
    maxWidth: MaxContentWidth,
    alignSelf: 'center',
  },
  imageBox: {
    height: 200,
    borderRadius: 16,
  },
  table: {
    borderRadius: 14,
    paddingHorizontal: Spacing.three,
  },
  row: {
    flexDirection: 'row',
    gap: Spacing.three,
    paddingVertical: Spacing.three - 4,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  label: {
    width: 72,
  },
  value: {
    flex: 1,
  },
});
