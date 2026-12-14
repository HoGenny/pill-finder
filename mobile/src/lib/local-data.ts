import AsyncStorage from '@react-native-async-storage/async-storage';
import { Image } from 'expo-image';
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';

import { getAuth, signOut } from '@/lib/auth';
import { rescheduleAll } from '@/lib/notifications';
import { stores } from '@/lib/store';
import { waitForSync } from '@/lib/sync';

/**
 * 이 기기에 저장된 내 데이터. 첫 실행 소개를 봤는지(onboarding.v1)와 알림에 약 이름을 보일지(reminder-prefs.v1)는
 * 남겨서 지운 뒤에도 같은 설정으로 바로 앱을 쓸 수 있게 한다.
 * - cabinet.v1 내 약통, reminders.v1 복약 알림·먹은 기록, history.v1 최근 기록
 * - recalls.v1 회수 정보와 이미 알린 기록 (다음에 다시 받는다)
 * - sync.meta.v1, auth.profile.v1 계정 동기화 기록과 닉네임
 */
const LOCAL_KEYS = ['cabinet.v1', 'reminders.v1', 'history.v1', 'recalls.v1', 'sync.meta.v1', 'auth.profile.v1'];

/**
 * 이 기기의 데이터를 지운다. 먼저 이 기기에서 로그아웃해서, 비운 내 약통이 계정 백업을 덮어쓰지 않게 한다.
 * 로그아웃하면서 아직 올리지 않은 것은 계정에 올려 본다.
 * 로그인 상태를 아직 불러오는 중이어도 저장된 로그인을 지운다 (signOut은 이 기기만, 인터넷 없이도 지운다).
 * 계정에 백업한 내용은 그대로라 다시 로그인하면 돌아온다.
 */
export async function clearLocalData() {
  if (getAuth().status !== 'unconfigured') await signOut();
  // 로그아웃 전에 시작한 동기화가 아직 돌고 있으면, 그것이 끝난 뒤에 지워야 계정 것이 다시 들어오지 않는다.
  await waitForSync();

  await Promise.all(LOCAL_KEYS.map((key) => stores.get(key)?.reset()));
  // 아직 한 번도 읽지 않은 저장소와, 깨진 값을 옆에 남겨 둔 사본('<key>.corrupt')까지
  await AsyncStorage.multiRemove([...LOCAL_KEYS, ...LOCAL_KEYS.map((key) => `${key}.corrupt`)]);

  if (Platform.OS !== 'web') {
    // 비운 설정대로 예약을 맞춰 복약 알림을 모두 지운다. 직접 지우지 않고 예약 순서(rescheduleAll)에 줄을 서서,
    // 지우기 전에 시작한 예약이 끝난 뒤에 돈다 (그 예약이 지운 데이터의 알림을 다시 잡아도 여기서 지워진다).
    // 그래도 실패하면(권한 확인 오류 등) 예전처럼 모두 지운다.
    await rescheduleAll().catch(async (error) => {
      console.warn('알림 지우기 실패', error);
      await Notifications.cancelAllScheduledNotificationsAsync().catch(() => {});
    });
    await Notifications.dismissAllNotificationsAsync().catch(() => {});
    await Notifications.setBadgeCountAsync(0).catch(() => {});
  }
  // 약 사진 캐시 (식약처 제품 사진)
  await Promise.all([Image.clearDiskCache(), Image.clearMemoryCache()]).catch(() => {});
}
