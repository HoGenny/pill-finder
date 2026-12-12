import { StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

/** 노란 안내 상자. 의료 정보 고지나 "예시 데이터" 안내에 쓴다. */
export function Notice({ children }: { children: string }) {
  const theme = useTheme();
  return (
    <View style={[styles.box, { backgroundColor: theme.warningBackground }]}>
      <ThemedText type="small" style={{ color: theme.warningText }}>
        {children}
      </ThemedText>
    </View>
  );
}

const styles = StyleSheet.create({
  box: {
    padding: Spacing.three - 4,
    borderRadius: 12,
  },
});
