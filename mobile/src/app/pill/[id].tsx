import { router, Stack, useLocalSearchParams } from 'expo-router';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { Icon } from '@/components/icon';
import { Notice } from '@/components/notice';
import { PillImage } from '@/components/pill-image';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { MaxContentWidth, Spacing } from '@/constants/theme';
import { findPill } from '@/data/pills';
import { useTheme } from '@/hooks/use-theme';
import { alcoholNotes, EASY_SOURCE, EASY_UPDATED } from '@/lib/easy';
import { hasIngredientInfo, ingredientsOf } from '@/lib/interactions';
import { isRecentRecall, lotsText, RECALL_SOURCE, recallsFor, useRecalls, wholeRecall } from '@/lib/recalls';

export default function PillDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const theme = useTheme();
  const pill = findPill(id);
  const { recalls } = useRecalls();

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
  // 설명서에 술 관련 문장이 있을 때만 보여 준다. 문장이 없다고 괜찮다는 뜻은 아니라서 그때는 아무것도 안 보인다.
  const alcohol = alcoholNotes(pill.id);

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

        {pill &&
          recallsFor(pill.id, pill.name, recalls).map((recall) => {
            // 알림 탭과 같은 말: 특정 제조번호만 회수면 확인을 부탁하고, 2년 지난 회수는 흐리게 '지난 회수'로.
            const whole = wholeRecall(recall);
            const recent = isRecentRecall(recall);
            const color = whole && recent ? theme.danger : theme.caution;
            return (
              <View
                key={recall.id}
                style={[
                  styles.recall,
                  {
                    backgroundColor: recent ? (whole ? theme.dangerSoft : theme.cautionSoft) : theme.backgroundElement,
                  },
                ]}>
                <ThemedText style={[styles.recallTitle, { color: recent ? color : theme.textSecondary }]}>
                  {recent ? '' : '지난 회수 · '}
                  {whole ? '모든 제조번호가 회수 대상이에요' : '회수 공지가 있어요 · 제조번호를 확인하세요'}
                </ThemedText>
                {recall.orderedAt ? (
                  <ThemedText themeColor="textSecondary" style={styles.recallText}>
                    {recall.orderedAt} 회수 공표
                  </ThemedText>
                ) : null}
                {recall.reason ? <ThemedText style={styles.recallText}>사유: {recall.reason}</ThemedText> : null}
                <ThemedText style={[styles.recallText, { fontWeight: 700 }]}>{lotsText(recall)}</ThemedText>
                <ThemedText themeColor="textSecondary" style={styles.recallText}>
                  가진 약의 제조번호가 대상이면 먹지 말고 약국에 문의하세요. {RECALL_SOURCE}
                </ThemedText>
              </View>
            );
          })}

        {alcohol.length > 0 && (
          <View style={[styles.recall, { backgroundColor: theme.cautionSoft }]}>
            <ThemedText style={[styles.recallTitle, { color: theme.caution }]}>술과 함께</ThemedText>
            <ThemedText themeColor="textSecondary" style={styles.recallText}>
              설명서에 이렇게 적혀 있어요.
            </ThemedText>
            {alcohol.map((note) => (
              <View key={note} style={styles.bullet}>
                <ThemedText style={[styles.recallText, { color: theme.caution }]}>•</ThemedText>
                <ThemedText style={[styles.recallText, styles.bulletText]}>{note}</ThemedText>
              </View>
            ))}
            <ThemedText themeColor="textSecondary" style={styles.recallText}>
              {EASY_SOURCE} · {EASY_UPDATED}
            </ThemedText>
            <Pressable
              accessibilityRole="link"
              accessibilityLabel="상황별 약 안내 보기"
              onPress={() => router.push({ pathname: '/guide', params: { tab: 'alcohol' } })}
              hitSlop={8}
              style={({ pressed }) => [styles.guideLink, { opacity: pressed ? 0.6 : 1 }]}>
              <ThemedText style={[styles.guideLinkText, { color: theme.caution }]}>상황별 약 안내 보기</ThemedText>
              <Icon name="chevron" size={14} color={theme.caution} strokeWidth={2.2} />
            </Pressable>
          </View>
        )}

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

        {hasIngredientInfo(pill.id) && (
          <Pressable
            accessibilityRole="button"
            onPress={() => router.push({ pathname: '/interaction', params: { pillId: pill.id } })}
            style={({ pressed }) => [
              styles.checkButton,
              { backgroundColor: theme.accentSoft, opacity: pressed ? 0.7 : 1 },
            ]}>
            <Icon name="shield" color={theme.accent} />
            <ThemedText style={[styles.checkLabel, { color: theme.accent }]}>내 약통 약과 같이 먹어도 될까?</ThemedText>
            <Icon name="chevron" size={18} color={theme.accent} strokeWidth={2} />
          </Pressable>
        )}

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
  recall: {
    borderRadius: 20,
    padding: 16,
    gap: 4,
  },
  recallTitle: {
    fontSize: 15,
    fontWeight: 700,
  },
  recallText: {
    fontSize: 13,
    lineHeight: 19,
  },
  bullet: {
    flexDirection: 'row',
    gap: 6,
  },
  bulletText: {
    flex: 1,
  },
  guideLink: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 2,
    marginTop: 4,
  },
  guideLinkText: {
    fontSize: 13,
    lineHeight: 19,
    fontWeight: 700,
  },
  checkButton: {
    minHeight: 56,
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderRadius: 20,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  checkLabel: {
    flex: 1,
    fontSize: 15,
    fontWeight: 700,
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
