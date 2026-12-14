import { Pressable, StyleSheet, View } from 'react-native';

import { useTheme } from '@/hooks/use-theme';

type Props = {
  label: string;
  value: boolean;
  onChange: (value: boolean) => void;
};

/** 시안의 켜기·끄기 스위치 (44×26). iOS 기본 스위치는 버전마다 크기가 달라 줄이 어긋나서 직접 그린다. */
export function Toggle({ label, value, onChange }: Props) {
  const theme = useTheme();
  return (
    <Pressable
      accessibilityRole="switch"
      accessibilityLabel={label}
      accessibilityState={{ checked: value }}
      onPress={() => onChange(!value)}
      hitSlop={10}
      style={[styles.track, { backgroundColor: value ? theme.accentFill : theme.toggleOff }]}>
      <View style={[styles.knob, { left: value ? 21 : 3 }]} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  track: {
    width: 44,
    height: 26,
    borderRadius: 13,
  },
  knob: {
    position: 'absolute',
    top: 3,
    width: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: '#FFFFFF',
    boxShadow: '0 1px 2px rgba(0, 0, 0, 0.2)',
  },
});
