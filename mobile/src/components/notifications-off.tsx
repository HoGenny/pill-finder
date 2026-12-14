import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { useTheme } from '@/hooks/use-theme';
import { enableNotifications, useNotificationPermission } from '@/lib/notifications';

/** 알림 권한이 없어서 복약 알림이 울리지 않는지. 아직 확인 전(또는 웹)이면 아니라고 본다. */
export function useNotificationsOff(): boolean {
  const permission = useNotificationPermission();
  return permission === 'ask' || permission === 'denied';
}

/** "알림 켜기": 물을 수 있으면 묻고, 이미 거절했으면 설정 앱을 연다. */
export function EnableNotificationsButton() {
  const theme = useTheme();
  const [busy, setBusy] = useState(false);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="알림 켜기"
      disabled={busy}
      hitSlop={8}
      onPress={async () => {
        setBusy(true);
        try {
          await enableNotifications();
        } finally {
          setBusy(false);
        }
      }}
      style={({ pressed }) => [
        styles.button,
        { backgroundColor: theme.accentFill, opacity: pressed || busy ? 0.7 : 1 },
      ]}>
      <ThemedText style={[styles.buttonLabel, { color: theme.onAccent }]}>알림 켜기</ThemedText>
    </Pressable>
  );
}

/** 알림이 꺼져 있다는 줄 (오늘 복약 카드에 넣는다) */
export function NotificationsOffNotice() {
  const theme = useTheme();
  return (
    <View style={[styles.notice, { backgroundColor: theme.cautionSoft }]}>
      <View style={styles.noticeText}>
        <ThemedText style={[styles.noticeTitle, { color: theme.caution }]}>알림이 꺼져 있어요</ThemedText>
        <ThemedText themeColor="textSecondary" style={styles.noticeDetail}>
          켜 두어야 먹을 시간에 알려 드려요
        </ThemedText>
      </View>
      <EnableNotificationsButton />
    </View>
  );
}

const styles = StyleSheet.create({
  button: {
    minHeight: 36,
    paddingHorizontal: 12,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  buttonLabel: {
    fontSize: 13,
    lineHeight: 18,
    fontWeight: 700,
  },
  notice: {
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 16,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  noticeText: {
    flex: 1,
    gap: 1,
  },
  noticeTitle: {
    fontSize: 14,
    lineHeight: 20,
    fontWeight: 700,
  },
  noticeDetail: {
    fontSize: 12.5,
    lineHeight: 18,
    fontWeight: 500,
  },
});
