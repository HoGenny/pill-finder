import { Linking, Pressable, StyleSheet, View } from 'react-native';
import { router } from 'expo-router';

import { Icon, type IconName } from '@/components/icon';
import { TabScreen } from '@/components/tab-screen';
import { ThemedText } from '@/components/themed-text';
import { TodayCard, useToday } from '@/components/today-card';
import { Toggle } from '@/components/toggle';
import { useTheme } from '@/hooks/use-theme';
import { useCabinet } from '@/lib/cabinet';
import { useHistory, type HistoryItem } from '@/lib/history';
import { rescheduleAll } from '@/lib/notifications';
import {
  lotsText,
  RECALL_CHECK_NAME,
  RECALL_CHECK_URL,
  RECALL_SOURCE,
  recallFreshness,
  recallMatches,
  useRecalls,
  wholeRecall,
} from '@/lib/recalls';
import { hasLiveReminder, setShowMedNames, useReminderPrefs, useReminders } from '@/lib/reminders';
import { dayKey } from '@/lib/store';

const ICONS: Record<HistoryItem['kind'], IconName> = {
  registered: 'receipt',
  reminder: 'clock',
  taken: 'check',
  notified: 'bell',
  recall: 'shield',
};

/** "오늘 08:00", "어제 21:10", "12월 11일 08:00" */
function when(iso: string): string {
  const date = new Date(iso);
  const time = `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
  const today = new Date();
  const yesterday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1);
  const day = dayKey(date);
  if (day === dayKey(today)) return `오늘 ${time}`;
  if (day === dayKey(yesterday)) return `어제 ${time}`;
  return `${date.getMonth() + 1}월 ${date.getDate()}일 ${time}`;
}

/** "12월 14일", 올해가 아니면 "2025년 12월 14일" */
function dateText(date: Date): string {
  const day = `${date.getMonth() + 1}월 ${date.getDate()}일`;
  return date.getFullYear() === new Date().getFullYear() ? day : `${date.getFullYear()}년 ${day}`;
}

/** 회수 목록을 직접 확인할 수 있는 식약처 사이트 */
function CheckYourself() {
  const theme = useTheme();
  return (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={`${RECALL_CHECK_NAME}에서 직접 확인하기`}
      onPress={() => Linking.openURL(RECALL_CHECK_URL).catch(() => {})}
      hitSlop={8}
      style={({ pressed }) => [styles.link, { opacity: pressed ? 0.6 : 1 }]}>
      <ThemedText style={[styles.small, styles.linkText, { color: theme.accent }]}>
        {RECALL_CHECK_NAME}에서 직접 확인하기
      </ThemedText>
    </Pressable>
  );
}

function RecallCard() {
  const theme = useTheme();
  const groups = useCabinet();
  const state = useRecalls();
  const [today] = useToday();
  const matches = recallMatches(groups, state.recalls);
  // 받은 시각이 아니라 목록을 만든 날로 본다. Actions가 멈추면 앱은 같은 옛 목록을 계속 받기 때문이다.
  const freshness = recallFreshness(state.updated, today);
  const listed = freshness.status === 'unknown' ? null : `목록 기준 ${dateText(freshness.listedAt)}`;
  // 목록이 오래됐거나 만든 날을 모르면, 최근 회수가 빠졌을 수 있어 "없어요"라고 하지 않는다.
  const outdated =
    freshness.status === 'stale'
      ? `회수 목록이 ${freshness.days}일째 갱신되지 않았어요`
      : freshness.status === 'unknown'
        ? '회수 목록의 기준 날짜를 알 수 없어요'
        : null;

  if (matches.length === 0) {
    const ready = !!state.checkedAt;
    // 초록(해당 없음)은 목록이 최근 것일 때만. 오래된 목록은 경고색이 아닌 무채색으로 둔다.
    const tone = !ready
      ? { soft: theme.accentSoft, color: theme.accent }
      : outdated
        ? { soft: theme.background, color: theme.textSecondary }
        : { soft: theme.safeSoft, color: theme.safe };
    return (
      <View style={[styles.card, styles.recall, { backgroundColor: theme.backgroundElement }]}>
        <View style={[styles.icon, { backgroundColor: tone.soft }]}>
          <Icon name="shield" color={tone.color} />
        </View>
        <View style={styles.text}>
          <ThemedText themeColor="textSecondary" style={styles.caption}>
            회수·판매중지
          </ThemedText>
          {!ready ? (
            <>
              <ThemedText style={styles.title}>회수 정보를 아직 받지 못했어요</ThemedText>
              <ThemedText themeColor="textSecondary" style={styles.small}>
                인터넷에 연결되면 확인해 드릴게요
              </ThemedText>
            </>
          ) : outdated ? (
            <>
              <ThemedText style={styles.title}>{outdated}</ThemedText>
              <ThemedText themeColor="textSecondary" style={styles.small}>
                {[listed, '최근 회수 공지가 빠져 있을 수 있어요'].filter(Boolean).join(' · ')}
              </ThemedText>
              <ThemedText themeColor="textSecondary" style={styles.small}>
                {RECALL_SOURCE}
              </ThemedText>
              <CheckYourself />
            </>
          ) : (
            <>
              <ThemedText style={styles.title}>내 약통에 해당하는 약이 없어요</ThemedText>
              <ThemedText themeColor="textSecondary" style={styles.small}>
                {RECALL_SOURCE} · 최근 2년 · {listed}
              </ThemedText>
            </>
          )}
        </View>
      </View>
    );
  }

  // 대부분은 특정 제조번호만 회수돼 가진 약이 대상인지 확인이 필요하다. 전체 제조번호 회수가 있을 때만 빨간색.
  const whole = matches.some((m) => wholeRecall(m.recall));
  const color = whole ? theme.danger : theme.caution;
  return (
    <View style={[styles.card, styles.recallList, { backgroundColor: theme.backgroundElement, borderColor: color }]}>
      <View style={styles.recallHead}>
        <View style={[styles.icon, { backgroundColor: whole ? theme.dangerSoft : theme.cautionSoft }]}>
          <Icon name="shield" color={color} />
        </View>
        <View style={styles.text}>
          <ThemedText style={[styles.caption, { color }]}>회수·판매중지</ThemedText>
          <ThemedText style={styles.title}>
            내 약통의 약 {new Set(matches.map((m) => m.medName)).size}개에 회수 공지가 있어요
          </ThemedText>
        </View>
      </View>
      {matches.map(({ recall, medName, pillId, key }) => (
        <Pressable
          key={key}
          accessibilityRole={pillId ? 'button' : undefined}
          disabled={!pillId}
          onPress={() => pillId && router.push({ pathname: '/pill/[id]', params: { id: pillId } })}
          style={({ pressed }) => [
            styles.recallItem,
            { backgroundColor: theme.background, opacity: pressed ? 0.7 : 1 },
          ]}>
          <ThemedText style={styles.title}>{medName}</ThemedText>
          <ThemedText
            style={[styles.small, { fontWeight: 700, color: wholeRecall(recall) ? theme.danger : theme.caution }]}>
            {wholeRecall(recall) ? '모든 제조번호가 회수 대상이에요' : '회수 공지가 있어요 · 제조번호를 확인하세요'}
          </ThemedText>
          <ThemedText themeColor="textSecondary" style={styles.small}>
            {[recall.orderedAt && `${recall.orderedAt} 회수 공표`, recall.company].filter(Boolean).join(' · ')}
          </ThemedText>
          {recall.reason ? <ThemedText style={styles.small}>사유: {recall.reason}</ThemedText> : null}
          {wholeRecall(recall) ? null : (
            <ThemedText style={[styles.small, { fontWeight: 700 }]}>{lotsText(recall)}</ThemedText>
          )}
        </Pressable>
      ))}
      <ThemedText themeColor="textSecondary" style={styles.small}>
        가진 약 포장의 제조번호가 대상이면 먹지 말고, 약국이나 처방받은 곳에 문의하세요. 2년이 지난 회수는 빼고 보여
        줘요. {[RECALL_SOURCE, listed].filter(Boolean).join(' · ')}
      </ThemedText>
      {outdated && (
        <>
          <ThemedText style={[styles.small, { fontWeight: 700 }]}>
            {outdated}. 최근 회수 공지가 빠져 있을 수 있어요.
          </ThemedText>
          <CheckYourself />
        </>
      )}
    </View>
  );
}

/**
 * 이 기기의 알림 설정: 잠금 화면 복약 알림에 약 이름을 보일지 (회수 공지 알림은 따로다).
 * 지금 울리는 복약 알림이 있으면 때별 시각을 맞추는 화면으로도 이어 준다.
 */
function NotificationSettings() {
  const theme = useTheme();
  const { showMedNames } = useReminderPrefs();
  const groups = useCabinet();
  const reminders = useReminders();
  const [today] = useToday();
  const live = hasLiveReminder(reminders, groups, today);
  const change = (value: boolean) => {
    // 이미 예약한 알림 문구도 바꾼다.
    setShowMedNames(value)
      .then(rescheduleAll)
      .catch((error) => console.warn('알림 설정 저장 실패', error));
  };
  return (
    <View style={[styles.card, { backgroundColor: theme.backgroundElement }]}>
      <View style={styles.setting}>
        <View style={styles.text}>
          <ThemedText style={styles.title}>복약 알림에 약 이름 보이기</ThemedText>
          <ThemedText themeColor="textSecondary" style={styles.small}>
            {showMedNames
              ? '잠금 화면 알림에도 약 이름이 보일 수 있어요'
              : "약 이름 대신 '약 2개 · 식후 30분'처럼 보여요"}
          </ThemedText>
        </View>
        <Toggle label="복약 알림에 약 이름 보이기" value={showMedNames} onChange={change} />
      </View>
      {live && (
        <Pressable
          accessibilityRole="button"
          accessibilityHint="때마다 알림 시각을 하나로 맞춰요"
          onPress={() => router.push('/reminder-times')}
          style={({ pressed }) => [
            styles.setting,
            { borderTopWidth: StyleSheet.hairlineWidth, borderColor: theme.border, opacity: pressed ? 0.6 : 1 },
          ]}>
          <View style={styles.text}>
            <ThemedText style={styles.title}>복약 알림 시각 맞추기</ThemedText>
          </View>
          <Icon name="chevron" size={16} color={theme.textSecondary} strokeWidth={2.2} />
        </Pressable>
      )}
    </View>
  );
}

export default function AlertsScreen() {
  const theme = useTheme();
  const history = useHistory();
  return (
    <TabScreen title="알림">
      <TodayCard withAction />

      <RecallCard />

      {/* 받은 알림이 아니라 등록·알림 변경·먹음·회수 공지 같은 기록이라 "최근 기록"이라고 부른다. */}
      <ThemedText style={styles.section}>최근 기록</ThemedText>
      <View style={[styles.card, { backgroundColor: theme.backgroundElement }]}>
        {history.length === 0 ? (
          <ThemedText themeColor="textSecondary" style={[styles.small, styles.empty]}>
            아직 기록이 없어요
          </ThemedText>
        ) : (
          history.slice(0, 20).map((item, i) => (
            <View
              key={item.id}
              style={[styles.row, i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderColor: theme.border }]}>
              <View style={[styles.icon, { backgroundColor: theme.background }]}>
                <Icon name={ICONS[item.kind]} size={20} color={theme.textSecondary} />
              </View>
              <View style={styles.text}>
                <ThemedText numberOfLines={1} style={styles.title}>
                  {item.text}
                </ThemedText>
                <ThemedText themeColor="textSecondary" style={styles.small}>
                  {when(item.at)}
                </ThemedText>
              </View>
            </View>
          ))
        )}
      </View>

      <ThemedText style={styles.section}>알림 설정</ThemedText>
      <NotificationSettings />
    </TabScreen>
  );
}

const styles = StyleSheet.create({
  card: {
    paddingHorizontal: 16,
    borderRadius: 24,
  },
  recallList: {
    paddingVertical: 16,
    gap: 10,
    borderWidth: 1.5,
  },
  recallHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  recallItem: {
    padding: 12,
    borderRadius: 16,
    gap: 2,
  },
  recall: {
    paddingVertical: 16,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  icon: {
    width: 40,
    height: 40,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  text: {
    flex: 1,
    gap: 1,
  },
  caption: {
    fontSize: 12.5,
    lineHeight: 18,
    fontWeight: 700,
  },
  title: {
    fontSize: 14.5,
    lineHeight: 20,
    fontWeight: 700,
  },
  small: {
    fontSize: 12.5,
    lineHeight: 18,
  },
  section: {
    paddingTop: 6,
    paddingHorizontal: 4,
    fontSize: 15,
    lineHeight: 21,
    fontWeight: 700,
  },
  setting: {
    minHeight: 64,
    paddingVertical: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  row: {
    minHeight: 64,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  link: {
    alignSelf: 'flex-start',
    paddingTop: 4,
  },
  linkText: {
    fontWeight: 700,
  },
  empty: {
    paddingVertical: 20,
    textAlign: 'center',
  },
});
