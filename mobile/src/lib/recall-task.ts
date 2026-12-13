import * as BackgroundTask from 'expo-background-task';
import * as TaskManager from 'expo-task-manager';
import { Platform } from 'react-native';

import { checkRecalls } from '@/lib/recalls';

const TASK = 'recall-check';

// 백그라운드 작업은 앱 코드가 처음 읽힐 때 정의해야 한다 (_layout에서 이 파일을 불러온다).
if (Platform.OS !== 'web') {
  TaskManager.defineTask(TASK, async () => {
    try {
      await checkRecalls();
      return BackgroundTask.BackgroundTaskResult.Success;
    } catch {
      return BackgroundTask.BackgroundTaskResult.Failed;
    }
  });
}

/** 하루 한두 번 백그라운드에서 회수 목록을 확인하도록 등록한다. 실제 실행 시각은 OS가 정한다. */
export async function registerRecallTask() {
  if (Platform.OS === 'web') return;
  const status = await BackgroundTask.getStatusAsync();
  if (status !== BackgroundTask.BackgroundTaskStatus.Available) return;
  if (await TaskManager.isTaskRegisteredAsync(TASK)) return;
  await BackgroundTask.registerTaskAsync(TASK, { minimumInterval: 12 * 60 });
}
