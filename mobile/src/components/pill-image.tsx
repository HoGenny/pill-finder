import { Image } from 'expo-image';
import { useEffect, useState } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { loadImage } from '@/lib/image-queue';

type Props = {
  uri?: string;
  /** 사진을 칸에 꽉 채울지(목록), 잘리지 않게 다 보여 줄지(상세) */
  fit: 'cover' | 'contain';
  /** 사진을 받는 동안 보여 줄 알약 그림 크기 */
  placeholderSize: number;
  style?: StyleProp<ViewStyle>;
};

/**
 * 식약처 제품 사진. 사진 서버가 느리고 한꺼번에 많이 요청하면 막히므로 image-queue로 차례대로 받아 두고,
 * 받은 뒤에 캐시에서 그린다. 사진이 뜨기 전까지는 밑에 깔아 둔 알약 그림이 보이게 한다.
 */
export function PillImage({ uri, fit, placeholderSize, style }: Props) {
  // 어느 사진을 받았는지 함께 저장해서, 사진이 바뀌면 이전 사진 대신 알약 그림을 보여 준다.
  const [ready, setReady] = useState<string | null>(null);

  useEffect(() => {
    if (!uri) return;
    return loadImage(uri, (ok) => {
      if (ok) setReady(uri);
    });
  }, [uri]);

  return (
    <View style={[styles.box, style]}>
      <ThemedText
        accessible={false}
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        style={{ fontSize: placeholderSize, lineHeight: placeholderSize * 1.2, opacity: 0.35 }}>
        💊
      </ThemedText>
      {uri && ready === uri && (
        <Image
          source={{ uri }}
          style={StyleSheet.absoluteFill}
          contentFit={fit}
          cachePolicy="memory-disk"
          transition={150}
          recyclingKey={uri}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  box: {
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
});
