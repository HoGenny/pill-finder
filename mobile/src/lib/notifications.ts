import * as Notifications from 'expo-notifications';
import { router } from 'expo-router';
import { Platform } from 'react-native';

import { cabinet } from '@/lib/cabinet';
import { markTaken, planNotifications, reminderStore, type SlotKey } from '@/lib/reminders';

const CATEGORY = 'dose';
const ACTION_TAKEN = 'taken';

type DoseData = { day: string; slot: SlotKey; groupIds: string[] };

const supported = Platform.OS !== 'web';

/** 알림 권한을 확인하고, 아직 묻지 않았으면 묻는다. */
export async function ensurePermission(): Promise<boolean> {
  if (!supported) return false;
  const current = await Notifications.getPermissionsAsync();
  if (current.granted) return true;
  if (!current.canAskAgain) return false;
  const asked = await Notifications.requestPermissionsAsync();
  return asked.granted;
}

/** 저장된 알림 설정대로 예약을 모두 다시 만든다. 설정을 바꾸거나 약을 먹었다고 표시할 때마다 부른다. */
export async function rescheduleAll() {
  if (!supported) return;
  await Promise.all([reminderStore.ready(), cabinet.ready()]);
  await Notifications.cancelAllScheduledNotificationsAsync();
  const permission = await Notifications.getPermissionsAsync();
  if (!permission.granted) return;

  const planned = planNotifications(reminderStore.get(), cabinet.get(), new Date());
  await Promise.all(
    planned.map((n) =>
      Notifications.scheduleNotificationAsync({
        content: {
          title: n.title,
          body: n.body,
          sound: n.sound ? 'default' : false,
          categoryIdentifier: CATEGORY,
          data: { day: n.day, slot: n.slot, groupIds: n.groupIds } satisfies DoseData,
        },
        trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: n.at },
      }),
    ),
  );
}

async function handleResponse(response: Notifications.NotificationResponse) {
  const data = response.notification.request.content.data as Partial<DoseData> | undefined;
  if (response.actionIdentifier === ACTION_TAKEN && data?.day && data.slot && data.groupIds) {
    await markTaken(data.day, data.slot, data.groupIds);
    await rescheduleAll();
    return;
  }
  if (response.actionIdentifier === Notifications.DEFAULT_ACTION_IDENTIFIER) {
    router.navigate('/alerts');
  }
}

let started = false;

/** 앱을 켤 때 한 번: 알림 표시 방식, "먹었어요" 버튼, 알림을 눌렀을 때 동작을 등록하고 예약을 맞춘다. */
export async function startNotifications() {
  if (!supported || started) return;
  started = true;

  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: true,
      shouldSetBadge: false,
    }),
  });
  await Notifications.setNotificationCategoryAsync(CATEGORY, [
    { identifier: ACTION_TAKEN, buttonTitle: '먹었어요', options: { opensAppToForeground: false } },
  ]);

  Notifications.addNotificationResponseReceivedListener(handleResponse);
  const last = await Notifications.getLastNotificationResponseAsync();
  if (last) {
    await handleResponse(last);
    await Notifications.clearLastNotificationResponseAsync();
  }

  await rescheduleAll();
}
