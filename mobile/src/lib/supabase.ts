import AsyncStorage from '@react-native-async-storage/async-storage';
import { createClient } from '@supabase/supabase-js';
import { AppState, Platform } from 'react-native';

/**
 * Supabase 연결. 주소와 공개 키(anon/publishable)는 mobile/.env에 넣는다 (.env.example 참고).
 * 공개 키는 앱에 들어가도 되는 키이고, 데이터는 행 단위 보안(RLS)으로 본인 것만 읽고 쓴다.
 * 값이 없으면 로그인 없이 지금처럼 기기에만 저장한다.
 */
const url = process.env.EXPO_PUBLIC_SUPABASE_URL ?? '';
const anonKey = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ?? '';

export const supabase =
  url && anonKey
    ? createClient(url, anonKey, {
        auth: {
          storage: AsyncStorage,
          autoRefreshToken: true,
          persistSession: true,
          detectSessionInUrl: false,
          flowType: 'pkce',
        },
      })
    : null;

// 앱이 앞에 있을 때만 로그인 토큰을 갱신한다 (Supabase 권장 방식).
if (supabase && Platform.OS !== 'web') {
  AppState.addEventListener('change', (state) => {
    if (state === 'active') supabase.auth.startAutoRefresh();
    else supabase.auth.stopAutoRefresh();
  });
}
