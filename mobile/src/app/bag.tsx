import * as ImagePicker from 'expo-image-picker';
import { router, usePreventRemove } from 'expo-router';
import { useRef, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { recognizeText, textRecognitionAvailable } from '../../modules/text-recognizer';
import { Button } from '@/components/button';
import { applyDosage, DosageSheet, MedEditor } from '@/components/med-editor';
import { Notice } from '@/components/notice';
import { ThemedText } from '@/components/themed-text';
import { MaxContentWidth } from '@/constants/theme';
import { pills } from '@/data/pills';
import { useTheme } from '@/hooks/use-theme';
import { buildIndex, describeDosage, joinRows, parseBag, type PillIndex } from '@/lib/bag-parser';
import { addGroup, cabinet, newId, shortName, type Med, type MedGroup } from '@/lib/cabinet';
import { cameraAllowed, launchPicker, showMessage } from '@/lib/photo';

type Phase = 'pick' | 'reading' | 'review';
type Row = Med & { checked: boolean };

let index: PillIndex | null = null;
function pillIndex() {
  index ??= buildIndex(pills);
  return index;
}

/** 시안의 약봉투 그림: 파란 제목 줄과 회색 글줄. */
function BagIllustration() {
  const theme = useTheme();
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[styles.illoBox, { backgroundColor: theme.background }]}>
      <View style={[styles.bag, { borderColor: theme.border, backgroundColor: theme.backgroundElement }]}>
        <View style={[styles.bagLine, { width: 16, height: 5, backgroundColor: theme.accent }]} />
        {[undefined, undefined, 18, undefined].map((width, i) => (
          <View key={i} style={[styles.bagLine, { width, backgroundColor: theme.border }]} />
        ))}
      </View>
    </View>
  );
}

function Checkbox({ checked }: { checked: boolean }) {
  const theme = useTheme();
  return (
    <View
      style={[
        styles.checkbox,
        checked
          ? { backgroundColor: theme.accentFill, borderColor: theme.accentFill }
          : { borderColor: theme.textSecondary },
      ]}>
      {checked && <ThemedText style={[styles.checkMark, { color: theme.onAccent }]}>✓</ThemedText>}
    </View>
  );
}

export default function BagScreen() {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const [phase, setPhase] = useState<Phase>('pick');
  const [rows, setRows] = useState<Row[]>([]);
  const [foundCount, setFoundCount] = useState(0);
  const [editing, setEditing] = useState<Row | 'new' | null>(null);
  const [bulk, setBulk] = useState(false);
  const [saving, setSaving] = useState(false);
  // 두 번 빨리 눌러도 한 번만 저장한다 (화면이 다시 그려지기 전에 눌린 것까지 막는다).
  const savingNow = useRef(false);

  const read = async (uri: string) => {
    setPhase('reading');
    try {
      const boxes = await recognizeText(uri);
      const found = parseBag(joinRows(boxes), pillIndex());
      // 함량이 다를 수 있는 약은 확인하고 고르도록 체크를 꺼 둔다.
      setRows(found.map((m) => ({ ...m, id: newId(), checked: !m.uncertain })));
      setFoundCount(found.length);
    } catch {
      setRows([]);
      setFoundCount(0);
      showMessage('사진을 읽지 못했어요', '다시 찍거나 약을 직접 추가해 주세요.');
    }
    setPhase('review');
  };

  const pick = async (from: 'camera' | 'library') => {
    const options: ImagePicker.ImagePickerOptions = { mediaTypes: 'images', quality: 1 };
    if (from === 'camera' && !(await cameraAllowed('약봉투를 찍을'))) return;
    const uri = await launchPicker(from, options);
    if (uri) read(uri);
  };

  const startManual = () => {
    setRows([]);
    setFoundCount(0);
    setPhase('review');
    setEditing('new');
  };

  const saveEdit = (med: Med) => {
    if (editing === 'new') setRows((r) => [...r, { ...med, id: newId(), checked: true }]);
    // 고쳐 저장하면 확인한 것으로 보고 함량 확인 표시를 지운다.
    else
      setRows((r) =>
        r.map((row) =>
          row.id === med.id ? { ...med, uncertain: undefined, checked: row.checked || !!row.uncertain } : row,
        ),
      );
    setEditing(null);
  };

  const checked = rows.filter((r) => r.checked);
  const anyUncertain = rows.some((r) => r.uncertain);

  // 검토 중인 목록이 있으면 뒤로 가기·밀어서 닫기 전에 묻는다. 등록한 뒤에는 묻지 않는다.
  // 나가기를 고르면 막기를 끄고(leaving) 원래 하려던 뒤로 가기를 다시 한다.
  const [leaving, setLeaving] = useState(false);
  const allowLeave = usePreventRemove(phase === 'review' && rows.length > 0 && !saving && !leaving, ({ repeat }) =>
    Alert.alert('등록하지 않고 나갈까요?', '지금 목록은 지워져요.', [
      { text: '취소', style: 'cancel' },
      {
        text: '나가기',
        style: 'destructive',
        onPress: () => {
          setLeaving(true);
          repeat();
        },
      },
    ]),
  );

  const register = async () => {
    if (savingNow.current || checked.length === 0) return;
    savingNow.current = true;
    setSaving(true);
    const meds = checked.map(({ checked: _, uncertain: __, ...med }) => med);
    let group: MedGroup | undefined;
    try {
      group = await addGroup(meds, foundCount > 0 ? 'bag' : 'manual');
    } catch (err) {
      // 묶음은 들어갔고 그 뒤(지난 알림 기록 등)에서 실패했으면 등록된 것으로 본다. 다시 눌러 두 번 들어가지 않게.
      group = cabinet.get().find((g) => g.meds.some((m) => m.id === meds[0].id));
      if (!group) {
        console.warn('내 약통에 등록하지 못했어요', err);
        showMessage('내 약통에 등록하지 못했어요', '잠시 뒤 다시 눌러 주세요.');
        savingNow.current = false;
        setSaving(false);
        return;
      }
    }
    // 내 약통으로 돌아간 뒤, 바로 복약 알림을 만들 수 있게 알림 화면을 연다.
    // 화면을 떠나므로 저장 중 표시는 풀지 않는다 (돌아오는 사이 다시 눌리지 않게).
    allowLeave();
    router.dismissTo('/cabinet');
    router.push({ pathname: '/reminder/[groupId]', params: { groupId: group.id } });
  };

  const confirmRetake = () =>
    rows.length === 0
      ? setPhase('pick')
      : Alert.alert('다시 찍을까요?', '지금 목록은 지워져요.', [
          { text: '취소', style: 'cancel' },
          { text: '다시 찍기', style: 'destructive', onPress: () => setPhase('pick') },
        ]);

  return (
    <View style={[styles.screen, { backgroundColor: theme.background }]}>
      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        contentContainerStyle={[styles.content, phase === 'review' && { paddingBottom: insets.bottom + 100 }]}>
        {phase === 'pick' && (
          <>
            <View style={[styles.card, styles.summary, { backgroundColor: theme.backgroundElement }]}>
              <BagIllustration />
              <View style={styles.summaryText}>
                <ThemedText style={styles.summaryTitle}>약봉투를 찍어 주세요</ThemedText>
                <ThemedText themeColor="textSecondary" style={styles.caption}>
                  약 이름과 먹는 법이 적힌 앞면 전체가 보이게 찍으면, 약을 찾아 내 약통에 정리해 드려요.
                </ThemedText>
              </View>
            </View>
            {textRecognitionAvailable ? (
              <View style={styles.actions}>
                <Button label="카메라로 찍기" onPress={() => pick('camera')} />
                <Button label="앨범에서 고르기" variant="secondary" onPress={() => pick('library')} />
                <Button label="사진 없이 직접 입력할게요" variant="plain" onPress={startManual} />
              </View>
            ) : (
              <>
                <Notice>이 버전에서는 사진 속 글자를 읽을 수 없어요. 약 이름을 검색해서 직접 추가해 주세요.</Notice>
                <Button label="약 직접 추가" onPress={startManual} />
              </>
            )}
          </>
        )}

        {phase === 'reading' && (
          <View style={[styles.card, styles.reading, { backgroundColor: theme.backgroundElement }]}>
            <ActivityIndicator color={theme.accent} />
            <ThemedText themeColor="textSecondary">약봉투를 읽는 중이에요</ThemedText>
          </View>
        )}

        {phase === 'review' && (
          <>
            <View style={[styles.card, styles.summary, { backgroundColor: theme.backgroundElement }]}>
              <BagIllustration />
              <View style={styles.summaryText}>
                <ThemedText style={styles.summaryTitle}>
                  {foundCount > 0
                    ? `약봉투에서 ${foundCount}개를 찾았어요`
                    : rows.length > 0
                      ? '직접 추가한 약'
                      : '약 이름을 찾지 못했어요'}
                </ThemedText>
                <ThemedText themeColor="textSecondary" style={styles.caption}>
                  {foundCount > 0
                    ? anyUncertain
                      ? '함량 확인이 필요한 약은 체크를 꺼 뒀어요. 약봉투와 같은지 보고 골라 주세요'
                      : '잘못 읽은 곳이 있으면 눌러서 고쳐 주세요'
                    : rows.length > 0
                      ? '등록할 약을 확인해 주세요'
                      : '다시 찍거나 약을 직접 추가해 주세요'}
                </ThemedText>
              </View>
            </View>

            {checked.length >= 2 && (
              <Pressable
                accessibilityRole="button"
                onPress={() => setBulk(true)}
                style={({ pressed }) => [
                  styles.card,
                  styles.bulk,
                  { backgroundColor: theme.accentSoft, opacity: pressed ? 0.7 : 1 },
                ]}>
                <View style={styles.rowText}>
                  <ThemedText style={[styles.rowName, { color: theme.accent }]}>먹는 법 한 번에 정하기</ThemedText>
                  <ThemedText themeColor="textSecondary" style={styles.caption}>
                    고른 약 {checked.length}개에 하루 횟수·때·일수를 똑같이 넣어요
                  </ThemedText>
                </View>
                <ThemedText style={[styles.editLabel, { color: theme.accent }]}>정하기</ThemedText>
              </Pressable>
            )}

            <View style={[styles.card, styles.list, { backgroundColor: theme.backgroundElement }]}>
              {rows.map((row) => (
                <View key={row.id} style={[styles.row, { borderColor: theme.border }]}>
                  <Pressable
                    accessibilityRole="checkbox"
                    accessibilityState={{ checked: row.checked }}
                    onPress={() => setRows((r) => r.map((x) => (x.id === row.id ? { ...x, checked: !x.checked } : x)))}
                    style={styles.rowMain}>
                    <Checkbox checked={row.checked} />
                    <View style={styles.rowText}>
                      <ThemedText style={styles.rowName}>{shortName(row.name)}</ThemedText>
                      {row.uncertain && (
                        <ThemedText style={[styles.caption, { color: theme.caution, fontWeight: 700 }]}>
                          함량 확인 필요 · 약봉투와 다르면 수정을 눌러 주세요
                        </ThemedText>
                      )}
                      <ThemedText themeColor="textSecondary" style={styles.caption}>
                        {describeDosage(row)}
                      </ThemedText>
                    </View>
                  </Pressable>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`${shortName(row.name)} 수정`}
                    onPress={() => setEditing(row)}
                    style={styles.editButton}>
                    <ThemedText style={[styles.editLabel, { color: theme.accent }]}>수정</ThemedText>
                  </Pressable>
                </View>
              ))}
              <Pressable accessibilityRole="button" onPress={() => setEditing('new')} style={styles.addRow}>
                <ThemedText style={[styles.addLabel, { color: theme.accent }]}>+ 약 직접 추가</ThemedText>
              </Pressable>
            </View>

            <View style={styles.footer}>
              <ThemedText themeColor="textSecondary" style={styles.caption}>
                사진은 저장하지 않아요. 읽은 내용만 내 약통에 저장해요.
              </ThemedText>
              {textRecognitionAvailable && (
                <Pressable accessibilityRole="button" onPress={confirmRetake} hitSlop={8}>
                  <ThemedText style={[styles.caption, { color: theme.accent, fontWeight: 700 }]}>다시 찍기</ThemedText>
                </Pressable>
              )}
            </View>
          </>
        )}
      </ScrollView>

      {phase === 'review' && (
        <View style={[styles.bottom, { paddingBottom: Math.max(insets.bottom, 16) }]}>
          <Button
            label={
              saving
                ? '등록하는 중이에요'
                : checked.length > 0
                  ? `내 약통에 등록 (${checked.length}개)`
                  : '내 약통에 등록'
            }
            disabled={checked.length === 0 || saving}
            onPress={register}
          />
        </View>
      )}

      <DosageSheet
        visible={bulk}
        count={checked.length}
        onClose={() => setBulk(false)}
        onApply={(patch) => {
          setRows((r) => r.map((row) => (row.checked ? applyDosage(row, patch) : row)));
          setBulk(false);
        }}
      />

      <MedEditor
        visible={editing !== null}
        med={editing === 'new' ? null : editing}
        onClose={() => setEditing(null)}
        onSave={saveEdit}
        onDelete={
          editing && editing !== 'new'
            ? () => {
                setRows((r) => r.filter((x) => x.id !== editing.id));
                setEditing(null);
              }
            : undefined
        }
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
  },
  content: {
    padding: 20,
    gap: 12,
    width: '100%',
    maxWidth: MaxContentWidth,
    alignSelf: 'center',
  },
  card: {
    borderRadius: 24,
  },
  summary: {
    padding: 16,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
  },
  summaryText: {
    flex: 1,
    gap: 2,
  },
  summaryTitle: {
    fontSize: 17,
    lineHeight: 24,
    fontWeight: 700,
    letterSpacing: -0.3,
  },
  caption: {
    fontSize: 12.5,
    lineHeight: 19,
    fontWeight: 500,
  },
  illoBox: {
    width: 64,
    height: 64,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  bag: {
    width: 38,
    height: 48,
    paddingVertical: 7,
    paddingHorizontal: 6,
    borderRadius: 5,
    borderWidth: 1,
    gap: 5,
  },
  bagLine: {
    height: 3,
    borderRadius: 2,
  },
  actions: {
    gap: 12,
  },
  reading: {
    padding: 32,
    alignItems: 'center',
    gap: 12,
  },
  list: {
    paddingLeft: 16,
    paddingRight: 8,
    paddingVertical: 4,
  },
  row: {
    minHeight: 68,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  rowMain: {
    flex: 1,
    minHeight: 68,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  rowText: {
    flex: 1,
    gap: 1,
  },
  rowName: {
    fontSize: 15,
    lineHeight: 21,
    fontWeight: 700,
  },
  checkbox: {
    width: 22,
    height: 22,
    borderRadius: 6,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkMark: {
    fontSize: 14,
    lineHeight: 16,
    fontWeight: 800,
  },
  editButton: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  editLabel: {
    fontSize: 13,
    fontWeight: 700,
  },
  bulk: {
    paddingVertical: 14,
    paddingHorizontal: 16,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  addRow: {
    minHeight: 52,
    justifyContent: 'center',
  },
  addLabel: {
    fontSize: 15,
    fontWeight: 700,
  },
  footer: {
    paddingHorizontal: 4,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 12,
  },
  bottom: {
    position: 'absolute',
    left: 20,
    right: 20,
    bottom: 0,
    maxWidth: MaxContentWidth,
    alignSelf: 'center',
  },
});
