import Constants from 'expo-constants';
import { ScrollView, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { MaxContentWidth } from '@/constants/theme';
import { pills } from '@/data/pills';
import { useTheme } from '@/hooks/use-theme';

function Section({ title, children }: { title: string; children: string }) {
  const theme = useTheme();
  return (
    <View style={[styles.card, { backgroundColor: theme.backgroundElement }]}>
      <ThemedText style={styles.title}>{title}</ThemedText>
      <ThemedText themeColor="textSecondary" style={styles.body}>
        {children}
      </ThemedText>
    </View>
  );
}

export default function SettingsScreen() {
  const theme = useTheme();
  return (
    <ScrollView
      style={{ backgroundColor: theme.background }}
      contentInsetAdjustmentBehavior="automatic"
      contentContainerStyle={styles.content}>
      <Section title="안내">
        알약 찾기의 결과는 참고용이에요. 약을 먹기 전에는 반드시 약사나 의사에게 확인하세요.
      </Section>
      <Section title="데이터 출처">
        {`식품의약품안전처 의약품 낱알식별 정보 (공공데이터포털)\n약 ${pills.length.toLocaleString()}개 품목`}
      </Section>
      <Section title="앱 정보">{`버전 ${Constants.expoConfig?.version ?? '-'}`}</Section>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: {
    padding: 20,
    gap: 12,
    width: '100%',
    maxWidth: MaxContentWidth,
    alignSelf: 'center',
  },
  card: {
    padding: 16,
    borderRadius: 24,
    gap: 6,
  },
  title: {
    fontSize: 15,
    lineHeight: 21,
    fontWeight: 700,
  },
  body: {
    fontSize: 14,
    lineHeight: 21,
  },
});
