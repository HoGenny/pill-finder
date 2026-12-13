import { router } from 'expo-router';
import { Alert, Platform, Pressable, StyleSheet, View } from 'react-native';

import { Button } from '@/components/button';
import { Icon } from '@/components/icon';
import { PillImage } from '@/components/pill-image';
import { TabScreen } from '@/components/tab-screen';
import { ThemedText } from '@/components/themed-text';
import { findPill } from '@/data/pills';
import { useTheme } from '@/hooks/use-theme';
import { describeDosage } from '@/lib/bag-parser';
import { groupTitle, removeGroup, shortName, useCabinet, type MedGroup } from '@/lib/cabinet';

function confirmRemove(group: MedGroup) {
  const title = groupTitle(group);
  if (Platform.OS === 'web') {
    if (window.confirm(`${title}을(를) 내 약통에서 지울까요?`)) removeGroup(group.id);
    return;
  }
  Alert.alert('내 약통에서 지울까요?', `${title}의 약 ${group.meds.length}개가 지워져요.`, [
    { text: '취소', style: 'cancel' },
    { text: '지우기', style: 'destructive', onPress: () => removeGroup(group.id) },
  ]);
}

function Group({ group }: { group: MedGroup }) {
  const theme = useTheme();
  return (
    <View style={styles.group}>
      <View style={styles.groupHeader}>
        <ThemedText themeColor="textSecondary" style={styles.groupTitle}>
          {groupTitle(group)}
        </ThemedText>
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
                <ThemedText style={styles.name}>{shortName(med.name)}</ThemedText>
                <ThemedText themeColor="textSecondary" style={styles.caption}>
                  {describeDosage(med, false)}
                </ThemedText>
              </View>
              {pill && <Icon name="chevron" size={18} color={theme.textSecondary} strokeWidth={2} />}
            </Pressable>
          );
        })}
      </View>
    </View>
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
        groups.map((group) => <Group key={group.id} group={group} />)
      )}
    </TabScreen>
  );
}

const styles = StyleSheet.create({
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
  groupHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 4,
    paddingTop: 8,
  },
  groupTitle: {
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
