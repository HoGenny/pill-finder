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

/** 마지막으로 예약을 다 맞춘 시각 (refreshSchedule이 너무 자주 돌지 않게) */
let plannedAt = 0;
let current: Promise<void> | null = null;
let queued: Promise<void> | null = null;

/**
 * 저장된 알림 설정대로 예약을 모두 다시 만든다. 설정을 바꾸거나 약을 먹었다고 표시할 때마다 부른다.
 * 겹쳐 부르면 예약이 두 번 들어갈 수 있어 한 번에 하나만 돈다. 도는 중에 또 부르면 끝난 뒤 한 번 더 돈다
 * (그 사이 여러 번 불러도 한 번만, 그때의 최신 설정으로).
 */
export function rescheduleAll(): Promise<void> {
  if (!current) {
    current = scheduleOnce().finally(() => {
      current = null;
    });
    return current;
  }
  queued ??= current
    .catch(() => {})
    .then(() => {
      queued = null;
      return rescheduleAll();
    });
  return queued;
}

async function scheduleOnce() {
  if (!supported) return;
  await Promise.all([reminderStore.ready(), cabinet.ready()]);
  await Notifications.cancelAllScheduledNotificationsAsync();
  const permission = await Notifications.getPermissionsAsync();
  if (!permission.granted) {
    // 예약을 하나도 못 했으니 1분 기준을 지운다. 설정 앱에서 허용하고 바로 돌아와도 refreshSchedule이 다시 맞춘다.
    plannedAt = 0;
    return;
  }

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
  plannedAt = Date.now();
}

/**
 * 앱으로 돌아올 때와 백그라운드 작업에서 부른다. iOS는 앱마다 예약 알림을 64개까지만 두어 가까운 며칠치만
 * 잡히므로, 이렇게 자주 다시 채워야 긴 복용 기간에도 알림이 끊기지 않는다. 설정 앱에서 알림을 새로 허용한 것도
 * 여기서 반영된다. 1분 안에 실제로 예약을 맞췄으면 건너뛴다.
 */
export function refreshSchedule(): Promise<void> {
  if (Date.now() - plannedAt < 60_000) return Promise.resolve();
  return rescheduleAll();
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
