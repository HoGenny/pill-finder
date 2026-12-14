import { router } from 'expo-router';
import { useState } from 'react';
import { Alert, Platform, Pressable, StyleSheet, View } from 'react-native';

import { Button } from '@/components/button';
import { Icon } from '@/components/icon';
import { applyDosage, DosageSheet } from '@/components/med-editor';
import { PillImage } from '@/components/pill-image';
import { TabScreen } from '@/components/tab-screen';
import { ThemedText } from '@/components/themed-text';
import { findPill } from '@/data/pills';
import { useTheme } from '@/hooks/use-theme';
import { describeDosage } from '@/lib/bag-parser';
import { cabinet, groupTitle, removeGroup, shortName, updateGroupMeds, useCabinet, type MedGroup } from '@/lib/cabinet';
import { rescheduleAll } from '@/lib/notifications';
import { isRecentRecall, recallsFor, useRecalls, wholeRecall } from '@/lib/recalls';
import { matchReminderToDosage, periodText, removeReminder, useReminders } from '@/lib/reminders';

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

/** 묶음 아래 복약 알림 줄: 알림이 있으면 시간, 없으면 만들기 */
function ReminderRow({ group }: { group: MedGroup }) {
  const theme = useTheme();
  const { reminders } = useReminders();
  const reminder = reminders.find((r) => r.groupId === group.id);
  const times = reminder?.slots.filter((s) => s.on).map((s) => s.time);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={reminder ? `복약 알림 ${times?.join(', ')} 바꾸기` : '복약 알림 만들기'}
      onPress={() => router.push({ pathname: '/reminder/[groupId]', params: { groupId: group.id } })}
      style={({ pressed }) => [
        styles.row,
        styles.reminderRow,
        { borderTopWidth: StyleSheet.hairlineWidth, borderColor: theme.border, opacity: pressed ? 0.6 : 1 },
      ]}>
      <View style={[styles.reminderIcon, { backgroundColor: theme.accentSoft }]}>
        <Icon name="clock" size={20} color={theme.accent} />
      </View>
      <View style={styles.rowText}>
        <ThemedText style={[styles.name, !reminder && { color: theme.accent }]}>
          {reminder ? `복약 알림 ${times?.join(' · ')}` : '복약 알림 만들기'}
        </ThemedText>
        <ThemedText themeColor="textSecondary" style={styles.caption}>
          {reminder ? `${reminder.basis} · ${periodText(reminder)}` : '먹을 시간마다 알려 드려요'}
        </ThemedText>
      </View>
      <Icon name="chevron" size={18} color={theme.textSecondary} strokeWidth={2} />
    </Pressable>
  );
}

export default function CabinetScreen() {
  const theme = useTheme();
  const groups = useCabinet();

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
