import * as ImagePicker from 'expo-image-picker';
import { router } from 'expo-router';
import { Alert, Platform, ScrollView, StyleSheet, View } from 'react-native';

import { Button } from '@/components/button';
import { Notice } from '@/components/notice';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { MaxContentWidth, Spacing } from '@/constants/theme';
import { usingSampleData } from '@/data/pills';

const PICKER_OPTIONS: ImagePicker.ImagePickerOptions = {
  mediaTypes: 'images',
  allowsEditing: true,
  aspect: [1, 1],
  quality: 0.8,
};

function showMessage(title: string, message: string) {
  if (Platform.OS === 'web') {
    window.alert(`${title}\n\n${message}`);
  } else {
    Alert.alert(title, message);
  }
}

function openResult(uri?: string) {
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

export default function HomeScreen() {
  return (
    <ThemedView style={styles.screen}>
      <ScrollView contentInsetAdjustmentBehavior="automatic" contentContainerStyle={styles.content}>
        <View style={styles.hero}>
          <ThemedText style={styles.emoji}>💊</ThemedText>
          <ThemedText type="subtitle" style={styles.center}>
            이 약, 뭐지?
          </ThemedText>
          <ThemedText themeColor="textSecondary" style={styles.center}>
            낱알 하나를 찍으면 어떤 약인지 후보를 보여 드려요.
          </ThemedText>
        </View>

        <View style={styles.actions}>
          <Button label="사진 찍기" onPress={takePhoto} />
          <Button label="앨범에서 고르기" variant="secondary" onPress={pickFromLibrary} />
          <Button label="사진 없이 모양·색·각인으로 찾기" variant="plain" onPress={() => openResult()} />
        </View>

        <ThemedView type="backgroundElement" style={styles.tips}>
          <ThemedText type="smallBold">잘 찍는 법</ThemedText>
          <ThemedText type="small" themeColor="textSecondary">
            · 알약 한 알만, 무늬 없는 어두운 배경 위에 놓아 주세요.{'\n'}· 밝은 곳에서 각인이 보이게 가까이 찍어
            주세요.{'\n'}· 앞면과 뒷면 각인이 다르면 둘 다 확인해 보세요.
          </ThemedText>
        </ThemedView>

        {usingSampleData && (
          <Notice>개발 중인 앱이에요. 지금은 실제 약이 아닌 예시 데이터 10개로만 동작해요.</Notice>
        )}
        <Notice>
          결과는 참고용이에요. 복용하기 전에는 반드시 약사나 의사에게 확인하세요.
        </Notice>
      </ScrollView>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
  },
  content: {
    padding: Spacing.four,
    gap: Spacing.four,
    width: '100%',
    maxWidth: MaxContentWidth,
    alignSelf: 'center',
  },
  hero: {
    alignItems: 'center',
    gap: Spacing.two,
    paddingTop: Spacing.five,
    paddingBottom: Spacing.two,
  },
  emoji: {
    fontSize: 64,
    lineHeight: 76,
  },
  center: {
    textAlign: 'center',
  },
  actions: {
    gap: Spacing.three - 4,
  },
  tips: {
    padding: Spacing.three,
    borderRadius: 14,
    gap: Spacing.one,
  },
});
