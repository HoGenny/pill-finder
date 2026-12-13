import { useMemo, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';

import { Button } from '@/components/button';
import { Chip } from '@/components/chip';
import { ThemedText } from '@/components/themed-text';
import { pills } from '@/data/pills';
import { useTheme } from '@/hooks/use-theme';
import { nameKey } from '@/lib/bag-parser';
import { shortName, type Med } from '@/lib/cabinet';

const PER_DAY = [1, 2, 3, 4];
const TIMINGS = ['식전 30분', '식후 30분', '식후 즉시', '취침 전'];
const MAX_RESULTS = 30;

type Props = {
  /** 고칠 약. 새로 추가할 때는 null. */
  med: Med | null;
  visible: boolean;
  onSave: (med: Med) => void;
  onDelete?: () => void;
  onClose: () => void;
};

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <View style={styles.field}>
      <ThemedText style={styles.label}>{label}</ThemedText>
      {children}
    </View>
  );
}

/** 약봉투에서 잘못 읽은 약 이름·먹는 법을 고치거나, 약을 직접 추가하는 시트. */
export function MedEditor({ med, visible, onSave, onDelete, onClose }: Props) {
  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      {/* key로 열 때마다 입력값을 새로 채운다. */}
      {visible && <EditorBody key={med?.id ?? 'new'} med={med} onSave={onSave} onDelete={onDelete} onClose={onClose} />}
    </Modal>
  );
}

function EditorBody({ med, onSave, onDelete, onClose }: Omit<Props, 'visible'>) {
  const theme = useTheme();
  const [picked, setPicked] = useState<{ pillId?: string; name: string } | null>(
    med ? { pillId: med.pillId, name: med.name } : null,
  );
  const [query, setQuery] = useState('');
  const [dose, setDose] = useState(med?.dose ?? '1정');
  const [perDay, setPerDay] = useState(med?.perDay);
  const [timing, setTiming] = useState(med?.timing);
  const [days, setDays] = useState(med?.days ? String(med.days) : '');

  const results = useMemo(() => {
    const key = nameKey(query);
    if (key.length < 2) return [];
    const found = [];
    for (const pill of pills) {
      if (nameKey(pill.name).includes(key)) found.push(pill);
      if (found.length >= MAX_RESULTS) break;
    }
    return found;
  }, [query]);

  const input = [styles.input, { color: theme.text, backgroundColor: theme.background, borderColor: theme.border }];

  const save = () => {
    if (!picked) return;
    const dayCount = Number.parseInt(days, 10);
    onSave({
      id: med?.id ?? '',
      pillId: picked.pillId,
      name: picked.name,
      dose: dose.trim() || undefined,
      perDay,
      timing,
      days: Number.isFinite(dayCount) && dayCount > 0 ? dayCount : undefined,
    });
  };

  return (
    <View style={[styles.sheet, { backgroundColor: theme.background }]}>
      <View style={styles.header}>
        <Pressable accessibilityRole="button" onPress={onClose} hitSlop={12}>
          <ThemedText style={{ color: theme.accent }}>취소</ThemedText>
        </Pressable>
        <ThemedText style={styles.title}>{med ? '약 정보 고치기' : '약 직접 추가'}</ThemedText>
        <View style={styles.headerSpacer} />
      </View>

      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <View style={[styles.card, { backgroundColor: theme.backgroundElement }]}>
          <Field label="약 이름">
            {picked && (
              <View style={[styles.picked, { backgroundColor: theme.accentSoft }]}>
                <ThemedText style={[styles.pickedName, { color: theme.accent }]}>{shortName(picked.name)}</ThemedText>
              </View>
            )}
            <TextInput
              value={query}
              onChangeText={setQuery}
              placeholder={picked ? '다른 약으로 바꾸려면 이름을 검색하세요' : '약 이름을 검색하세요 (예: 타이레놀)'}
              placeholderTextColor={theme.textSecondary}
              autoCorrect={false}
              style={input}
            />
            {results.map((pill) => (
              <Pressable
                key={pill.id}
                accessibilityRole="button"
                onPress={() => {
                  setPicked({ pillId: pill.id, name: pill.name });
                  setQuery('');
                }}
                style={({ pressed }) => [styles.result, { borderColor: theme.border, opacity: pressed ? 0.6 : 1 }]}>
                <ThemedText style={styles.resultName}>{shortName(pill.name)}</ThemedText>
                <ThemedText themeColor="textSecondary" style={styles.resultCompany}>
                  {pill.company}
                </ThemedText>
              </Pressable>
            ))}
            {query.trim().length >= 2 && results.length === 0 && (
              <ThemedText themeColor="textSecondary" style={styles.hint}>
                찾는 약이 없어요. 낱알 정보가 있는 알약·캡슐만 검색할 수 있어요.
              </ThemedText>
            )}
          </Field>
        </View>

        <View style={[styles.card, { backgroundColor: theme.backgroundElement }]}>
          <Field label="1회 먹는 양">
            <TextInput
              value={dose}
              onChangeText={setDose}
              placeholder="예: 1정"
              placeholderTextColor={theme.textSecondary}
              style={input}
            />
          </Field>
          <Field label="하루 몇 번">
            <View style={styles.chips}>
              {PER_DAY.map((n) => (
                <Chip
                  key={n}
                  label={`${n}번`}
                  selected={perDay === n}
                  onPress={() => setPerDay(perDay === n ? undefined : n)}
                />
              ))}
            </View>
          </Field>
          <Field label="언제">
            <View style={styles.chips}>
              {TIMINGS.map((t) => (
                <Chip
                  key={t}
                  label={t}
                  selected={timing === t}
                  onPress={() => setTiming(timing === t ? undefined : t)}
                />
              ))}
            </View>
          </Field>
          <Field label="며칠 치">
            <TextInput
              value={days}
              onChangeText={(text) => setDays(text.replace(/\D/g, ''))}
              placeholder="예: 3"
              placeholderTextColor={theme.textSecondary}
              keyboardType="number-pad"
              style={input}
            />
          </Field>
        </View>

        <Button label="저장" disabled={!picked} onPress={save} />
        {onDelete && <Button label="목록에서 빼기" variant="plain" onPress={onDelete} />}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  sheet: {
    flex: 1,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingTop: 20,
    paddingBottom: 8,
  },
  headerSpacer: {
    width: 32,
  },
  title: {
    fontSize: 17,
    fontWeight: 700,
  },
  content: {
    padding: 20,
    gap: 12,
  },
  card: {
    padding: 16,
    borderRadius: 24,
    gap: 16,
  },
  field: {
    gap: 8,
  },
  label: {
    fontSize: 14,
    lineHeight: 20,
    fontWeight: 700,
  },
  input: {
    minHeight: 48,
    paddingHorizontal: 14,
    borderRadius: 14,
    borderWidth: 1,
    fontSize: 16,
  },
  picked: {
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 14,
  },
  pickedName: {
    fontSize: 15,
    fontWeight: 700,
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
  chips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
});
