import { useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';

import { Icon } from '@/components/icon';
import { PillImage } from '@/components/pill-image';
import { PillSearch } from '@/components/pill-search';
import { ThemedText } from '@/components/themed-text';
import { MaxContentWidth } from '@/constants/theme';
import { findPill } from '@/data/pills';
import { useTheme } from '@/hooks/use-theme';
import { cabinet, groupDays, groupTitle, shortName, useCabinet, type MedGroup } from '@/lib/cabinet';
import { checkMeds, DUR_SOURCE, DUR_UPDATED, josa, type CheckedMed, type Finding } from '@/lib/interactions';
import { periodEnded, reminderStore, useReminders, type Reminder } from '@/lib/reminders';
import { addDays, dayKey } from '@/lib/store';

/** current: 아직 먹는 기간인 묶음에 든 약 (일수를 모르는 묶음도 먹는 중으로 본다) */
type CabinetMed = CheckedMed & { from: string; current: boolean };

const medKey = (med: CheckedMed) => med.pillId ?? med.name;

/**
 * 묶음의 복용 기간이 아직 남았는지. 등록한 날부터 일수만큼 먹는 것으로 본다. 일수를 모르면 먹는 중으로 본다.
 * 복약 알림이 있으면 알림 기간도 본다: "계속 먹어요"나 "오늘부터 다시 시작", 기간 늘리기는 알림에만 저장되기 때문이다.
 * 둘 중 하나라도 아직 먹는 기간이면 먹는 중으로 본다 (빠뜨리는 것보다 하나 더 넣는 편이 낫다. 빼기는 한 번에 된다).
 */
function isCurrent(group: MedGroup, today: string, reminder?: Reminder): boolean {
  if (reminder && !periodEnded(reminder, today)) return true;
  const days = groupDays(group);
  if (!days) return true;
  const start = new Date(group.createdAt);
  if (Number.isNaN(start.getTime())) return true;
  return addDays(dayKey(start), days) > today;
}

/**
 * 내 약통의 약을 한 번씩만 (같은 약이 여러 묶음에 있어도 하나로, 최근 묶음 기준).
 * 같은 약이 먹는 중인 묶음에 하나라도 있으면 먹는 중으로 본다.
 */
function cabinetMeds(groups: MedGroup[], reminders: Reminder[]): CabinetMed[] {
  const today = dayKey(new Date());
  const byKey = new Map<string, CabinetMed>();
  for (const group of groups) {
    const current = isCurrent(
      group,
      today,
      reminders.find((r) => r.groupId === group.id),
    );
    for (const med of group.meds) {
      const key = medKey(med);
      const seen = byKey.get(key);
      if (seen) seen.current ||= current;
      else byKey.set(key, { pillId: med.pillId, name: med.name, from: groupTitle(group), current });
    }
  }
  return [...byKey.values()];
}

/** 내 약통과 복약 알림을 기기 저장소에서 다 읽어 왔는지. 한 번 읽으면 앱을 끌 때까지 그대로다. */
let cabinetLoaded = false;

export default function InteractionScreen() {
  const { pillId } = useLocalSearchParams<{ pillId?: string }>();
  const groups = useCabinet();
  const { reminders } = useReminders();
  const [loaded, setLoaded] = useState(cabinetLoaded);
  useEffect(() => {
    if (loaded) return;
    let alive = true;
    // 알림도 다 읽어야 "계속 먹어요"로 바꾼 약을 먹는 중으로 본다.
    // 저장소를 읽지 못해도 화면은 연다 (그때는 고른 약 없이 시작한다).
    Promise.all([cabinet.ready(), reminderStore.ready()])
      .catch((error) => console.warn('내 약통을 읽지 못했어요', error))
      .then(() => {
        cabinetLoaded = true;
        if (alive) setLoaded(true);
      });
    return () => {
      alive = false;
    };
  }, [loaded]);
  const mine = cabinetMeds(groups, reminders);
  // 내 약통을 다 읽어 온 뒤에 한 번만 목록을 채운다. 그 뒤 내 약통이 바뀌어도(동기화 등) 사용자가 고른 목록은 그대로 둔다.
  if (!loaded) return null;
  // 먹는 중인 약만 처음부터 넣는다. 복용 기간이 지난 약은 "지난 약 더하기"로 넣을 수 있다.
  const start: CheckedMed[] = mine.filter((m) => m.current).map(({ pillId, name }) => ({ pillId, name }));
  const extra = pillId ? findPill(pillId) : undefined;
  if (extra && !start.some((m) => m.pillId === extra.id)) start.unshift({ pillId: extra.id, name: extra.name });
  return <Checker key={pillId ?? ''} initial={start} mine={mine} />;
}

function Cross({ color }: { color: string }) {
  return (
    <Svg width={14} height={14} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={2.4} strokeLinecap="round">
      <Path d="M6 6l12 12M18 6L6 18" />
    </Svg>
  );
}

function Warning({ color }: { color: string }) {
  return (
    <Svg width={24} height={24} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={2} strokeLinecap="round">
      <Path d="M12 4l9 16H3z" strokeLinejoin="round" />
      <Path d="M12 10v4M12 17v.5" />
    </Svg>
  );
}

function Checker({ initial, mine }: { initial: CheckedMed[]; mine: CabinetMed[] }) {
  const theme = useTheme();
  const [meds, setMeds] = useState(initial);
  const [adding, setAdding] = useState(false);
  const { findings, known, unknown } = checkMeds(meds);
  const tabooCount = findings.filter((f) => f.kind === 'taboo').length;
  const enough = meds.length >= 2;
  // 성분 정보가 있는 약끼리만 비교할 수 있다. 2개가 안 되면 "없어요"라고 말하지 않는다.
  const comparable = known.length >= 2;
  const unknownNames = unknown.map((m) => shortName(m.name)).join(', ');

  const remove = (med: CheckedMed) => setMeds((list) => list.filter((m) => m !== med));
  const included = new Set(meds.map(medKey));
  const missing = mine.filter((m) => !included.has(medKey(m)));
  const missingCurrent = missing.filter((m) => m.current);
  const missingPast = missing.filter((m) => !m.current);
  const toggle = (med: CabinetMed) =>
    setMeds((list) =>
      list.some((m) => medKey(m) === medKey(med))
        ? list.filter((m) => medKey(m) !== medKey(med))
        : [...list, { pillId: med.pillId, name: med.name }],
    );
  const addAll = (more: CabinetMed[]) =>
    setMeds((list) => [
      ...list,
      ...more.filter((m) => !list.some((x) => medKey(x) === medKey(m))).map(({ pillId, name }) => ({ pillId, name })),
    ]);

  return (
    <View style={[styles.screen, { backgroundColor: theme.background }]}>
      <ScrollView contentInsetAdjustmentBehavior="automatic" contentContainerStyle={styles.content}>
        <View style={styles.section}>
          <ThemedText style={styles.sectionTitle}>확인한 약 {meds.length}개</ThemedText>
          <View style={styles.chips}>
            {meds.map((med) => (
              <Pressable
                key={med.pillId ?? med.name}
                accessibilityRole="button"
                accessibilityLabel={`${shortName(med.name)} 빼기`}
                onPress={() => remove(med)}
                style={({ pressed }) => [
                  styles.chip,
                  { backgroundColor: theme.backgroundElement, borderColor: theme.border, opacity: pressed ? 0.6 : 1 },
                ]}>
                <ThemedText numberOfLines={1} themeColor="textSecondary" style={styles.chipText}>
                  {shortName(med.name)}
                </ThemedText>
                <Cross color={theme.textSecondary} />
              </Pressable>
            ))}
            <Pressable
              accessibilityRole="button"
              onPress={() => setAdding(true)}
              style={({ pressed }) => [
                styles.chip,
                styles.addChip,
                { borderColor: theme.textSecondary, opacity: pressed ? 0.6 : 1 },
              ]}>
              <ThemedText style={[styles.chipText, styles.addText, { color: theme.accent }]}>+ 약 추가</ThemedText>
            </Pressable>
          </View>
          {missingCurrent.length > 0 && (
            <Pressable
              accessibilityRole="button"
              onPress={() => addAll(missingCurrent)}
              hitSlop={8}
              style={({ pressed }) => ({ opacity: pressed ? 0.6 : 1 })}>
              <ThemedText style={[styles.small, { color: theme.accent, fontWeight: 700 }]}>
                내 약통의 약 {missingCurrent.length}개 더 넣기
              </ThemedText>
            </Pressable>
          )}
          {missingPast.length > 0 && (
            <View style={styles.pastRow}>
              <ThemedText themeColor="textSecondary" style={[styles.small, styles.pastText]}>
                복용 일수가 지난 약 {missingPast.length}개는 빼 두었어요
              </ThemedText>
              <Pressable
                accessibilityRole="button"
                onPress={() => addAll(missingPast)}
                hitSlop={8}
                style={({ pressed }) => ({ opacity: pressed ? 0.6 : 1 })}>
                <ThemedText style={[styles.small, { color: theme.accent, fontWeight: 700 }]}>
                  지난 약 {missingPast.length}개 더하기
                </ThemedText>
              </Pressable>
            </View>
          )}
        </View>

        {!enough ? (
          <View style={[styles.card, { backgroundColor: theme.backgroundElement }]}>
            <ThemedText style={styles.cardTitle}>약을 2개 이상 넣어 주세요</ThemedText>
            <ThemedText themeColor="textSecondary" style={styles.body}>
              함께 먹는 약을 모두 넣으면 병용금기 조합과 겹치는 성분을 찾아 드려요.
            </ThemedText>
          </View>
        ) : !comparable ? (
          <View style={[styles.card, { backgroundColor: theme.backgroundElement }]}>
            <ThemedText style={styles.cardTitle}>성분 정보가 있는 약이 2개 이상이어야 확인할 수 있어요</ThemedText>
            {unknown.length > 0 && (
              <ThemedText themeColor="textSecondary" style={styles.body}>
                {josa(unknownNames, '은', '는')} 성분 정보가 없어 확인하지 못했어요. 약 이름을 검색해서 다시 넣어
                보세요.
              </ThemedText>
            )}
          </View>
        ) : (
          <>
            <Summary count={findings.length} taboo={tabooCount} known={known.length} unchecked={unknown.length} />
            {unknown.length > 0 && (
              <View style={[styles.card, styles.tightCard, { backgroundColor: theme.cautionSoft }]}>
                <ThemedText style={[styles.cardTitle, { color: theme.caution }]}>
                  {unknown.length}개는 성분 정보가 없어 확인하지 못했어요
                </ThemedText>
                <ThemedText style={[styles.small, { color: theme.caution }]}>{unknownNames}</ThemedText>
              </View>
            )}
            {findings.map((finding, i) => (
              <FindingCard key={i} finding={finding} />
            ))}
            {tabooCount === 0 && (
              <View style={[styles.card, styles.tightCard, { backgroundColor: theme.backgroundElement }]}>
                {/* 확인하지 못한 약이 있으면 안심하는 색을 쓰지 않는다. */}
                {unknown.length > 0 ? (
                  <Tag label="병용금기" color={theme.textSecondary} background={theme.background} />
                ) : (
                  <Tag label="병용금기" color={theme.safe} background={theme.safeSoft} />
                )}
                <ThemedText style={styles.cardTitle}>
                  {unknown.length > 0
                    ? `성분 정보가 있는 ${known.length}개끼리는 확인된 병용금기 조합이 없어요`
                    : '확인된 병용금기 조합이 없어요'}
                </ThemedText>
                <ThemedText themeColor="textSecondary" style={styles.small}>
                  {DUR_UPDATED ? `${DUR_SOURCE} · ${DUR_UPDATED}` : DUR_SOURCE}
                </ThemedText>
              </View>
            )}
          </>
        )}

        <ThemedText themeColor="textSecondary" style={styles.disclaimer}>
          결과는 참고용이에요. 복용 전에는 약사·의사에게 확인하세요.
        </ThemedText>
      </ScrollView>

      <Modal
        visible={adding}
        animationType="slide"
        presentationStyle="pageSheet"
        onRequestClose={() => setAdding(false)}>
        <View style={[styles.sheet, { backgroundColor: theme.background }]}>
          <View style={styles.sheetHeader}>
            <Pressable accessibilityRole="button" onPress={() => setAdding(false)} hitSlop={12}>
              <ThemedText style={{ color: theme.accent }}>닫기</ThemedText>
            </Pressable>
            <ThemedText style={styles.sheetTitle}>약 추가</ThemedText>
            <View style={styles.sheetSpacer} />
          </View>
          <ScrollView contentContainerStyle={styles.sheetContent} keyboardShouldPersistTaps="handled">
            <PillSearch
              autoFocus={mine.length === 0}
              placeholder="함께 먹는 약 이름을 검색하세요"
              empty={<CabinetPicker mine={mine} included={included} onToggle={toggle} />}
              onPick={(pill) => {
                setMeds((list) =>
                  list.some((m) => m.pillId === pill.id) ? list : [...list, { pillId: pill.id, name: pill.name }],
                );
                setAdding(false);
              }}
            />
          </ScrollView>
        </View>
      </Modal>
    </View>
  );
}

function Check({ on, color }: { on: boolean; color: string }) {
  return (
    <View style={[styles.check, on ? { backgroundColor: color, borderColor: color } : { borderColor: color }]}>
      {on && (
        <Svg
          width={14}
          height={14}
          viewBox="0 0 24 24"
          fill="none"
          stroke="#FFFFFF"
          strokeWidth={3}
          strokeLinecap="round">
          <Path d="M5 12.5l4.5 4.5L19 7.5" strokeLinejoin="round" />
        </Svg>
      )}
    </View>
  );
}

/** 약 추가 시트의 내 약통 목록. 눌러서 넣고 뺀다. */
function CabinetPicker({
  mine,
  included,
  onToggle,
}: {
  mine: CabinetMed[];
  included: Set<string>;
  onToggle: (med: CabinetMed) => void;
}) {
  const theme = useTheme();
  if (mine.length === 0) {
    return (
      <ThemedText themeColor="textSecondary" style={[styles.small, styles.pickerEmpty]}>
        내 약통에 약을 넣어 두면 여기서 바로 고를 수 있어요.
      </ThemedText>
    );
  }
  return (
    <View style={styles.picker}>
      <ThemedText style={styles.pickerTitle}>내 약통</ThemedText>
      <View style={[styles.pickerList, { backgroundColor: theme.backgroundElement }]}>
        {mine.map((med, i) => {
          const on = included.has(medKey(med));
          const pill = med.pillId ? findPill(med.pillId) : undefined;
          return (
            <Pressable
              key={medKey(med)}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: on }}
              onPress={() => onToggle(med)}
              style={({ pressed }) => [
                styles.pickerRow,
                i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderColor: theme.border },
                { opacity: pressed ? 0.6 : 1 },
              ]}>
              <PillImage
                uri={pill?.imageUrl}
                fit="cover"
                placeholderSize={14}
                style={[styles.thumb, { backgroundColor: theme.background }]}
              />
              <View style={styles.pickerText}>
                <ThemedText numberOfLines={1} style={styles.pickerName}>
                  {shortName(med.name)}
                </ThemedText>
                <ThemedText numberOfLines={1} themeColor="textSecondary" style={styles.small}>
                  {med.current ? med.from : `${med.from} · 복용 일수 지남`}
                </ThemedText>
              </View>
              <Check on={on} color={theme.accent} />
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

function Info({ color }: { color: string }) {
  return (
    <Svg width={24} height={24} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={2} strokeLinecap="round">
      <Path d="M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18z" />
      <Path d="M12 11v5.5M12 7.5v.5" />
    </Svg>
  );
}

/**
 * 결과 요약. known: 성분 정보가 있어 비교한 약 수, unchecked: 성분 정보가 없어 확인하지 못한 약 수.
 * 찾은 조합이 없어도 "안전하다"는 뜻이 아니므로, 확인하지 못한 약이 있으면 안심하는 색 대신 차분한 색을 쓴다.
 */
function Summary({
  count,
  taboo,
  known,
  unchecked,
}: {
  count: number;
  taboo: number;
  known: number;
  unchecked: number;
}) {
  const theme = useTheme();
  const tone =
    taboo > 0
      ? { color: theme.danger, background: theme.dangerSoft, text: `병용금기 조합 ${taboo}건` }
      : count > 0
        ? { color: theme.caution, background: theme.cautionSoft, text: `주의가 필요한 조합 ${count}건` }
        : unchecked > 0
          ? {
              color: theme.text,
              background: theme.backgroundElement,
              text: `성분 정보가 있는 ${known}개끼리는 확인된 조합이 없어요`,
            }
          : { color: theme.safe, background: theme.safeSoft, text: '확인된 주의 조합이 없어요' };
  return (
    <View style={[styles.summary, { backgroundColor: tone.background }]}>
      {count > 0 ? (
        <Warning color={tone.color} />
      ) : unchecked > 0 ? (
        <Info color={theme.textSecondary} />
      ) : (
        <Icon name="shield" size={24} color={tone.color} strokeWidth={2} />
      )}
      <View style={styles.summaryTexts}>
        <ThemedText style={[styles.summaryText, { color: tone.color }]}>{tone.text}</ThemedText>
        {taboo > 0 && count > taboo && (
          <ThemedText style={[styles.small, { color: tone.color }]}>
            주의할 조합 {count - taboo}건도 함께 확인하세요
          </ThemedText>
        )}
        {count === 0 && (
          <ThemedText style={[styles.small, { color: unchecked > 0 ? theme.textSecondary : tone.color }]}>
            넣은 약끼리만 본 결과예요. 물약·가루약 등은 목록에 없어 여기서 확인할 수 없어요. 함께 먹는 약이 더 있으면
            약사에게 물어보세요.
          </ThemedText>
        )}
      </View>
    </View>
  );
}

function Tag({ label, color, background }: { label: string; color: string; background: string }) {
  return (
    <View style={[styles.tag, { backgroundColor: background }]}>
      <ThemedText style={[styles.tagText, { color }]}>{label}</ThemedText>
    </View>
  );
}

/** ["가", "나", "다"] → "가, 나와 다" */
function joinAnd(names: string[]): string {
  if (names.length < 2) return names.join('');
  return `${josa(names.slice(0, -1).join(', '), '과', '와')} ${names.at(-1)}`;
}

/**
 * 용량이나 상황 조건이 붙은 금기 사유 (예: "methotrexate ≥ 15mg/주에 한해 금기", "병용이 필요한 경우 …").
 * "투여 중 및 종료 후 2주 간 금기"는 오히려 더 넓은 금기라 여기에 넣지 않는다.
 */
const CONDITIONAL = /한해|할\s*경우|한\s*경우|\d\s*mg|고용량/;

type Description = { tag: string; title: string; body: string; reason?: string; advice?: string };

function describe(finding: Finding): Description {
  const [a, b] = finding.meds.map((m) => shortName(m.name));
  switch (finding.kind) {
    case 'taboo': {
      const [x, y] = finding.ingredients;
      // 식약처 사유는 고치지 않고 그대로 보여 준다. 앞의 "- "와 따옴표만 뗀다.
      const reason = finding.reason.replace(/^[\s"'-]+/, '').trim();
      return {
        tag: '병용금기',
        title: `${josa(x, '과', '와')} ${josa(y, '은', '는')} ${
          CONDITIONAL.test(reason) ? '함께 쓸 때 조건이 있는 병용금기예요' : '식약처 병용금기 성분 조합이에요'
        }`,
        body: `${joinAnd([a, b])}에 든 성분이 식약처 병용금기 조합에 있어요.`,
        reason: reason ? `식약처 금기 사유: ${reason}` : undefined,
        advice: '처방받은 약이라면 임의로 끊지 말고 처방한 의사나 약사에게 먼저 물어보세요.',
      };
    }
    case 'duplicate': {
      const [first, ...rest] = finding.ingredients;
      const what = rest.length > 0 ? `${first} 외 ${rest.length}개 성분이` : josa(first, '이', '가');
      const names = finding.meds.map((m) => shortName(m.name));
      return {
        tag: '중복 성분',
        title: `${what} 겹쳐요`,
        body: `${joinAnd(names)}에 같은 성분이 들어 있어요. 함께 먹으면 하루 권장량을 넘을 수 있어요.`,
      };
    }
    case 'class':
      return {
        tag: '효능군 중복',
        title: '같은 계열의 약이 겹쳐요',
        body: `${josa(a, '과', '와')} ${josa(b, '은', '는')} 성분은 달라도 ${
          finding.group ? `둘 다 ${finding.group}에 속해요` : '같은 효능군에 속해요'
        }. 함께 먹으면 효과와 부작용이 겹칠 수 있어요.`,
      };
  }
}

function FindingCard({ finding }: { finding: Finding }) {
  const theme = useTheme();
  const { tag, title, body, reason, advice } = describe(finding);
  const danger = finding.kind === 'taboo';
  return (
    <View style={[styles.card, { backgroundColor: theme.backgroundElement }]}>
      <Tag
        label={tag}
        color={danger ? theme.danger : theme.caution}
        background={danger ? theme.dangerSoft : theme.cautionSoft}
      />
      <ThemedText style={styles.cardTitle}>{title}</ThemedText>
      <ThemedText style={styles.body}>{body}</ThemedText>
      {reason && (
        <ThemedText themeColor="textSecondary" style={styles.body}>
          {reason}
        </ThemedText>
      )}
      {advice && <ThemedText style={[styles.body, styles.advice]}>{advice}</ThemedText>}
      <View style={styles.medRows}>
        {finding.meds.map((med) => {
          const pill = med.pillId ? findPill(med.pillId) : undefined;
          return (
            <View key={med.pillId ?? med.name} style={[styles.medRow, { backgroundColor: theme.background }]}>
              <PillImage
                uri={pill?.imageUrl}
                fit="cover"
                placeholderSize={14}
                style={[styles.thumb, { backgroundColor: theme.backgroundElement }]}
              />
              <ThemedText numberOfLines={1} style={styles.medName}>
                {shortName(med.name)}
              </ThemedText>
            </View>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
  },
  content: {
    padding: 20,
    paddingBottom: 48,
    gap: 12,
    width: '100%',
    maxWidth: MaxContentWidth,
    alignSelf: 'center',
  },
  section: {
    gap: 10,
  },
  sectionTitle: {
    paddingHorizontal: 4,
    fontSize: 15,
    lineHeight: 21,
    fontWeight: 700,
  },
  chips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  chip: {
    minHeight: 36,
    paddingVertical: 6,
    maxWidth: '100%',
    paddingLeft: 12,
    paddingRight: 10,
    borderWidth: 1.5,
    borderRadius: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  chipText: {
    flexShrink: 1,
    fontSize: 13,
    lineHeight: 18,
    fontWeight: 500,
  },
  addChip: {
    borderStyle: 'dashed',
    backgroundColor: 'transparent',
    paddingLeft: 10,
    paddingRight: 12,
  },
  addText: {
    fontWeight: 700,
  },
  summary: {
    paddingHorizontal: 18,
    paddingVertical: 16,
    borderRadius: 24,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  summaryTexts: {
    flex: 1,
    gap: 2,
  },
  summaryText: {
    fontSize: 17,
    lineHeight: 24,
    fontWeight: 700,
  },
  card: {
    padding: 16,
    borderRadius: 24,
    gap: 8,
  },
  tightCard: {
    gap: 6,
  },
  tag: {
    alignSelf: 'flex-start',
    minHeight: 26,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 8,
    justifyContent: 'center',
  },
  tagText: {
    fontSize: 12.5,
    lineHeight: 17,
    fontWeight: 700,
  },
  cardTitle: {
    fontSize: 15,
    lineHeight: 21,
    fontWeight: 700,
  },
  body: {
    fontSize: 14,
    lineHeight: 21,
  },
  small: {
    fontSize: 12.5,
    lineHeight: 18,
  },
  advice: {
    fontWeight: 600,
  },
  medRows: {
    gap: 8,
    paddingTop: 4,
  },
  medRow: {
    minHeight: 44,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  thumb: {
    width: 28,
    height: 28,
    borderRadius: 8,
  },
  medName: {
    flex: 1,
    fontSize: 14,
    fontWeight: 700,
  },
  pastRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    columnGap: 8,
    rowGap: 2,
  },
  pastText: {
    flexShrink: 1,
  },
  disclaimer: {
    paddingTop: 12,
    fontSize: 11.5,
    lineHeight: 17,
    textAlign: 'center',
  },
  picker: {
    gap: 8,
    marginTop: 8,
  },
  pickerTitle: {
    fontSize: 15,
    fontWeight: 700,
    paddingHorizontal: 4,
  },
  pickerList: {
    borderRadius: 20,
    paddingHorizontal: 14,
  },
  pickerRow: {
    minHeight: 64,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  pickerText: {
    flex: 1,
    minWidth: 0,
  },
  pickerName: {
    fontSize: 15,
    fontWeight: 600,
  },
  pickerEmpty: {
    paddingHorizontal: 4,
    marginTop: 8,
  },
  check: {
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sheet: {
    flex: 1,
  },
  sheetHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingTop: 20,
    paddingBottom: 12,
  },
  sheetTitle: {
    fontSize: 17,
    fontWeight: 700,
  },
  sheetSpacer: {
    width: 32,
  },
  sheetContent: {
    padding: 20,
  },
});
