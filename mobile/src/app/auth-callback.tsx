import { router } from 'expo-router';
import { useEffect } from 'react';
import { View } from 'react-native';

/**
 * 카카오 로그인 뒤 돌아오는 주소 (pillfinder://auth-callback).
 * 보통은 로그인 창이 이 주소를 직접 받아 처리하지만, 안드로이드에서 앱이 이 화면으로 열리는 경우를 위해 바로 되돌아간다.
 */
export default function AuthCallback() {
  useEffect(() => {
    if (router.canGoBack()) router.back();
    else router.replace('/');
  }, []);
  return <View />;
}
