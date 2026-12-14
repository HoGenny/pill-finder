import * as ImagePicker from 'expo-image-picker';
import { router } from 'expo-router';
import { Alert, Linking, Platform } from 'react-native';

import { photoSearchAvailable } from '@/lib/recognizer';

const PICKER_OPTIONS: ImagePicker.ImagePickerOptions = {
  mediaTypes: 'images',
  allowsEditing: true,
  aspect: [1, 1],
  quality: 0.8,
};

export function showMessage(title: string, message: string) {
  if (Platform.OS === 'web') {
    window.alert(`${title}\n\n${message}`);
  } else {
    Alert.alert(title, message);
  }
}

/** 사진이 있으면 인식 결과로, 없으면 조건 검색으로 간다. */
export function openResult(uri?: string) {
  router.push(uri ? { pathname: '/result', params: { uri } } : '/result');
}

/** 권한을 다시 물을 수 없을 때: 설정 앱으로 바로 갈 수 있게 버튼을 붙인다. */
function showSettingsMessage(title: string, message: string) {
  if (Platform.OS === 'web') return showMessage(title, message);
  Alert.alert(title, message, [
    { text: '닫기', style: 'cancel' },
    { text: '설정 열기', onPress: () => Linking.openSettings() },
  ]);
}

/**
 * 카메라 권한을 확인하고, 아직 묻지 않았으면 묻는다. 거절돼 있으면 안내하고 false.
 * reason은 "…하면 ○○ 수 있어요" 안내 문장 끝에 들어간다 (예: '알약을 찍을').
 */
export async function cameraAllowed(reason: string): Promise<boolean> {
  let permission: ImagePicker.CameraPermissionResponse;
  try {
    permission = await ImagePicker.requestCameraPermissionsAsync();
  } catch {
    showMessage('카메라를 열지 못했어요', '잠시 뒤에 다시 해 주세요.');
    return false;
  }
  if (permission.granted) return true;
  if (permission.canAskAgain) {
    showMessage('카메라 권한이 필요해요', `카메라 접근을 허용하면 ${reason} 수 있어요.`);
  } else {
    showSettingsMessage('카메라 권한이 꺼져 있어요', `설정에서 카메라 접근을 허용하면 ${reason} 수 있어요.`);
  }
  return false;
}

/**
 * 카메라나 앨범을 열어 사진 한 장을 받는다. 취소하거나 열지 못하면 undefined.
 * 카메라가 없거나 다른 앱이 쓰고 있으면 실패하므로 안내를 띄운다.
 * 앨범은 iOS 사진 선택기를 써서 사진 접근 권한을 따로 묻지 않는다.
 */
export async function launchPicker(
  from: 'camera' | 'library',
  options: ImagePicker.ImagePickerOptions,
): Promise<string | undefined> {
  try {
    const result =
      from === 'camera'
        ? await ImagePicker.launchCameraAsync(options)
        : await ImagePicker.launchImageLibraryAsync(options);
    return result.canceled ? undefined : result.assets[0]?.uri;
  } catch {
    if (from === 'camera') showMessage('카메라를 열지 못했어요', '잠시 뒤에 다시 해 주세요.');
    else showMessage('사진을 열지 못했어요', '잠시 뒤에 다시 해 주세요.');
    return undefined;
  }
}

async function takePhoto() {
  if (!(await cameraAllowed('알약을 찍을'))) return;
  const uri = await launchPicker('camera', PICKER_OPTIONS);
  if (uri) openResult(uri);
}

async function pickFromLibrary() {
  const uri = await launchPicker('library', PICKER_OPTIONS);
  if (uri) openResult(uri);
}

/**
 * 촬영 버튼: 카메라로 찍을지 앨범에서 고를지 묻는다.
 * 인식 모델이 없는 환경(안드로이드, 웹)에서는 모양·색·각인으로 찾는 화면으로 보낸다.
 */
export function findByPhoto() {
  if (!photoSearchAvailable) {
    showMessage('사진 찾기는 아직 준비 중이에요', '이 기기에서는 모양·색·각인으로 약을 찾아 주세요.');
    openResult();
    return;
  }
  // 학습 사진처럼 알약이 사진의 절반 넘게 차야 잘 알아본다. 찍은 뒤 정사각형으로 알약에 맞춰 자른다.
  Alert.alert(
    '알약 사진',
    '알약 한 알을 밝은 곳에 놓고 각인이 보이게 찍은 뒤, 알약이 가운데에 크게 오도록 잘라 주세요.',
    [
      { text: '카메라로 찍기', onPress: takePhoto },
      { text: '앨범에서 고르기', onPress: pickFromLibrary },
      { text: '취소', style: 'cancel' },
    ],
  );
}
