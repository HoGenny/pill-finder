import { router } from 'expo-router';
import { useState } from 'react';
import { Alert, Platform, Pressable, StyleSheet, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';

import { Button } from '@/components/button';
import { Icon } from '@/components/icon';
import { applyDosage, DosageSheet, MedEditor } from '@/components/med-editor';
import { EnableNotificationsButton, useNotificationsOff } from '@/components/notifications-off';
import { PillImage } from '@/components/pill-image';
import { TabScreen } from '@/components/tab-screen';
import { ThemedText } from '@/components/themed-text';
import { useToday } from '@/components/today-card';
import { findPill } from '@/data/pills';
import { useTheme } from '@/hooks/use-theme';
import { describeDosage } from '@/lib/bag-parser';
import {
  cabinet,
  groupDays,
  groupTitle,
  removeGroup,
  shortName,
  updateGroupMeds,
  useCabinet,
  type Med,
  type MedGroup,
} from '@/lib/cabinet';
import { checkAlcohol } from '@/lib/easy';
import { enableNotifications, rescheduleAll } from '@/lib/notifications';
import { isRecentRecall, recallsFor, useRecalls, wholeRecall } from '@/lib/recalls';
import {
  hasReminder,
  matchReminderToDosage,
  periodEnded,
  periodText,
  removeReminder,
  restartReminderPeriod,
  useReminders,
  type PeriodQuestion,
} from '@/lib/reminders';
import { formatDay } from '@/lib/store';

async function remove(group: MedGroup) {
  await removeGroup(group.id);
  await removeReminder(group.id);
  await rescheduleAll();
}

/** 확인을 받고 진행한다. 웹에는 버튼을 고르는 알림 창이 없어 브라우저 확인 창을 쓴다. */
function confirm(title: string, message: string, ok: string, onOk: () => void, cancel = '취소', destructive = false) {
  if (Platform.OS === 'web') {
    if (window.confirm(`${title}\n${message}`)) onOk();
    return;
  }
  Alert.alert(title, message, [
    { text: cancel, style: 'cancel' },
    { text: ok, style: destructive ? 'destructive' : 'default', onPress: onOk },
  ]);
}

/** 묶음을 지울지 묻는다. 알림 설정이 있으면 함께 지워진다고 알린다. */
function confirmRemove(group: MedGroup, onRemoved?: () => void) {
  const count = group.meds.length;
  const title =
    group.source === 'bag' ? '이 약봉투를 지울까요?' : count > 1 ? '이 약들을 지울까요?' : '이 약을 지울까요?';
  const message = hasReminder(group.id) ? `약 ${count}개와 복약 알림이 함께 지워져요.` : `약 ${count}개가 지워져요.`;
  confirm(
    title,
    message,
    '지우기',
    () => {
      onRemoved?.();
      remove(group).catch((error) => console.warn('묶음 지우기 실패', error));
    },
    '취소',
    true,
  );
}

/** 묶음에서 가장 많이 먹는 약의 하루 횟수 (알림의 켜는 때를 정하는 값) */
const maxPerDay = (group: MedGroup) => Math.max(0, ...group.meds.map((m) => m.perDay ?? 0));
const firstTiming = (group: MedGroup) => group.meds.find((m) => m.timing)?.timing;

/** 약 하나를 고치거나 뺀 뒤, 묶음 전체로 보아 알림에 쓰는 값(하루 횟수·때·며칠 치)이 바뀐 것만 고른다. */
function dosageChange(before: MedGroup, after: MedGroup) {
  const changed: { perDay?: number; timing?: string; days?: number } = {};
  if (maxPerDay(after) !== maxPerDay(before) && maxPerDay(after) > 0) changed.perDay = maxPerDay(after);
  const timing = firstTiming(after);
  if (timing && timing !== firstTiming(before)) changed.timing = timing;
  const days = groupDays(after);
  if (days && days !== groupDays(before)) changed.days = days;
  return changed;
}

/** 며칠 치를 바꾼 뒤 알림 기간을 오늘부터 다시 셀지 묻는다. 고르지 않으면 지금 기간 그대로다. */
function askPeriod(groupId: string, question: PeriodQuestion) {
  const restart = () =>
    restartReminderPeriod(groupId, question.days)
      .then(rescheduleAll)
      .catch((error) => console.warn('알림 기간 바꾸기 실패', error));
  if (question.kind === 'ongoing') {
    confirm(
      '알림 기간도 바꿀까요?',
      `지금은 '계속 먹어요'로 알리고 있어요. 오늘부터 ${question.days}일 동안만 알릴까요?`,
      `오늘부터 ${question.days}일`,
      restart,
      '계속 알리기',
    );
  } else {
    confirm(
      '알림 기간이 이미 지났어요',
      `처음 알림을 시작한 날부터 ${question.days}일이면 ${formatDay(question.end)}에 끝나요. 오늘부터 ${question.days}일 동안 알릴까요?`,
      `오늘부터 ${question.days}일`,
      restart,
      '그대로 두기',
    );
  }
}

/** 약을 바꾼 뒤 알림을 맞추고 다시 예약한다. 기간을 다시 정할지 물어야 하면 묻는다. */
async function syncReminder(groupId: string, changed: { perDay?: number; timing?: string; days?: number }) {
  const updated = cabinet.get().find((g) => g.id === groupId);
  const question = updated ? await matchReminderToDosage(updated, changed) : null;
  await rescheduleAll();
  if (question) askPeriod(groupId, question);
}

function Group({ group }: { group: MedGroup }) {
  const theme = useTheme();
  const { recalls } = useRecalls();
  const [bulk, setBulk] = useState(false);
  // 고치는 중인 약 (약 하나의 이름·먹는 법을 고치거나 뺀다)
  const [editing, setEditing] = useState<Med | null>(null);

  const saveMed = async (edited: Med) => {
    setEditing(null);
    const before = cabinet.get().find((g) => g.id === group.id);
    if (!before) return;
    await updateGroupMeds(group.id, (meds) => meds.map((m) => (m.id === edited.id ? { ...edited, id: m.id } : m)));
    const after = cabinet.get().find((g) => g.id === group.id);
    if (after) await syncReminder(group.id, dosageChange(before, after));
  };

  const removeMed = (med: Med) => {
    // 마지막 하나를 빼면 묶음이 비므로 묶음을 지울지 묻는다.
    if (group.meds.length <= 1) {
      confirmRemove(group, () => setEditing(null));
      return;
    }
    confirm(
      '이 약을 뺄까요?',
      `${shortName(med.name)}만 빠지고 나머지 약은 그대로예요.`,
      '빼기',
      () => {
        setEditing(null);
        const before = cabinet.get().find((g) => g.id === group.id);
        if (!before) return;
        updateGroupMeds(group.id, (meds) => meds.filter((m) => m.id !== med.id))
          .then(() => {
            const after = cabinet.get().find((g) => g.id === group.id);
            return after ? syncReminder(group.id, dosageChange(before, after)) : undefined;
          })
          .catch((error) => console.warn('약 빼기 실패', error));
      },
      '취소',
      true,
    );
  };

  return (
    <View style={styles.group}>
      <View style={styles.groupHeader}>
        <ThemedText themeColor="textSecondary" style={styles.groupTitle}>
          {groupTitle(group)}
        </ThemedText>
        {/* 약이 하나여도 먹는 법(하루 횟수·때·며칠 치)을 고칠 수 있게 늘 보인다. */}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={
            group.meds.length > 1
              ? `${groupTitle(group)} 먹는 법 한 번에 정하기`
              : `${groupTitle(group)} 먹는 법 정하기`
          }
          onPress={() => setBulk(true)}
          hitSlop={10}>
          <ThemedText style={[styles.groupAction, { color: theme.accent }]}>먹는 법</ThemedText>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${groupTitle(group)} 지우기`}
          onPress={() => confirmRemove(group)}
          hitSlop={10}>
          <ThemedText themeColor="textSecondary" style={styles.groupAction}>
            지우기
          </ThemedText>
        </Pressable>
      </View>
      <View style={[styles.card, { backgroundColor: theme.backgroundElement }]}>
        {group.meds.map((med, i) => {
          const pill = med.pillId ? findPill(med.pillId) : undefined;
          // 알림 탭과 같은 기준: 최근 2년 회수만, 특정 제조번호만이면 "회수 확인"
          const medRecalls = recallsFor(med.pillId, med.name, recalls).filter((r) => isRecentRecall(r));
          const recallTag = medRecalls.length === 0 ? null : medRecalls.some(wholeRecall) ? '회수 대상' : '회수 확인';
          return (
            <Pressable
              key={med.id}
              accessibilityRole="button"
              accessibilityHint={
                pill ? '길게 누르면 약 정보를 고치거나 뺄 수 있어요' : '약 정보를 고치거나 뺄 수 있어요'
              }
              accessibilityActions={[{ name: 'edit', label: '약 정보 고치기' }]}
              onAccessibilityAction={(e) => {
                if (e.nativeEvent.actionName === 'edit') setEditing(med);
              }}
              // 약 정보와 이어진 약은 눌러서 상세로, 길게 눌러 고친다. 이어지지 않은 약은 눌러서 바로 고친다.
              onPress={() =>
                pill ? router.push({ pathname: '/pill/[id]', params: { id: pill.id } }) : setEditing(med)
              }
              onLongPress={() => setEditing(med)}
              style={({ pressed }) => [
                styles.row,
                i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderColor: theme.border },
                { opacity: pressed ? 0.6 : 1 },
              ]}>
              <PillImage
                uri={pill?.imageUrl}
                fit="cover"
                placeholderSize={18}
                style={[styles.thumb, { backgroundColor: theme.background }]}
              />
              <View style={styles.rowText}>
                <View style={styles.nameLine}>
                  <ThemedText style={styles.name}>{shortName(med.name)}</ThemedText>
                  {recallTag && (
                    <View
                      style={[
                        styles.recallTag,
                        { backgroundColor: recallTag === '회수 대상' ? theme.dangerSoft : theme.cautionSoft },
                      ]}>
                      <ThemedText
                        style={[
                          styles.recallTagText,
                          { color: recallTag === '회수 대상' ? theme.danger : theme.caution },
                        ]}>
                        {recallTag}
                      </ThemedText>
                    </View>
                  )}
                </View>
                <ThemedText themeColor="textSecondary" style={styles.caption}>
                  {describeDosage(med, false)}
                </ThemedText>
              </View>
              {pill && <Icon name="chevron" size={18} color={theme.textSecondary} strokeWidth={2} />}
            </Pressable>
          );
        })}
        <ReminderRow group={group} />
      </View>
      <DosageSheet
        visible={bulk}
        count={group.meds.length}
        onClose={() => setBulk(false)}
        onApply={async (patch) => {
          setBulk(false);
          await updateGroupMeds(group.id, (meds) => meds.map((med) => applyDosage(med, patch)));
          await syncReminder(group.id, patch);
        }}
      />
      <MedEditor
        visible={editing !== null}
        med={editing}
        onClose={() => setEditing(null)}
        onSave={(med) => {
          saveMed(med).catch((error) => console.warn('약 고치기 실패', error));
        }}
        onDelete={editing ? () => removeMed(editing) : undefined}
      />
    </View>
  );
}

/** 내 약통 약 중 설명서에 술 관련 문장이 있는 약의 수 (같은 약은 한 번만) */
function alcoholNoteCount(groups: MedGroup[]): number {
  const meds = groups.flatMap((group) => group.meds.map(({ pillId, name }) => ({ pillId, name })));
  return checkAlcohol(meds).filter((check) => check.status === 'notes').length;
}

/** 술잔 아이콘. Icon과 같은 24×24 선 아이콘 */
function GlassIcon({ color }: { color: string }) {
  const stroke = { stroke: color, strokeWidth: 1.8, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const };
  return (
    <Svg width={22} height={22} viewBox="0 0 24 24" fill="none" accessible={false}>
      <Path {...stroke} d="M7 4h10l-1.2 14.2a2 2 0 0 1-2 1.8h-3.6a2 2 0 0 1-2-1.8z" />
      <Path {...stroke} d="M7.5 9h9" />
    </Svg>
  );
}

/**
 * 묶음 아래 복약 알림 줄: 알림이 있으면 시간, 없으면 만들기.
 * 기간이 끝났으면 "기간 끝남", 알림 권한이 없으면 "알림이 꺼져 있어요"와 켜기 버튼을 보여 준다.
 */
function ReminderRow({ group }: { group: MedGroup }) {
  const theme = useTheme();
  const { reminders } = useReminders();
  const [today] = useToday();
  const notificationsOff = useNotificationsOff();
  const reminder = reminders.find((r) => r.groupId === group.id);
  const times = reminder?.slots.filter((s) => s.on).map((s) => s.time) ?? [];
  const ended = !!reminder && periodEnded(reminder, today);
  // 울릴 알림이 있는데 권한이 없을 때만 알린다.
  const off = !!reminder && !ended && times.length > 0 && notificationsOff;
  const caption = !reminder
    ? '먹을 시간마다 알려 드려요'
    : ended
      ? `기간 끝남 · ${periodText(reminder)}`
      : off
        ? '알림이 꺼져 있어요'
        : `${reminder.basis} · ${periodText(reminder)}`;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={reminder ? `복약 알림 ${times.join(', ')}, ${caption}, 바꾸기` : '복약 알림 만들기'}
      // 줄 전체가 버튼이라 보이스오버는 안의 "알림 켜기"에 닿지 못한다. 같은 일을 줄의 동작으로도 둔다.
      accessibilityActions={off ? [{ name: 'enable', label: '알림 켜기' }] : undefined}
      onAccessibilityAction={(e) => {
        if (e.nativeEvent.actionName === 'enable') enableNotifications();
      }}
      onPress={() => router.push({ pathname: '/reminder/[groupId]', params: { groupId: group.id } })}
      style={({ pressed }) => [
        styles.row,
        styles.reminderRow,
        { borderTopWidth: StyleSheet.hairlineWidth, borderColor: theme.border, opacity: pressed ? 0.6 : 1 },
      ]}>
      <View style={[styles.reminderIcon, { backgroundColor: off ? theme.cautionSoft : theme.accentSoft }]}>
        <Icon name="clock" size={20} color={off ? theme.caution : theme.accent} />
      </View>
      <View style={styles.rowText}>
        <ThemedText style={[styles.name, !reminder && { color: theme.accent }]}>
          {reminder ? `복약 알림 ${times.join(' · ')}` : '복약 알림 만들기'}
        </ThemedText>
        <ThemedText
          themeColor="textSecondary"
          style={[styles.caption, (ended || off) && { color: theme.caution, fontWeight: 700 }]}>
          {caption}
        </ThemedText>
      </View>
      {off ? (
        <EnableNotificationsButton />
      ) : (
        <Icon name="chevron" size={18} color={theme.textSecondary} strokeWidth={2} />
      )}
    </Pressable>
  );
}

export default function CabinetScreen() {
  const theme = useTheme();
  const groups = useCabinet();
  const alcoholCount = alcoholNoteCount(groups);

  return (
    <TabScreen
      title="내 약통"
      action={
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="약 추가"
          onPress={() => router.push('/bag')}
          style={({ pressed }) => [
            styles.addButton,
            { backgroundColor: theme.accentFill, opacity: pressed ? 0.8 : 1 },
          ]}>
          <ThemedText style={[styles.plus, { color: theme.onAccent }]}>+</ThemedText>
        </Pressable>
      }>
      {groups.length === 0 ? (
        <View style={[styles.card, styles.empty, { backgroundColor: theme.backgroundElement }]}>
          <View style={[styles.emptyIcon, { backgroundColor: theme.accentSoft }]}>
            <Icon name="cabinet" size={26} color={theme.accent} />
          </View>
          <ThemedText style={styles.emptyTitle}>아직 등록한 약이 없어요</ThemedText>
          <ThemedText themeColor="textSecondary" style={styles.emptyText}>
            약봉투를 찍으면 약 이름과 먹는 법을 읽어서 여기에 정리해 드려요.
          </ThemedText>
          <Button label="약봉투 찍어 등록" onPress={() => router.push('/bag')} style={styles.emptyButton} />
        </View>
      ) : (
        <>
          <Pressable
            accessibilityRole="button"
            onPress={() => router.push('/interaction')}
            style={({ pressed }) => [
              styles.checkButton,
              { backgroundColor: theme.accentSoft, opacity: pressed ? 0.7 : 1 },
            ]}>
            <Icon name="shield" color={theme.accent} />
            <ThemedText style={[styles.checkLabel, { color: theme.accent }]}>같이 먹어도 될까? 확인하기</ThemedText>
            <Icon name="chevron" size={18} color={theme.accent} strokeWidth={2} />
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={
              alcoholCount > 0
                ? `술 마셨을 때 확인하기, 설명서에 술 주의가 있는 약 ${alcoholCount}개`
                : '술 마셨을 때 확인하기'
            }
            onPress={() => router.push({ pathname: '/guide', params: { tab: 'alcohol' } })}
            style={({ pressed }) => [
              styles.checkButton,
              styles.checkButtonTall,
              { backgroundColor: theme.accentSoft, opacity: pressed ? 0.7 : 1 },
            ]}>
            <GlassIcon color={theme.accent} />
            <View style={styles.checkText}>
              <ThemedText style={[styles.checkTitle, { color: theme.accent }]}>술 마셨을 때 확인하기</ThemedText>
              {alcoholCount > 0 && (
                <ThemedText style={[styles.checkSub, { color: theme.caution }]}>
                  설명서에 술 주의가 있는 약 {alcoholCount}개
                </ThemedText>
              )}
            </View>
            <Icon name="chevron" size={18} color={theme.accent} strokeWidth={2} />
          </Pressable>
          {groups.map((group) => (
            <Group key={group.id} group={group} />
          ))}
        </>
      )}
    </TabScreen>
  );
}

const styles = StyleSheet.create({
  nameLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  recallTag: {
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: 6,
  },
  recallTagText: {
    fontSize: 11.5,
    lineHeight: 17,
    fontWeight: 700,
  },
  addButton: {
    width: 44,
    height: 44,
    marginRight: -4,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
  plus: {
    fontSize: 26,
    lineHeight: 30,
    fontWeight: 500,
  },
  card: {
    borderRadius: 24,
  },
  empty: {
    padding: 20,
    gap: 10,
    alignItems: 'flex-start',
  },
  emptyIcon: {
    width: 48,
    height: 48,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyTitle: {
    fontSize: 17,
    lineHeight: 24,
    fontWeight: 700,
  },
  emptyText: {
    fontSize: 14,
    lineHeight: 21,
  },
  emptyButton: {
    alignSelf: 'stretch',
    marginTop: 4,
  },
  group: {
    gap: 8,
  },
  // 글자를 키우면 문구가 두 줄이 되어도 넘치지 않게 높이를 고정하지 않아요 (기본 크기에서는 56 그대로)
  checkButton: {
    minHeight: 56,
    paddingVertical: 8,
    paddingHorizontal: 16,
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
  // 제목·부제 두 줄이 쌓이는 배너: 글자를 키워도 잘리지 않게 높이를 고정하지 않아요
  checkButtonTall: {
    paddingVertical: 10,
  },
  checkText: {
    flex: 1,
  },
  // 부제가 붙는 배너의 제목: 세로로 쌓이므로 flex 없이 글자 높이만큼
  checkTitle: {
    fontSize: 15,
    lineHeight: 21,
    fontWeight: 700,
  },
  checkSub: {
    fontSize: 12.5,
    lineHeight: 18,
    fontWeight: 500,
  },
  groupHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 16,
    paddingHorizontal: 4,
    paddingTop: 8,
  },
  groupTitle: {
    flex: 1,
    fontSize: 13,
    lineHeight: 18,
    fontWeight: 700,
  },
  groupAction: {
    fontSize: 13,
    lineHeight: 18,
    fontWeight: 500,
  },
  row: {
    minHeight: 72,
    paddingHorizontal: 14,
    paddingVertical: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  reminderRow: {
    minHeight: 64,
  },
  reminderIcon: {
    width: 44,
    height: 44,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  thumb: {
    width: 44,
    height: 44,
    borderRadius: 14,
  },
  rowText: {
    flex: 1,
    gap: 1,
  },
  name: {
    fontSize: 15,
    lineHeight: 21,
    fontWeight: 700,
  },
  caption: {
    fontSize: 12.5,
    lineHeight: 18,
    fontWeight: 500,
  },
});
