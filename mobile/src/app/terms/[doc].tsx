import { Stack, useLocalSearchParams } from 'expo-router';
import { ScrollView, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { MaxContentWidth } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { LEGAL_DOCS, TERMS_VERSION } from '@/content/legal';

const DOCS = LEGAL_DOCS;

export default function TermsScreen() {
  const theme = useTheme();
  const { doc } = useLocalSearchParams<{ doc: string }>();
  const content = DOCS[doc] ?? DOCS.terms;
  return (
    <ScrollView
      style={{ backgroundColor: theme.background }}
      contentInsetAdjustmentBehavior="automatic"
      contentContainerStyle={styles.content}>
      <Stack.Screen options={{ title: content.title }} />
      {!content.undated && (
        <ThemedText themeColor="textSecondary" style={styles.version}>
          시행일 {TERMS_VERSION}
        </ThemedText>
      )}
      <View style={[styles.card, { backgroundColor: theme.backgroundElement }]}>
        {content.sections.map((section) => (
          <View key={section.title} style={styles.section}>
            <ThemedText style={styles.title}>{section.title}</ThemedText>
            <ThemedText themeColor="textSecondary" style={styles.body}>
              {section.body}
            </ThemedText>
          </View>
        ))}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: {
    padding: 20,
    gap: 10,
    width: '100%',
    maxWidth: MaxContentWidth,
    alignSelf: 'center',
  },
  version: {
    paddingHorizontal: 4,
    fontSize: 13,
  },
  card: {
    padding: 16,
    borderRadius: 24,
    gap: 16,
  },
  section: {
    gap: 4,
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
