import { router } from 'expo-router';
import { useState } from 'react';
import { Alert, Platform, Pressable, StyleSheet, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';

import { Button } from '@/components/button';
import { Icon } from '@/components/icon';
import { applyDosage, DosageSheet } from '@/components/med-editor';
import { EnableNotificationsButton, useNotificationsOff } from '@/components/notifications-off';
import { PillImage } from '@/components/pill-image';
import { TabScreen } from '@/components/tab-screen';
import { ThemedText } from '@/components/themed-text';
import { useToday } from '@/components/today-card';
import { findPill } from '@/data/pills';
import { useTheme } from '@/hooks/use-theme';
import { describeDosage } from '@/lib/bag-parser';
import { cabinet, groupTitle, removeGroup, shortName, updateGroupMeds, useCabinet, type MedGroup } from '@/lib/cabinet';
import { checkAlcohol } from '@/lib/easy';
import { enableNotifications, rescheduleAll } from '@/lib/notifications';
import { isRecentRecall, recallsFor, useRecalls, wholeRecall } from '@/lib/recalls';
import { matchReminderToDosage, periodEnded, periodText, removeReminder, useReminders } from '@/lib/reminders';

async function remove(group: MedGroup) {
  await removeGroup(group.id);
  await removeReminder(group.id);
  await rescheduleAll();
}

function confirmRemove(group: MedGroup) {
  const title = groupTitle(group);
  if (Platform.OS === 'web') {
    if (window.confirm(`${title}을(를) 내 약통에서 지울까요?`)) remove(group);
    return;
  }
  Alert.alert('내 약통에서 지울까요?', `${title}의 약 ${group.meds.length}개가 지워져요.`, [
    { text: '취소', style: 'cancel' },
    { text: '지우기', style: 'destructive', onPress: () => remove(group) },
  ]);
}

function Group({ group }: { group: MedGroup }) {
  const theme = useTheme();
  const { recalls } = useRecalls();
  const [bulk, setBulk] = useState(false);
  return (
    <View style={styles.group}>
      <View style={styles.groupHeader}>
        <ThemedText themeColor="textSecondary" style={styles.groupTitle}>
          {groupTitle(group)}
        </ThemedText>
        {group.meds.length >= 2 && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`${groupTitle(group)} 먹는 법 한 번에 정하기`}
            onPress={() => setBulk(true)}
            hitSlop={10}>
            <ThemedText style={[styles.groupAction, { color: theme.accent }]}>먹는 법</ThemedText>
          </Pressable>
        )}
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
              disabled={!pill}
              onPress={() => pill && router.push({ pathname: '/pill/[id]', params: { id: pill.id } })}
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
          const updated = cabinet.get().find((g) => g.id === group.id);
          if (updated) await matchReminderToDosage(updated, patch);
          await rescheduleAll();
        }}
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
          style={({ pressed }) => [styles.addButton, { backgroundColor: theme.accent, opacity: pressed ? 0.8 : 1 }]}>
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
  checkButton: {
    height: 56,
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
    height: undefined,
    minHeight: 56,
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
