import * as Notifications from 'expo-notifications';
import { router } from 'expo-router';
import { useSyncExternalStore } from 'react';
import { Linking, Platform } from 'react-native';

import { cabinet } from '@/lib/cabinet';
import {
  followUpId,
  isPlannedId,
  markTaken,
  planNotifications,
  reminderStore,
  type DoseData,
  type PlannedNotification,
} from '@/lib/reminders';

const CATEGORY = 'dose';
const ACTION_TAKEN = 'taken';

const supported = Platform.OS !== 'web';

/**
 * 알림 권한 상태. unknown: 아직 확인 전(또는 웹), ask: 아직 묻지 않아 물을 수 있음, denied: 설정 앱에서만 켤 수 있음.
 * 앱을 켤 때와 앱으로 돌아올 때마다 다시 확인한다 (설정 앱에서 끄거나 켰을 수 있다).
 */
export type PermissionStatus = 'unknown' | 'granted' | 'ask' | 'denied';

let permission: PermissionStatus = 'unknown';
const permissionListeners = new Set<() => void>();

function setPermission(next: PermissionStatus) {
  if (next === permission) return;
  permission = next;
  permissionListeners.forEach((listener) => listener());
}

const statusOf = (p: Notifications.NotificationPermissionsStatus): PermissionStatus =>
  p.granted ? 'granted' : p.canAskAgain ? 'ask' : 'denied';

export function useNotificationPermission(): PermissionStatus {
  return useSyncExternalStore(
    (listener) => {
      permissionListeners.add(listener);
      return () => permissionListeners.delete(listener);
    },
    () => permission,
  );
}

/**
 * 묻지 않고 권한 상태만 다시 확인한다. 꺼져 있다가 켜졌으면 알림을 다시 예약한다.
 * 앱을 켤 때 한 번 확인하는 것은 startNotifications가 예약과 함께 하므로 여기서는 다시 예약하지 않는다.
 */
export async function checkPermission(): Promise<PermissionStatus> {
  if (!supported) return 'unknown';
  const was = permission;
  const next = statusOf(await Notifications.getPermissionsAsync());
  setPermission(next);
  if (next === 'granted' && was !== 'granted' && was !== 'unknown') await rescheduleAll();
  return next;
}

/** 알림 권한을 확인하고, 아직 묻지 않았으면 묻는다. 사용자가 직접 누른 버튼에서만 부른다. */
export async function ensurePermission(): Promise<boolean> {
  if (!supported) return false;
  const current = await Notifications.getPermissionsAsync();
  if (!current.granted && current.canAskAgain) await Notifications.requestPermissionsAsync();
  return (await checkPermission()) === 'granted';
}

/** "알림 켜기" 버튼: 물을 수 있으면 묻고, 이미 거절했으면 설정 앱을 연다 (돌아오면 다시 확인한다). */
export async function enableNotifications() {
  if (!supported) return;
  const status = await checkPermission();
  if (status === 'ask') await ensurePermission();
  else if (status === 'denied') await Linking.openSettings();
}

/** 마지막으로 예약을 다 맞춘 시각 (refreshSchedule이 너무 자주 돌지 않게) */
let plannedAt = 0;
let current: Promise<void> | null = null;
let queued: Promise<void> | null = null;

/**
 * 저장된 알림 설정대로 예약을 맞춘다. 설정을 바꾸거나 약을 먹었다고 표시할 때마다 부른다.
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

/** 예약한 알림 내용이 같은지 보려고 data에 함께 넣어 두는 값 */
const signature = (n: PlannedNotification) =>
  JSON.stringify([n.at.getTime(), n.title, n.body, n.sound, n.dose?.groupIds ?? []]);

/** 이 앱이 잡은 복약 알림인지. 예전 버전은 무작위 id로 잡아서 분류(category)로도 알아본다. */
const isOurs = (request: Notifications.NotificationRequest) =>
  isPlannedId(request.identifier) || request.content.categoryIdentifier === CATEGORY;

/**
 * 모두 지우고 다시 잡지 않고, 계획과 다른 것만 고친다: 계획에 없는 것만 지우고, 없거나 바뀐 것만 잡는다.
 * 잠금 화면의 "먹었어요"처럼 앱이 잠깐 깨어난 사이 iOS가 앱을 멈춰도 앞으로의 알림이 통째로 사라지지 않는다.
 */
async function scheduleOnce() {
  if (!supported) return;
  await Promise.all([reminderStore.ready(), cabinet.ready()]);
  const status = statusOf(await Notifications.getPermissionsAsync());
  setPermission(status);
  const planned = status === 'granted' ? planNotifications(reminderStore.get(), cabinet.get(), new Date()) : [];
  const wanted = new Map(planned.map((n) => [n.id, signature(n)]));

  const existing = (await Notifications.getAllScheduledNotificationsAsync()).filter(isOurs);
  const have = new Map(existing.map((r) => [r.identifier, r.content.data?.sig]));
  await Promise.all(
    existing
      .filter((r) => !wanted.has(r.identifier))
      .map((r) => Notifications.cancelScheduledNotificationAsync(r.identifier)),
  );
  if (status !== 'granted') {
    // 예약을 하나도 못 했으니 1분 기준을 지운다. 설정 앱에서 허용하고 바로 돌아와도 다시 맞춘다.
    plannedAt = 0;
    return;
  }

  // 같은 id로 다시 잡으면 앞의 것을 바꾼다.
  await Promise.all(
    planned
      .filter((n) => have.get(n.id) !== wanted.get(n.id))
      .map((n) =>
        Notifications.scheduleNotificationAsync({
          identifier: n.id,
          content: {
            title: n.title,
            body: n.body,
            sound: n.sound ? 'default' : false,
            ...(n.dose && { categoryIdentifier: CATEGORY }),
            data: {
              sig: wanted.get(n.id),
              ...(n.dose && { day: n.dose.day, slot: n.dose.slot, groupIds: n.dose.groupIds }),
            },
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

/** 이미 처리한 응답 (이벤트와 마지막 응답 확인으로 같은 응답이 두 번 올 수 있다) */
const handled = new Set<string>();
const responseKey = (r: Notifications.NotificationResponse) =>
  `${r.notification.request.identifier}|${r.actionIdentifier}|${r.notification.date}`;

let started = false;

async function handleResponse(response: Notifications.NotificationResponse) {
  const isTaken = response.actionIdentifier === ACTION_TAKEN;
  // 알림을 눌러 앱을 연 것은 화면이 준비된 뒤(startNotifications)에 처리한다.
  if (!isTaken && !started) return;
  const key = responseKey(response);
  if (handled.has(key)) return;
  handled.add(key);
  try {
    Notifications.clearLastNotificationResponse();
  } catch {}

  const request = response.notification.request;
  const data = request.content.data as Partial<DoseData> | undefined;
  if (isTaken && data?.day && data.slot && data.groupIds) {
    // iOS가 곧 앱을 다시 멈출 수 있어, 이 때의 다시 묻기 알림부터 지운다. 다른 예약은 건드리지 않는다.
    if (isPlannedId(request.identifier) && !request.identifier.endsWith(':f')) {
      await Notifications.cancelScheduledNotificationAsync(followUpId(request.identifier)).catch(() => {});
    }
    await markTaken(data.day, data.slot, data.groupIds);
    await rescheduleAll();
    return;
  }
  if (response.actionIdentifier === Notifications.DEFAULT_ACTION_IDENTIFIER) {
    router.navigate('/alerts');
  }
}

// 잠금 화면에서 "먹었어요"를 누르면 iOS가 앱을 잠깐만 깨운다. 화면을 그리기 전, 이 파일을 불러올 때 바로 듣는다.
if (supported) {
  Notifications.addNotificationResponseReceivedListener((response) => {
    handleResponse(response).catch(() => {});
  });
}

/** 앱을 켤 때 한 번: 알림 표시 방식, "먹었어요" 버튼을 등록하고, 앱을 연 알림을 처리하고, 예약을 맞춘다. */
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

  // 듣기 전에 온 응답(앱이 꺼져 있을 때 누른 것)은 마지막 응답으로 남아 있다.
  const last = await Notifications.getLastNotificationResponseAsync().catch(() => null);
  // 처리하다 실패해도(화면 이동 등) 아래 버튼 등록과 예약은 해야 한다.
  if (last) await handleResponse(last).catch(() => {});

  await Notifications.setNotificationCategoryAsync(CATEGORY, [
    { identifier: ACTION_TAKEN, buttonTitle: '먹었어요', options: { opensAppToForeground: false } },
  ]);

  // 권한은 묻지 않고 확인만 한다 (알림 줄에 "알림이 꺼져 있어요"를 띄우려고).
  await checkPermission();
  await rescheduleAll();
}
