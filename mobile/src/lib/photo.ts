import * as ImagePicker from 'expo-image-picker';
import { router } from 'expo-router';
import { Alert, Platform } from 'react-native';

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

async function takePhoto() {
  const permission = await ImagePicker.requestCameraPermissionsAsync();
  if (!permission.granted) {
    showMessage('카메라 권한이 필요해요', '설정에서 카메라 접근을 허용하면 알약을 찍을 수 있어요.');
    return;
  }
  const result = await ImagePicker.launchCameraAsync(PICKER_OPTIONS);
  if (!result.canceled) openResult(result.assets[0].uri);
}

async function pickFromLibrary() {
  const result = await ImagePicker.launchImageLibraryAsync(PICKER_OPTIONS);
  if (!result.canceled) openResult(result.assets[0].uri);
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
