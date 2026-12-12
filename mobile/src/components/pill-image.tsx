import { Image } from 'expo-image';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { ThemedText } from '@/components/themed-text';

type Props = {
  uri?: string;
  /** 사진을 칸에 꽉 채울지(목록), 잘리지 않게 다 보여 줄지(상세) */
  fit: 'cover' | 'contain';
  /** 사진을 받는 동안 보여 줄 알약 그림 크기 */
  placeholderSize: number;
  style?: StyleProp<ViewStyle>;
};

/**
 * 식약처 제품 사진. 사진 서버가 느려서 처음 받을 때 몇 초 걸리므로,
 * 사진이 뜨기 전까지는 밑에 깔아 둔 알약 그림이 보이게 한다.
 */
export function PillImage({ uri, fit, placeholderSize, style }: Props) {
  return (
    <View style={[styles.box, style]}>
      <ThemedText style={{ fontSize: placeholderSize, lineHeight: placeholderSize * 1.2, opacity: 0.35 }}>
        💊
      </ThemedText>
      {uri && (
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
