import { useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';

import { Button } from '@/components/button';
import { Chip } from '@/components/chip';
import { PillSearch } from '@/components/pill-search';
import { ThemedText } from '@/components/themed-text';
import { useTheme } from '@/hooks/use-theme';
import { doseUnit } from '@/lib/bag-parser';
import { shortName, type Med } from '@/lib/cabinet';
import { BASES } from '@/lib/reminders';

const PER_DAY = [1, 2, 3, 4];
/** 언제 먹는지 선택지. 알림의 복용 기준과 같게 둔다. */
const TIMINGS = BASES;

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
  const [dose, setDose] = useState(med?.dose ?? '1정');

  // 약을 고르면 1회 양의 단위를 그 약에 맞춘다: 캡슐이면 "2정" → "2캡슐", 정제면 "1캡슐" → "1정".
  // 그 밖의 양("0.5정", "5ml")은 사용자가 쓴 그대로 둔다.
  const pick = (pill: { id: string; name: string }) => {
    setPicked({ pillId: pill.id, name: pill.name });
    const unit = doseUnit(pill.name);
    setDose((d) => {
      const count = d.trim().match(/^(\d+)\s*(?:정|캡슐)$/)?.[1];
      return count ? `${count}${unit}` : d;
    });
  };
  const [perDay, setPerDay] = useState(med?.perDay);
  const [timing, setTiming] = useState(med?.timing);
  const [days, setDays] = useState(med?.days ? String(med.days) : '');
  // 약봉투에서 읽은 때가 선택지에 없으면("식전 1시간") 그 값도 칩으로 보여 준다.
  const timings = med?.timing && !TIMINGS.includes(med.timing) ? [...TIMINGS, med.timing] : TIMINGS;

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
            <PillSearch
              placeholder={picked ? '다른 약으로 바꾸려면 이름을 검색하세요' : '약 이름을 검색하세요 (예: 타이레놀)'}
              onPick={pick}
            />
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
              {timings.map((t) => (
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

/** 한 번에 바꿀 먹는 법. 비워 둔 항목은 약마다 원래 값을 그대로 둔다. */
export type DosagePatch = { dose?: string; perDay?: number; timing?: string; days?: number };

/** 패치를 약 하나에 적용한다. */
export function applyDosage<T extends Med>(med: T, patch: DosagePatch): T {
  return {
    ...med,
    ...(patch.dose !== undefined && { dose: patch.dose }),
    ...(patch.perDay !== undefined && { perDay: patch.perDay }),
    ...(patch.timing !== undefined && { timing: patch.timing }),
    ...(patch.days !== undefined && { days: patch.days }),
  };
}

type DosageSheetProps = {
  visible: boolean;
  /** 적용할 약 수 (버튼 문구에 쓴다) */
  count: number;
  onApply: (patch: DosagePatch) => void;
  onClose: () => void;
};

/** 약봉투 하나에 든 약들의 먹는 법을 한 번에 정하는 시트. 약봉투는 보통 모든 약을 같은 방법으로 먹는다. */
export function DosageSheet({ visible, count, onApply, onClose }: DosageSheetProps) {
  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      {visible && <DosageBody count={count} onApply={onApply} onClose={onClose} />}
    </Modal>
  );
}

function DosageBody({ count, onApply, onClose }: Omit<DosageSheetProps, 'visible'>) {
  const theme = useTheme();
  const [dose, setDose] = useState('');
  const [perDay, setPerDay] = useState<number>();
  const [timing, setTiming] = useState<string>();
  const [days, setDays] = useState('');

  const input = [styles.input, { color: theme.text, backgroundColor: theme.background, borderColor: theme.border }];
  const dayCount = Number.parseInt(days, 10);
  const patch: DosagePatch = {
    dose: dose.trim() || undefined,
    perDay,
    timing,
    days: Number.isFinite(dayCount) && dayCount > 0 ? dayCount : undefined,
  };
  const empty = Object.values(patch).every((v) => v === undefined);

  return (
    <View style={[styles.sheet, { backgroundColor: theme.background }]}>
      <View style={styles.header}>
        <Pressable accessibilityRole="button" onPress={onClose} hitSlop={12}>
          <ThemedText style={{ color: theme.accent }}>취소</ThemedText>
        </Pressable>
        <ThemedText style={styles.title}>먹는 법 한 번에 정하기</ThemedText>
        <View style={styles.headerSpacer} />
      </View>

      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <ThemedText themeColor="textSecondary" style={styles.hint}>
          {count === 1
            ? '고른 항목만 바꿔요. 비워 둔 항목은 원래 값을 그대로 둬요.'
            : `고른 항목만 약 ${count}개에 똑같이 넣어요. 비워 둔 항목은 약마다 원래 값을 그대로 둬요.`}
        </ThemedText>
        <View style={[styles.card, { backgroundColor: theme.backgroundElement }]}>
          <Field label="1회 먹는 양">
            <TextInput
              value={dose}
              onChangeText={setDose}
              placeholder="예: 1정 (비워 두면 그대로)"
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
              placeholder="예: 3 (비워 두면 그대로)"
              placeholderTextColor={theme.textSecondary}
              keyboardType="number-pad"
              style={input}
            />
          </Field>
        </View>

        <Button
          label={count === 1 ? '적용' : `약 ${count}개에 적용`}
          disabled={empty || count === 0}
          onPress={() => onApply(patch)}
        />
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  hint: {
    fontSize: 13,
    lineHeight: 19,
    paddingHorizontal: 4,
  },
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
  chips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
});
