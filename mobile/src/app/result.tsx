import { Image } from 'expo-image';
import { Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, TextInput, View } from 'react-native';

import { Button } from '@/components/button';
import { Chip } from '@/components/chip';
import { Notice } from '@/components/notice';
import { PillRow } from '@/components/pill-row';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { MaxContentWidth, Spacing } from '@/constants/theme';
import { COLORS, pills, SHAPES } from '@/data/pills';
import { useTheme } from '@/hooks/use-theme';
import { emptyFilters, hasFilters, narrow, type Filters } from '@/lib/narrow';
import { recognizableCount, recognize } from '@/lib/recognizer';
import type { Candidate } from '@/lib/types';

const TOP_K = 5;
// 모델의 가장 높은 확률이 이보다 낮으면 "확신이 낮다"고 알린다.
const CONFIDENT = 0.5;

export default function ResultScreen() {
  const { uri } = useLocalSearchParams<{ uri?: string }>();
  const theme = useTheme();
  // 어느 사진의 결과인지 함께 저장해서, 사진이 바뀌면 이전 결과 대신 로딩을 보여 준다.
  const [result, setResult] = useState<{
    uri: string;
    candidates: Candidate[];
    imprint: string | null;
    mismatch: boolean;
  } | null>(null);
  const [filters, setFilters] = useState<Filters>(emptyFilters);

  useEffect(() => {
    if (!uri) return;
    let cancelled = false;
    recognize(uri, TOP_K)
      .catch(() => ({ candidates: [], imprint: null, mismatch: false }))
      .then((found) => {
        if (!cancelled) setResult({ uri, ...found });
      });
    return () => {
      cancelled = true;
    };
  }, [uri]);

  const loading = Boolean(uri) && result?.uri !== uri;
  const candidates = useMemo(() => (uri && result?.uri === uri ? result.candidates : []), [uri, result]);
  const readImprint = uri && result?.uri === uri ? result.imprint : null;
  const mismatch = Boolean(uri && result?.uri === uri && result.mismatch);

  const filtering = hasFilters(filters);
  const { items: shown, total } = useMemo(
    () => (filtering ? narrow(candidates, pills, filters) : { items: candidates, total: candidates.length }),
    [filtering, candidates, filters],
  );

  const toggle = (key: 'shape' | 'color', value: string) =>
    setFilters((f) => ({ ...f, [key]: f[key] === value ? undefined : value }));

  // 사진 결과는 다 받은 뒤에, 후보가 있을 때만 개수를 보여 준다. 조건 결과는 인식 중에도 보여 준다.
  const listTitle = filtering
    ? total > shown.length
      ? `조건에 맞는 약 ${total.toLocaleString()}개 중 ${shown.length}개 (조건을 더 넣어 좁혀 보세요)`
      : `조건에 맞는 약 ${total}개`
    : !uri
      ? '모양·색·각인을 골라 찾아보세요'
      : loading || shown.length === 0
        ? null
        : `가능성 높은 후보 ${shown.length}개`;

  // 모델이 가장 높게 본 확률이 낮으면 알린다. 1순위는 각인이 맞아 올라온 약일 수 있어서 후보 전체에서 본다.
  // 모델은 확신했어도 모델 1순위와 각인이 맞은 약이 다르면 (모델이 모르는 약일 수 있다) 둘을 비교하라고 알린다.
  const topScore = Math.max(0, ...candidates.map((c) => c.score));
  const lowConfidence =
    candidates.length === 0
      ? ''
      : mismatch
        ? '사진과 각인이 가리키는 약이 달라요. 각인이 맞는 약을 먼저 보여 줘요. '
        : topScore >= CONFIDENT
          ? ''
          : candidates[0].imprint
            ? '모양만으로는 확신이 낮아 각인이 맞는 약을 먼저 보여 줘요. '
            : '이 사진은 확신이 낮아요. ';

  return (
    <ThemedView style={styles.screen}>
      <Stack.Screen options={{ title: uri ? '인식 결과' : '조건으로 찾기' }} />
      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled">
        {uri && (
          <View style={styles.photoRow}>
            <Image source={{ uri }} style={styles.photo} contentFit="cover" />
            <View style={styles.photoText}>
              <ThemedText type="smallBold">찍은 사진</ThemedText>
              <ThemedText type="small" themeColor="textSecondary">
                후보에 원하는 약이 없으면 아래에서 모양·색·각인으로 좁혀 보세요.
              </ThemedText>
            </View>
          </View>
        )}

        {uri && !loading && (
          <Notice>
            {`${lowConfidence}사진 모양으로는 ${recognizableCount}종을 알아보고, 각인 글자가 읽히면 ${pills.length.toLocaleString()}종 전체에서 찾아요. 비슷한 약이 있을 수 있으니 각인과 모양을 꼭 함께 확인하세요.`}
          </Notice>
        )}

        {readImprint && !filtering && (
          <View style={[styles.imprintRow, { backgroundColor: theme.backgroundElement }]}>
            <View style={styles.photoText}>
              <ThemedText type="small" themeColor="textSecondary">
                사진에서 읽은 각인
              </ThemedText>
              <ThemedText type="smallBold">{readImprint}</ThemedText>
            </View>
            <Button
              label="이 각인으로 더 찾기"
              variant="secondary"
              onPress={() => setFilters({ ...emptyFilters, imprint: readImprint })}
              style={[styles.imprintButton, { backgroundColor: theme.accentSoft }]}
            />
          </View>
        )}

        <View style={styles.section}>
          {listTitle && <ThemedText type="smallBold">{listTitle}</ThemedText>}
          {loading && !filtering ? (
            <View style={styles.loading}>
              <ActivityIndicator color={theme.accent} />
              <ThemedText type="small" themeColor="textSecondary">
                알약을 살펴보는 중…
              </ThemedText>
            </View>
          ) : shown.length > 0 ? (
            <View style={styles.list}>
              {shown.map((c, i) => (
                <PillRow key={c.pill.id} candidate={c} rank={filtering ? undefined : i + 1} showScore={!filtering} />
              ))}
            </View>
          ) : (
            (filtering || uri) && (
              <ThemedText type="small" themeColor="textSecondary">
                {filtering
                  ? '조건에 맞는 약이 없어요. 조건을 하나씩 풀어 보세요.'
                  : '사진을 알아보지 못했어요. 아래에서 모양·색·각인으로 찾아 주세요.'}
              </ThemedText>
            )
          )}
        </View>

        <ThemedView type="backgroundElement" style={styles.filters}>
          <ThemedText type="smallBold">각인 (알약에 새겨진 글자)</ThemedText>
          <TextInput
            value={filters.imprint}
            onChangeText={(imprint) => setFilters((f) => ({ ...f, imprint }))}
            placeholder="예: AB 10"
            placeholderTextColor={theme.textSecondary}
            autoCapitalize="characters"
            autoCorrect={false}
            style={[styles.input, { color: theme.text, backgroundColor: theme.background, borderColor: theme.border }]}
          />

          <ThemedText type="smallBold">모양</ThemedText>
          <View style={styles.chips}>
            {SHAPES.map((shape) => (
              <Chip
                key={shape}
                label={shape}
                selected={filters.shape === shape}
                onPress={() => toggle('shape', shape)}
              />
            ))}
          </View>

          <ThemedText type="smallBold">색</ThemedText>
          <View style={styles.chips}>
            {COLORS.map(({ name, swatch }) => (
              <Chip
                key={name}
                label={name}
                swatch={swatch}
                selected={filters.color === name}
                onPress={() => toggle('color', name)}
              />
            ))}
          </View>

          {filtering && <Button label="조건 지우기" variant="plain" onPress={() => setFilters(emptyFilters)} />}
        </ThemedView>

        <Notice>결과는 참고용이에요. 복용하기 전에는 반드시 약사나 의사에게 확인하세요.</Notice>
      </ScrollView>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
  },
  content: {
    padding: Spacing.three,
    gap: Spacing.three,
    width: '100%',
    maxWidth: MaxContentWidth,
    alignSelf: 'center',
  },
  photoRow: {
    flexDirection: 'row',
    gap: Spacing.three - 4,
    alignItems: 'center',
  },
  photo: {
    width: 88,
    height: 88,
    borderRadius: 14,
  },
  photoText: {
    flex: 1,
    gap: Spacing.one,
  },
  section: {
    gap: Spacing.two,
  },
  imprintRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three - 4,
    padding: Spacing.three - 4,
    borderRadius: 16,
  },
  imprintButton: {
    minHeight: 40,
    paddingHorizontal: Spacing.three - 4,
  },
  loading: {
    flexDirection: 'row',
    gap: Spacing.two,
    alignItems: 'center',
    paddingVertical: Spacing.three,
  },
  list: {
    gap: Spacing.two,
  },
  filters: {
    padding: Spacing.three,
    borderRadius: 16,
    gap: Spacing.two + 2,
  },
  input: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 10,
    paddingHorizontal: Spacing.three - 4,
    paddingVertical: Spacing.two + 2,
    fontSize: 16,
  },
  chips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.two - 2,
  },
});
