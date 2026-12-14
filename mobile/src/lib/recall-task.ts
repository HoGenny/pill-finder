import * as BackgroundTask from 'expo-background-task';
import * as TaskManager from 'expo-task-manager';
import { Platform } from 'react-native';

import { rescheduleAll } from '@/lib/notifications';
import { checkRecalls } from '@/lib/recalls';

const TASK = 'recall-check';

// 백그라운드 작업은 앱 코드가 처음 읽힐 때 정의해야 한다 (_layout에서 이 파일을 불러온다).
if (Platform.OS !== 'web') {
  // 회수 목록 확인과 함께 복약 알림 예약도 다시 채운다 (iOS 예약 한도로 며칠치만 잡혀 있어서).
  TaskManager.defineTask(TASK, async () => {
    const results = await Promise.allSettled([checkRecalls(), rescheduleAll()]);
    return results.some((r) => r.status === 'rejected')
      ? BackgroundTask.BackgroundTaskResult.Failed
      : BackgroundTask.BackgroundTaskResult.Success;
  });
}

/** 하루 한두 번 백그라운드에서 회수 목록과 복약 알림 예약을 확인하도록 등록한다. 실제 실행 시각은 OS가 정한다. */
export async function registerRecallTask() {
  if (Platform.OS === 'web') return;
  const status = await BackgroundTask.getStatusAsync();
  if (status !== BackgroundTask.BackgroundTaskStatus.Available) return;
  if (await TaskManager.isTaskRegisteredAsync(TASK)) return;
  await BackgroundTask.registerTaskAsync(TASK, { minimumInterval: 12 * 60 });
}
