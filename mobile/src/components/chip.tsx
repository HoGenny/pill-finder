import { Pressable, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

type Props = {
  label: string;
  selected: boolean;
  onPress: () => void;
  /** 색 선택 칩이면 앞에 칠할 색 */
  swatch?: string;
};

export function Chip({ label, selected, onPress, swatch }: Props) {
  const theme = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected }}
      onPress={onPress}
      style={[
        styles.chip,
        {
          backgroundColor: selected ? theme.accentFill : theme.backgroundElement,
          borderColor: selected ? theme.accentFill : theme.border,
        },
      ]}>
      {swatch !== undefined && (
        <View
          style={[
            styles.swatch,
            { backgroundColor: swatch, borderColor: swatch === 'transparent' ? theme.textSecondary : theme.border },
            swatch === 'transparent' && styles.swatchClear,
          ]}
        />
      )}
      <ThemedText type="small" style={{ color: selected ? theme.onAccent : theme.text }}>
        {label}
      </ThemedText>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.one + 2,
    paddingHorizontal: Spacing.three - 4,
    paddingVertical: Spacing.two - 2,
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
  },
  swatch: {
    width: 14,
    height: 14,
    borderRadius: 7,
    borderWidth: 1,
  },
  swatchClear: {
    borderStyle: 'dashed',
  },
});
