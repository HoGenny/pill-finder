import { router, useLocalSearchParams } from 'expo-router';
import { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { Button } from '@/components/button';
import { Chip } from '@/components/chip';
import { Icon } from '@/components/icon';
import { Notice } from '@/components/notice';
import { ThemedText } from '@/components/themed-text';
import { Toggle } from '@/components/toggle';
import { MaxContentWidth } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { groupTitle, shortName, useCabinet, type MedGroup } from '@/lib/cabinet';
import {
  checkAlcohol,
  comboConflicts,
  conflictsBetween,
  conflictsWith,
  EASY_SOURCE,
  EASY_UPDATED,
  painGuide,
  SYMPTOM_LABEL,
  TOPIC_LABEL,
  type AlcoholCheck,
  type GuideGroup,
  type Symptom,
  type Topic,
} from '@/lib/easy';
import { josa, type CheckedMed, type Finding } from '@/lib/interactions';
import { openResult } from '@/lib/photo';

type Tab = 'alcohol' | 'pain';

const TABS: { key: Tab; label: string }[] = [
  { key: 'alcohol', label: '술 마셨을 때' },
  { key: 'pain', label: '두통·생리통' },
];

// 예전 주소(tab=headache, tab=period)도 두통·생리통 탭으로 연다.
const parseTab = (value?: string): Tab =>
  value === 'pain' || value === 'headache' || value === 'period' ? 'pain' : 'alcohol';

/** 상품 목록을 접어 둘 때 보이는 수 */
const FOLDED = 5;

const SYMPTOMS: Symptom[] = ['headache', 'period'];

type CabinetMed = CheckedMed & { from: string };

const medKey = (med: CheckedMed) => med.pillId ?? med.name;

/** 내 약통의 약을 한 번씩만 (interaction.tsx와 같은 방식, 최근 묶음 기준) */
function cabinetMeds(groups: MedGroup[]): CabinetMed[] {
  const seen = new Set<string>();
  const meds: CabinetMed[] = [];
  for (const group of groups) {
    for (const med of group.meds) {
      const key = medKey(med);
      if (seen.has(key)) continue;
      seen.add(key);
      meds.push({ pillId: med.pillId, name: med.name, from: groupTitle(group) });
    }
  }
  return meds;
}

/** 계열끼리 함께 먹을 때의 주의 한 줄 */
type PairLine = { text: string; danger: boolean };

// 안내 자료는 앱에 들어 있는 고정 데이터라 한 번만 만든다.
let guideCache: { groups: GuideGroup[]; pairs: PairLine[] } | null = null;

// 한글 이름은 유니코드 순서가 곧 가나다순이라 코드 값으로 비교한다 (기기 언어 설정과 상관없이 같은 순서).
const byName = (a: GuideGroup, b: GuideGroup) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0);

function guideData() {
  if (guideCache) return guideCache;
  // 화면에 '가나다순'이라고 적으므로 계열이 아닌 성분도 함께 이름순으로 둔다.
  const groups = [...painGuide()].sort(byName);
  const findings: Finding[] = [];
  for (let i = 0; i < groups.length; i++) {
    for (let j = i + 1; j < groups.length; j++) findings.push(...conflictsBetween(groups[i], groups[j]));
  }
  guideCache = { groups, pairs: pairLines(findings) };
  return guideCache;
}

const openPill = (id: string) => router.push({ pathname: '/pill/[id]', params: { id } });
const openPharmacies = () => router.navigate({ pathname: '/pharmacy', params: { open: String(Date.now()) } });

export default function GuideScreen() {
  const theme = useTheme();
  const params = useLocalSearchParams<{ tab?: string }>();
  const [tab, setTab] = useState<Tab>(() => parseTab(params.tab));
  const [drank, setDrank] = useState(false);

  // 다른 화면에서 /guide?tab=… 으로 다시 들어오면 그 탭으로 바꾼다.
  const [handledTab, setHandledTab] = useState(params.tab);
  if (params.tab !== handledTab) {
    setHandledTab(params.tab);
    if (params.tab) setTab(parseTab(params.tab));
  }

  const groups = useCabinet();
  const mine = useMemo(() => cabinetMeds(groups), [groups]);

  const change = (next: Tab) => {
    setTab(next);
    // 주소의 tab도 맞춰 두어야 같은 탭 링크로 다시 들어올 때 바뀐 것으로 알아챈다.
    router.setParams({ tab: next });
  };

  return (
    <View style={[styles.screen, { backgroundColor: theme.background }]}>
      {/* 탭마다 새로 그려 늘 맨 위에서 시작한다. 헤더 높이만큼 안쪽 여백이 있어 scrollTo({ y: 0 })은 헤더 아래로 밀린다. */}
      <ScrollView key={tab} contentInsetAdjustmentBehavior="automatic" contentContainerStyle={styles.content}>
        <View style={styles.chips} accessibilityRole="tablist">
          {TABS.map((t) => (
            <Chip key={t.key} label={t.label} selected={tab === t.key} onPress={() => change(t.key)} />
          ))}
        </View>

        {tab === 'alcohol' ? (
          <AlcoholGuide
            mine={mine}
            onPainkillerNotes={() => {
              setDrank(true);
              change('pain');
            }}
          />
        ) : (
          <PainGuide mine={mine} drank={drank} onDrank={setDrank} />
        )}

        <AskPharmacist tab={tab} drank={drank} />

        <ThemedText themeColor="textSecondary" style={[styles.small, styles.source]}>
          {EASY_SOURCE} · {EASY_UPDATED}
        </ThemedText>
        <ThemedText themeColor="textSecondary" style={styles.disclaimer}>
          결과는 참고용이에요. 복용 전에는 약사·의사에게 확인하세요.
        </ThemedText>
      </ScrollView>
    </View>
  );
}

/* ───────────── 술 마셨을 때 ───────────── */

function AlcoholGuide({ mine, onPainkillerNotes }: { mine: CabinetMed[]; onPainkillerNotes: () => void }) {
  const theme = useTheme();
  const checks = useMemo(() => checkAlcohol(mine), [mine]);
  const withNotes = checks.filter((c): c is Extract<AlcoholCheck, { status: 'notes' }> => c.status === 'notes');
  const unknown = checks.filter((c) => c.status === 'unknown');
  const none = checks.filter((c) => c.status === 'none');

  return (
    <>
      <ThemedText themeColor="textSecondary" style={styles.intro}>
        내 약통의 약 설명서에서 술(음주·알코올)에 관한 문장을 찾아 보여 줘요.
      </ThemedText>

      {mine.length === 0 ? (
        <View style={[styles.card, { backgroundColor: theme.backgroundElement }]}>
          <ThemedText style={styles.cardTitle}>내 약통이 비어 있어요</ThemedText>
          <ThemedText themeColor="textSecondary" style={styles.body}>
            먹고 있는 약을 내 약통에 넣으면 설명서에서 술에 관한 문장을 찾아 드려요.
          </ThemedText>
          <View style={styles.buttons}>
            <Button label="약봉투 찍어 등록" onPress={() => router.push('/bag')} />
            <Button label="모양·색·각인으로 찾기" variant="secondary" onPress={() => openResult()} />
          </View>
        </View>
      ) : (
        <>
          <ThemedText style={styles.sectionTitle}>
            {withNotes.length > 0
              ? `내 약통의 약 ${checks.length}개 중 ${withNotes.length}개의 설명서에 술 관련 문장이 있어요`
              : `내 약통의 약 ${checks.length}개`}
          </ThemedText>
          {withNotes.map((check) => (
            <View key={medKey(check.med)} style={[styles.card, { backgroundColor: theme.cautionSoft }]}>
              <Tag label="설명서에 술 관련 문장" color={theme.caution} background={theme.backgroundElement} />
              <MedName med={check.med} color={theme.caution} />
              <Bullets lines={check.notes} />
            </View>
          ))}
          {unknown.length > 0 && (
            <MedListCard
              title={`설명서 정보가 없는 약 ${unknown.length}개`}
              body="설명서 정보가 없는 약이에요(처방약 대부분). 처방한 의사나 약사에게 술과 함께 먹어도 되는지 물어보세요."
              meds={unknown.map((c) => c.med)}
            />
          )}
          {none.length > 0 && (
            <MedListCard
              title={`술 관련 문장이 없는 약 ${none.length}개`}
              body="e약은요 설명서에는 술 관련 문장이 없어요. 술과 함께 먹어도 괜찮다는 뜻은 아니에요."
              meds={none.map((c) => c.med)}
            />
          )}
        </>
      )}

      <View style={[styles.card, { backgroundColor: theme.backgroundElement }]}>
        <ThemedText style={styles.cardTitle}>술과 약</ThemedText>
        <ThemedText style={styles.body}>
          술은 약의 효과를 바꾸거나 부작용(졸음, 위장 출혈, 간 손상 등)을 키울 수 있어요.
        </ThemedText>
        <ThemedText themeColor="textSecondary" style={styles.body}>
          술을 마신 뒤 얼마나 지나야 약을 먹어도 되는지는 마신 양과 사람에 따라 달라서 앱이 정할 수 없어요. 약사에게
          물어보세요.
        </ThemedText>
      </View>

      {/* 증상에서 약으로 이어지지 않게, 진통제 설명서의 술 주의 문장을 읽는 일로만 안내한다. */}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="술 마신 날, 진통제 설명서의 술 주의 문장 보기"
        onPress={onPainkillerNotes}
        style={({ pressed }) => [
          styles.shortcut,
          { backgroundColor: pressed ? theme.backgroundSelected : theme.backgroundElement },
        ]}>
        <View style={styles.flex}>
          <ThemedText style={styles.cardTitle}>술 마신 날, 진통제 설명서의 술 주의 문장 보기</ThemedText>
          <ThemedText themeColor="textSecondary" style={styles.small}>
            진통제 성분 계열마다 설명서에 적힌 술 관련 문장을 모아 보여 줘요
          </ThemedText>
        </View>
        <Icon name="chevron" size={18} color={theme.textSecondary} strokeWidth={2} />
      </Pressable>
    </>
  );
}

/** 약 이름. 약 정보가 있으면 눌러서 약 정보 화면으로 간다. */
function MedName({ med, color }: { med: CheckedMed; color?: string }) {
  const theme = useTheme();
  const name = shortName(med.name);
  const pillId = med.pillId;
  if (!pillId) {
    return <ThemedText style={[styles.cardTitle, color ? { color } : null]}>{name}</ThemedText>;
  }
  return (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={`${name} 약 정보 보기`}
      onPress={() => openPill(pillId)}
      hitSlop={6}
      style={({ pressed }) => [styles.nameRow, { opacity: pressed ? 0.6 : 1 }]}>
      <ThemedText style={[styles.cardTitle, styles.flexShrink, color ? { color } : null]}>{name}</ThemedText>
      <Icon name="chevron" size={16} color={color ?? theme.textSecondary} strokeWidth={2} />
    </Pressable>
  );
}

function MedListCard({ title, body, meds }: { title: string; body: string; meds: CheckedMed[] }) {
  const theme = useTheme();
  return (
    <View style={[styles.card, { backgroundColor: theme.backgroundElement }]}>
      <ThemedText style={styles.cardTitle}>{title}</ThemedText>
      <ThemedText themeColor="textSecondary" style={styles.body}>
        {body}
      </ThemedText>
      <View style={[styles.list, { borderColor: theme.border }]}>
        {meds.map((med, i) => (
          <ListRow
            key={medKey(med)}
            first={i === 0}
            title={shortName(med.name)}
            onPress={med.pillId ? () => openPill(med.pillId!) : undefined}
          />
        ))}
      </View>
    </View>
  );
}

function ListRow({
  title,
  caption,
  warnings = [],
  first,
  onPress,
}: {
  title: string;
  caption?: string;
  /** 내 약통과 겹치는 점 (약 이름 아래에 주의 색으로) */
  warnings?: MineLine[];
  first: boolean;
  onPress?: () => void;
}) {
  const theme = useTheme();
  const content = (
    <>
      <View style={styles.flex}>
        <ThemedText numberOfLines={1} style={styles.rowTitle}>
          {title}
        </ThemedText>
        {caption && (
          <ThemedText numberOfLines={2} themeColor="textSecondary" style={styles.small}>
            {caption}
          </ThemedText>
        )}
        {warnings.map((w) => (
          <ThemedText
            key={w.text}
            style={[styles.small, styles.rowWarning, { color: w.danger ? theme.danger : theme.caution }]}>
            {w.text}
          </ThemedText>
        ))}
      </View>
      {onPress && <Icon name="chevron" size={16} color={theme.textSecondary} strokeWidth={2} />}
    </>
  );
  const rowStyle = [styles.row, !first && { borderTopWidth: StyleSheet.hairlineWidth, borderColor: theme.border }];
  if (!onPress) return <View style={rowStyle}>{content}</View>;
  return (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={[`${title} 약 정보 보기`, ...warnings.map((w) => w.text)].join(', ')}
      onPress={onPress}
      style={({ pressed }) => [rowStyle, { opacity: pressed ? 0.6 : 1 }]}>
      {content}
    </Pressable>
  );
}

/* ───────────── 두통 · 생리통 ───────────── */

function PainGuide({
  mine,
  drank,
  onDrank,
}: {
  mine: CabinetMed[];
  drank: boolean;
  onDrank: (value: boolean) => void;
}) {
  const theme = useTheme();
  const { groups, pairs } = guideData();
  // 내 약통과 겹치는 조합은 약통이 바뀔 때만 다시 찾는다.
  const conflicts = useMemo(() => {
    const meds = mine.map(({ pillId, name }) => ({ pillId, name }));
    return guideData().groups.map((g) => {
      const findings = conflictsWith(g, meds);
      // conflictsWith는 대표 약과 같은 약을 비교에서 빼므로, 이 계열의 약이 내 약통에 그대로 있으면 따로 알린다.
      const mentioned = new Set(findings.flatMap((f) => f.meds.map((m) => m.pillId)));
      const ids = new Set(g.products.map((p) => p.id));
      const same = meds.filter((m) => m.pillId && ids.has(m.pillId) && !mentioned.has(m.pillId));
      // 목록 속 복합제에 함께 든 성분이 내 약통과 겹치는지도 본다 (예: 졸리민정의 디펜히드라민).
      const combos = comboConflicts(g, meds, findings);
      return { findings, same, combos };
    });
  }, [mine]);

  return (
    <>
      <ThemedText themeColor="textSecondary" style={styles.intro}>
        효능에 두통이나 생리통이 적힌 일반의약품을 성분 계열별로 모았어요. 진통제 설명서에는 두 증상이 대개 함께 적혀
        있어 한곳에 모았고, 계열마다 효능에 적힌 증상을 표시했어요. 순서는 가나다순이며 권하는 순서가 아니에요.
      </ThemedText>

      <View style={[styles.toggleRow, { backgroundColor: theme.backgroundElement }]}>
        <ThemedText style={[styles.cardTitle, styles.flex]}>술 주의 문장 먼저 보기</ThemedText>
        <Toggle label="술 주의 문장 먼저 보기" value={drank} onChange={onDrank} />
      </View>
      {drank && (
        <Notice>
          술을 마신 날에는 진통제의 부작용(위장 출혈, 간 손상 등)이 커질 수 있어요. 계열마다 설명서의 술 관련 문장을
          먼저 보여 주고 약 목록은 접어 두었어요. 약을 먹기 전에 약사에게 먼저 물어보세요.
        </Notice>
      )}

      {groups.map((group, i) => (
        <GroupCard
          key={group.name}
          group={group}
          findings={conflicts[i].findings}
          same={conflicts[i].same}
          combos={conflicts[i].combos}
          drank={drank}
        />
      ))}

      {pairs.length > 0 && (
        <View style={[styles.card, { backgroundColor: theme.backgroundElement }]}>
          <ThemedText style={styles.cardTitle}>같이 먹으면 겹치는 조합</ThemedText>
          {pairs.map((line) => (
            <View key={line.text} style={styles.pairRow}>
              <View style={[styles.dot, { backgroundColor: line.danger ? theme.danger : theme.caution }]} />
              <ThemedText style={[styles.body, styles.flex]}>{line.text}</ThemedText>
            </View>
          ))}
        </View>
      )}
    </>
  );
}

/**
 * 계열끼리 함께 먹을 때의 주의 문장. 같은 효능군끼리 짝마다 문장을 만들면 비슷한 문장이 여러 줄 생기므로
 * 효능군 중복은 효능군마다 한 줄로 묶고, 중복 성분·병용금기는 짝마다 한 줄씩 둔다.
 */
function pairLines(findings: Finding[]): PairLine[] {
  const classes = new Map<string, string[]>();
  const lines: PairLine[] = [];
  for (const finding of findings) {
    if (finding.kind !== 'class') {
      lines.push({ text: describePair(finding), danger: finding.kind === 'taboo' });
      continue;
    }
    const names = classes.get(finding.group) ?? [];
    for (const med of finding.meds) if (!names.includes(med.name)) names.push(med.name);
    classes.set(finding.group, names);
  }
  const grouped = [...classes].map(([group, names]) => {
    const subject = names.length === 2 ? `${josa(names[0], '과', '와')} ${names[1]}` : names.join(', ');
    const all = names.length === 2 ? '둘 다' : '모두';
    const together = names.length === 2 ? '함께 먹으면' : '두 가지 이상을 함께 먹으면';
    const kind = group ? `${group} 계열이라` : '같은 효능군이라';
    return {
      text: `${josa(subject, '은', '는')} ${all} ${kind} ${together} 효과와 부작용이 겹칠 수 있어요.`,
      danger: false,
    };
  });
  // 병용금기를 맨 앞에 둔다.
  return [...lines.filter((l) => l.danger), ...grouped, ...lines.filter((l) => !l.danger)];
}

/** 계열 두 가지를 함께 먹을 때의 주의 문장 (효능군 중복은 pairLines에서 묶는다) */
function describePair(finding: Exclude<Finding, { kind: 'class' }>): string {
  const [a, b] = finding.meds.map((m) => m.name);
  switch (finding.kind) {
    case 'duplicate':
      return `${josa(a, '과', '와')} ${josa(b, '은', '는')} 같은 성분(${finding.ingredients.join(', ')})이 들어 있어 함께 먹으면 하루 최대 용량을 넘을 수 있어요.`;
    case 'taboo':
      return `${josa(a, '과', '와')} ${josa(b, '은', '는')} 식약처 병용금기 성분 조합이에요.`;
  }
}

/** 내 약통의 약과 이 계열(또는 목록 속 약 하나)이 겹칠 때의 주의 문장. targetId: 이 계열 쪽 약 */
function describeMine(finding: Finding, targetId: string): string {
  const names = finding.meds.filter((m) => m.pillId !== targetId).map((m) => shortName(m.name));
  const med = josa(names.join(', '), '과', '와');
  switch (finding.kind) {
    case 'duplicate':
      return `내 약통의 ${med} 성분(${finding.ingredients.join(', ')})이 겹쳐요`;
    case 'class':
      return finding.group
        ? `내 약통의 ${med} 같은 계열(${finding.group})이에요`
        : `내 약통의 ${med} 같은 효능군이에요`;
    case 'taboo':
      return `내 약통의 ${med} 병용금기 성분이에요`;
  }
}

/** 내 약통과 겹치는 점 한 줄 */
type MineLine = { text: string; danger: boolean };

/**
 * 목록 속 복합제의 겹침을 계열 카드에 한 줄씩 모은다. 같은 문장은 약 수로 묶는다.
 * 약이 하나면 약 이름을, 여럿이면 "다른 성분이 함께 든 약 N개"로 적는다 (목록이 접혀 있어도 보이게).
 */
function comboLines(group: GuideGroup, combos: Record<string, Finding[]>): MineLine[] {
  const byText = new Map<string, { ids: string[]; danger: boolean }>();
  for (const [id, findings] of Object.entries(combos)) {
    for (const finding of findings) {
      const text = describeMine(finding, id);
      const entry = byText.get(text) ?? { ids: [], danger: false };
      if (!entry.ids.includes(id)) entry.ids.push(id);
      entry.danger ||= finding.kind === 'taboo';
      byText.set(text, entry);
    }
  }
  const lines = [...byText].map(([text, { ids, danger }]) => {
    const pill = ids.length === 1 ? group.products.find((p) => p.id === ids[0]) : undefined;
    const subject = pill ? shortName(pill.name) : `다른 성분이 함께 든 약 ${ids.length}개`;
    return { text: `${josa(subject, '은', '는')} ${text}`, danger };
  });
  return [...lines.filter((l) => l.danger), ...lines.filter((l) => !l.danger)];
}

/** 목록 속 약 하나의 겹침 문장. 같은 문장(병용금기 성분 쌍이 여럿 등)은 한 번만, 병용금기 먼저. */
function rowLines(findings: Finding[], pillId: string): MineLine[] {
  const byText = new Map<string, boolean>();
  for (const f of findings) {
    const text = describeMine(f, pillId);
    byText.set(text, (byText.get(text) ?? false) || f.kind === 'taboo');
  }
  const lines = [...byText].map(([text, danger]) => ({ text, danger }));
  return [...lines.filter((l) => l.danger), ...lines.filter((l) => !l.danger)];
}

type NoteLine = { text: string; topics: Topic[] };

/**
 * 주제별 설명서 문장을 한 줄씩 모은다. 같은 문장이 여러 주제에 있으면 한 번만, 주제 꼬리표를 함께 단다.
 * 술을 마셨으면 술 문장을 맨 앞에 둔다.
 */
function noteLines(notes: GuideGroup['notes'], drank: boolean): NoteLine[] {
  const order: Topic[] = drank
    ? ['alcohol', 'stomach', 'liver', 'pregnancy']
    : ['stomach', 'liver', 'pregnancy', 'alcohol'];
  const lines = new Map<string, Topic[]>();
  for (const topic of order) {
    for (const text of notes[topic] ?? []) lines.set(text, [...(lines.get(text) ?? []), topic]);
  }
  return [...lines].map(([text, topics]) => ({ text, topics }));
}

function GroupCard({
  group,
  findings,
  same,
  combos,
  drank,
}: {
  group: GuideGroup;
  findings: Finding[];
  /** 내 약통에 있는 이 계열의 약 중 위 findings에 나오지 않은 약 (대표 약 자체 등) */
  same: CheckedMed[];
  /** 목록 속 복합제 id → 함께 든 성분 때문에 내 약통과 겹치는 조합 */
  combos: Record<string, Finding[]>;
  drank: boolean;
}) {
  const theme = useTheme();
  const [open, setOpen] = useState(false);
  // 술 주의 문장을 먼저 볼 때는 약 이름 목록을 접어 두고, 누르면 편다.
  const [listShown, setListShown] = useState(false);
  // 술 주의 문장 보기를 다시 켜면 앞서 펼쳐 둔 목록도 다시 접는다 (안내 문구와 맞게).
  const [prevDrank, setPrevDrank] = useState(drank);
  if (drank !== prevDrank) {
    setPrevDrank(drank);
    if (drank) {
      setListShown(false);
      setOpen(false);
    }
  }
  const comboCount = Object.keys(group.combos).length;
  const lines = noteLines(group.notes, drank);
  const noAlcohol = drank && !group.notes.alcohol?.length;
  const listVisible = !drank || listShown;
  const shown = open ? group.products : group.products.slice(0, FOLDED);
  const title = group.family ? `${group.name} 계열` : group.name;

  return (
    <View style={[styles.card, { backgroundColor: theme.backgroundElement }]}>
      <View style={styles.titleBlock}>
        <ThemedText style={styles.groupTitle}>{title}</ThemedText>
        <ThemedText themeColor="textSecondary" style={styles.small}>
          이 성분 약 {group.products.length}개{comboCount > 0 ? ` (다른 성분이 함께 든 약 ${comboCount}개)` : ''}
        </ThemedText>
        <View style={styles.tags}>
          {SYMPTOMS.filter((s) => group.counts[s] > 0).map((s) => (
            <Tag
              key={s}
              small
              label={
                group.counts[s] === group.products.length
                  ? `효능: ${SYMPTOM_LABEL[s]}`
                  : `효능: ${SYMPTOM_LABEL[s]} (${group.counts[s]}개)`
              }
              color={theme.accent}
              background={theme.accentSoft}
            />
          ))}
        </View>
      </View>

      {findings.map((finding, i) => {
        const danger = finding.kind === 'taboo';
        return (
          <View
            key={i}
            style={[styles.warning, { backgroundColor: danger ? theme.dangerSoft : theme.cautionSoft }]}
            accessibilityRole="alert">
            <ThemedText style={[styles.warningText, { color: danger ? theme.danger : theme.caution }]}>
              {describeMine(finding, group.representative.id)}
            </ThemedText>
          </View>
        );
      })}

      {same.map((med) => (
        <View
          key={medKey(med)}
          style={[styles.warning, { backgroundColor: theme.cautionSoft }]}
          accessibilityRole="alert">
          <ThemedText style={[styles.warningText, { color: theme.caution }]}>
            내 약통의 {shortName(med.name)}에도 이 성분이 들어 있어요
          </ThemedText>
        </View>
      ))}

      {comboLines(group, combos).map((line) => (
        <View
          key={line.text}
          style={[styles.warning, { backgroundColor: line.danger ? theme.dangerSoft : theme.cautionSoft }]}
          accessibilityRole="alert">
          <ThemedText style={[styles.warningText, { color: line.danger ? theme.danger : theme.caution }]}>
            {line.text}
          </ThemedText>
        </View>
      ))}

      {(lines.length > 0 || noAlcohol) && (
        <View style={styles.notes}>
          <ThemedText themeColor="textSecondary" style={styles.label}>
            설명서에 적힌 문장
          </ThemedText>
          {noAlcohol && (
            <View style={[styles.note, styles.noteHighlight, { backgroundColor: theme.background }]}>
              <ThemedText style={styles.body}>
                이 계열 설명서에는 술 관련 문장이 없어요. 술과 함께 먹어도 괜찮다는 뜻은 아니에요.
              </ThemedText>
            </View>
          )}
          {lines.map((line) => {
            const highlight = drank && line.topics.includes('alcohol');
            return (
              <View
                key={line.text}
                style={[styles.note, highlight && [styles.noteHighlight, { backgroundColor: theme.cautionSoft }]]}>
                <View style={styles.tags}>
                  {line.topics.map((topic) => (
                    <Tag
                      key={topic}
                      small
                      label={TOPIC_LABEL[topic]}
                      color={topic === 'alcohol' && drank ? theme.caution : theme.textSecondary}
                      background={topic === 'alcohol' && drank ? theme.backgroundElement : theme.background}
                    />
                  ))}
                </View>
                <ThemedText style={styles.body}>{line.text}</ThemedText>
              </View>
            );
          })}
        </View>
      )}

      {!listVisible ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`이 성분이 든 약 ${group.products.length}개 이름 보기`}
          onPress={() => setListShown(true)}
          hitSlop={8}
          style={({ pressed }) => [styles.more, { opacity: pressed ? 0.6 : 1 }]}>
          <ThemedText style={[styles.moreText, { color: theme.accent }]}>
            이 성분이 든 약 {group.products.length}개 이름 보기
          </ThemedText>
        </Pressable>
      ) : (
        <View style={styles.notes}>
          <ThemedText themeColor="textSecondary" style={styles.label}>
            이 성분이 든 약 · 이 성분만 든 약 먼저 · 이름순
          </ThemedText>
          <View style={[styles.list, { borderColor: theme.border }]}>
            {shown.map((pill, i) => {
              const others = group.combos[pill.id];
              const only = group.only[pill.id];
              const caption = [
                others ? `함께 든 성분: ${others.join(', ')}` : '',
                only ? `효능에 ${SYMPTOM_LABEL[only]}만 적힘` : '',
              ]
                .filter(Boolean)
                .join(' · ');
              return (
                <ListRow
                  key={pill.id}
                  first={i === 0}
                  title={shortName(pill.name)}
                  caption={caption || undefined}
                  warnings={rowLines(combos[pill.id] ?? [], pill.id)}
                  onPress={() => openPill(pill.id)}
                />
              );
            })}
          </View>
          {group.products.length > FOLDED && (
            <Pressable
              accessibilityRole="button"
              onPress={() => setOpen((v) => !v)}
              hitSlop={8}
              style={({ pressed }) => [styles.more, { opacity: pressed ? 0.6 : 1 }]}>
              <ThemedText style={[styles.moreText, { color: theme.accent }]}>
                {open ? '접기' : `약 ${group.products.length - FOLDED}개 더 보기`}
              </ThemedText>
            </Pressable>
          )}
          {drank && (
            <Pressable
              accessibilityRole="button"
              onPress={() => {
                setListShown(false);
                setOpen(false);
              }}
              hitSlop={8}
              style={({ pressed }) => [styles.more, { opacity: pressed ? 0.6 : 1 }]}>
              <ThemedText style={[styles.moreText, { color: theme.accent }]}>약 이름 목록 접기</ThemedText>
            </Pressable>
          )}
        </View>
      )}
    </View>
  );
}

/* ───────────── 공통 ───────────── */

function questionsFor(tab: Tab, drank: boolean): string[] {
  const mine = '지금 먹는 약(내 약통)과 같이 먹어도 될까요?';
  const alcohol = '오늘 술을 마셨는데 이 진통제를 먹어도 될까요?';
  switch (tab) {
    case 'alcohol':
      return ['지금 먹는 약(내 약통)이 있는데 술을 마셔도 될까요?', '술을 마셨는데 언제부터 약을 먹어도 될까요?'];
    case 'pain':
      return [...(drank ? [alcohol] : []), mine, '두통(생리통)이 자주 있는데 어떤 성분이 맞을까요?'];
  }
}

function AskPharmacist({ tab, drank }: { tab: Tab; drank: boolean }) {
  const theme = useTheme();
  return (
    <View style={[styles.card, { backgroundColor: theme.accentSoft }]}>
      <ThemedText style={[styles.cardTitle, { color: theme.accent }]}>약사에게 이렇게 물어보세요</ThemedText>
      <Bullets lines={questionsFor(tab, drank).map((q) => `“${q}”`)} />
      <ThemedText themeColor="textSecondary" style={styles.small}>
        약국에서 알록의 내 약통 화면을 보여 주면 지금 먹는 약을 함께 확인할 수 있어요.
      </ThemedText>
      {/* 약을 사러 가는 길이 아니라 약사에게 물어보러 가는 길로 읽히게 적는다. */}
      <Button label="약사에게 물어볼 약국 찾기" onPress={openPharmacies} style={styles.pharmacyButton} />
    </View>
  );
}

function Bullets({ lines }: { lines: string[] }) {
  const theme = useTheme();
  return (
    <View style={styles.bullets}>
      {lines.map((line) => (
        <View key={line} style={styles.bulletRow}>
          <View style={[styles.bullet, { backgroundColor: theme.textSecondary }]} />
          <ThemedText style={[styles.body, styles.flex]}>{line}</ThemedText>
        </View>
      ))}
    </View>
  );
}

function Tag({
  label,
  color,
  background,
  small,
}: {
  label: string;
  color: string;
  background: string;
  small?: boolean;
}) {
  return (
    <View style={[styles.tag, small && styles.tagSmall, { backgroundColor: background }]}>
      <ThemedText style={[styles.tagText, small && styles.tagTextSmall, { color }]}>{label}</ThemedText>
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
  flex: {
    flex: 1,
  },
  flexShrink: {
    flexShrink: 1,
  },
  chips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  intro: {
    paddingHorizontal: 4,
    fontSize: 14,
    lineHeight: 21,
  },
  sectionTitle: {
    paddingHorizontal: 4,
    paddingTop: 4,
    fontSize: 15,
    lineHeight: 21,
    fontWeight: 700,
  },
  card: {
    padding: 16,
    borderRadius: 24,
    gap: 8,
  },
  cardTitle: {
    fontSize: 15,
    lineHeight: 21,
    fontWeight: 700,
  },
  groupTitle: {
    fontSize: 17,
    lineHeight: 24,
    fontWeight: 700,
  },
  titleBlock: {
    gap: 2,
  },
  body: {
    fontSize: 14,
    lineHeight: 21,
  },
  small: {
    fontSize: 12.5,
    lineHeight: 18,
  },
  label: {
    fontSize: 12.5,
    lineHeight: 18,
    fontWeight: 700,
  },
  buttons: {
    gap: 8,
    paddingTop: 4,
  },
  nameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  bullets: {
    gap: 6,
  },
  bulletRow: {
    flexDirection: 'row',
    gap: 8,
  },
  bullet: {
    width: 4,
    height: 4,
    borderRadius: 2,
    marginTop: 9,
  },
  list: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  row: {
    minHeight: 48,
    paddingVertical: 8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  rowTitle: {
    fontSize: 14,
    lineHeight: 20,
    fontWeight: 600,
  },
  rowWarning: {
    fontWeight: 700,
  },
  shortcut: {
    minHeight: 72,
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderRadius: 24,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  toggleRow: {
    minHeight: 56,
    paddingHorizontal: 16,
    borderRadius: 20,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  warning: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 12,
  },
  warningText: {
    fontSize: 13.5,
    lineHeight: 19,
    fontWeight: 700,
  },
  notes: {
    gap: 8,
    paddingTop: 4,
  },
  note: {
    gap: 4,
  },
  noteHighlight: {
    padding: 10,
    borderRadius: 12,
  },
  tags: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 4,
  },
  // 높이 대신 최소 높이: 기본 글자 크기에서는 26·20 그대로, 글자를 키우면 늘어난다.
  tag: {
    alignSelf: 'flex-start',
    minHeight: 26,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 8,
    justifyContent: 'center',
  },
  tagSmall: {
    minHeight: 20,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
  },
  tagText: {
    fontSize: 12.5,
    lineHeight: 17,
    fontWeight: 700,
  },
  tagTextSmall: {
    fontSize: 11,
    lineHeight: 15,
  },
  more: {
    alignSelf: 'flex-start',
    paddingVertical: 4,
  },
  moreText: {
    fontSize: 13.5,
    lineHeight: 19,
    fontWeight: 700,
  },
  pairRow: {
    flexDirection: 'row',
    gap: 8,
  },
  dot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    marginTop: 8,
  },
  pharmacyButton: {
    marginTop: 4,
  },
  source: {
    paddingTop: 4,
    textAlign: 'center',
  },
  disclaimer: {
    fontSize: 11.5,
    lineHeight: 17,
    textAlign: 'center',
  },
});
