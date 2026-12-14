import { useMemo, useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, TextInput, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { pills } from '@/data/pills';
import { useTheme } from '@/hooks/use-theme';
import { nameKey } from '@/lib/bag-parser';
import { shortName } from '@/lib/cabinet';
import type { Pill } from '@/lib/types';

const MAX_RESULTS = 30;

// 약 이름 비교용 글자. 글자 입력마다 2만 5천 종의 이름을 다시 다듬지 않게 처음 검색할 때 한 번만 만든다.
let nameKeys: string[] | null = null;

function nameKeysOf(): string[] {
  nameKeys ??= pills.map((pill) => nameKey(pill.name));
  return nameKeys;
}

type Props = {
  placeholder: string;
  onPick: (pill: Pill) => void;
  autoFocus?: boolean;
  /** 검색어가 없을 때 결과 자리에 보여 줄 내용 */
  empty?: ReactNode;
};

/** 약 이름 검색창과 결과 목록. 고르면 검색어를 비운다. */
export function PillSearch({ placeholder, onPick, autoFocus, empty }: Props) {
  const theme = useTheme();
  const [query, setQuery] = useState('');

  const results = useMemo(() => {
    const key = nameKey(query);
    if (key.length < 2) return [];
    const keys = nameKeysOf();
    const found: Pill[] = [];
    for (let i = 0; i < pills.length; i++) {
      if (keys[i].includes(key)) found.push(pills[i]);
      if (found.length >= MAX_RESULTS) break;
    }
    return found;
  }, [query]);

  return (
    <View style={styles.wrap}>
      <TextInput
        value={query}
        onChangeText={setQuery}
        placeholder={placeholder}
        placeholderTextColor={theme.textSecondary}
        autoCorrect={false}
        autoFocus={autoFocus}
        style={[styles.input, { color: theme.text, backgroundColor: theme.background, borderColor: theme.border }]}
      />
      {results.map((pill) => (
        <Pressable
          key={pill.id}
          accessibilityRole="button"
          onPress={() => {
            onPick(pill);
            setQuery('');
          }}
          style={({ pressed }) => [styles.result, { borderColor: theme.border, opacity: pressed ? 0.6 : 1 }]}>
          <ThemedText style={styles.resultName}>{shortName(pill.name)}</ThemedText>
          <ThemedText themeColor="textSecondary" style={styles.resultCompany}>
            {pill.company}
          </ThemedText>
        </Pressable>
      ))}
      {query.trim().length < 2 && empty}
      {query.trim().length >= 2 && results.length === 0 && (
        <ThemedText themeColor="textSecondary" style={styles.hint}>
          찾는 약이 없어요. 낱알 정보가 있는 알약·캡슐만 검색할 수 있어요.
        </ThemedText>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    gap: 8,
  },
  input: {
    minHeight: 48,
    paddingHorizontal: 14,
    borderRadius: 14,
    borderWidth: 1,
    fontSize: 16,
  },
  result: {
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  resultName: {
    fontSize: 15,
    lineHeight: 21,
    fontWeight: 600,
  },
  resultCompany: {
    fontSize: 12.5,
    lineHeight: 18,
  },
  hint: {
    fontSize: 13,
    lineHeight: 19,
  },
});
