import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Icon } from '@/components/icon';
import { ThemedText } from '@/components/themed-text';
import { MaxContentWidth } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { completeSignup, getAuth, signOut, useAuth } from '@/lib/auth';
import { ensurePermission } from '@/lib/notifications';

type Doc = 'terms' | 'privacy' | 'health';
const REQUIRED: { key: Doc; label: string }[] = [
  { key: 'terms', label: '이용약관' },
  { key: 'privacy', label: '개인정보 처리방침' },
  { key: 'health', label: '건강 정보(민감정보) 수집·이용' },
];

function Checkbox({ checked }: { checked: boolean }) {
  const theme = useTheme();
  return (
    <View
      style={[
        styles.checkbox,
        checked ? { backgroundColor: theme.accent, borderColor: theme.accent } : { borderColor: theme.toggleOff },
      ]}>
      {checked && <Icon name="check" size={16} color={theme.onAccent} strokeWidth={2.6} />}
    </View>
  );
}

export default function SignupScreen() {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const auth = useAuth();
  const [nickname, setNickname] = useState(auth.status === 'needsSignup' ? auth.suggestedName : '');
  const [agreed, setAgreed] = useState<Record<Doc, boolean>>({ terms: false, privacy: false, health: false });
  const [reminders, setReminders] = useState(true);
  const [saving, setSaving] = useState(false);

  // 가입을 마치지 않고 화면을 나가면 로그인도 되돌린다 (동의 없이 계정에 저장하지 않도록).
  useEffect(
    () => () => {
      if (getAuth().status === 'needsSignup') signOut();
    },
    [],
  );

  if (auth.status !== 'needsSignup') {
    return <View style={{ flex: 1, backgroundColor: theme.background }} />;
  }

  const name = nickname.trim();
  const allRequired = REQUIRED.every((d) => agreed[d.key]);
  const all = allRequired && reminders;
  const canSubmit = name.length > 0 && allRequired && !saving;
  const providerName = auth.provider === 'kakao' ? '카카오' : 'Apple';

  function toggleAll() {
    const next = !all;
    setAgreed({ terms: next, privacy: next, health: next });
    setReminders(next);
  }

  async function submit() {
    setSaving(true);
    try {
      await completeSignup({ nickname: name, reminderOptIn: reminders });
      if (reminders) await ensurePermission();
      if (router.canGoBack()) router.back();
    } catch (err) {
      Alert.alert('가입하지 못했어요', err instanceof Error ? err.message : '잠시 뒤에 다시 해 주세요.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <KeyboardAvoidingView
      style={[styles.screen, { backgroundColor: theme.background }]}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled">
        <View style={styles.heading}>
          <ThemedText style={styles.title}>거의 다 됐어요</ThemedText>
          <ThemedText themeColor="textSecondary" style={styles.subtitle}>
            닉네임을 정하고 약관에 동의하면 가입이 끝나요.
          </ThemedText>
        </View>

        <View style={[styles.provider, { backgroundColor: theme.backgroundElement }]}>
          <View style={[styles.providerIcon, { borderColor: theme.accent }]}>
            <Icon name="check" size={14} color={theme.accent} strokeWidth={2.8} />
          </View>
          <ThemedText style={styles.providerText}>{providerName} 계정으로 가입해요</ThemedText>
          <Pressable
            accessibilityRole="button"
            onPress={async () => {
              await signOut();
              router.replace('/login');
            }}
            hitSlop={8}>
            <ThemedText themeColor="textSecondary" style={styles.link}>
              바꾸기
            </ThemedText>
          </Pressable>
        </View>

        <View style={styles.field}>
          <ThemedText style={styles.label}>닉네임</ThemedText>
          <TextInput
            value={nickname}
            onChangeText={setNickname}
            placeholder="앱에서 부를 이름"
            placeholderTextColor={theme.textSecondary}
            maxLength={20}
            returnKeyType="done"
            style={[
              styles.input,
              { backgroundColor: theme.backgroundElement, borderColor: theme.border, color: theme.text },
            ]}
          />
        </View>

        <View style={[styles.consents, { backgroundColor: theme.backgroundElement }]}>
          <Pressable
            accessibilityRole="checkbox"
            accessibilityState={{ checked: all }}
            onPress={toggleAll}
            style={[styles.allRow, { borderColor: theme.border }]}>
            <Checkbox checked={all} />
            <ThemedText style={styles.allLabel}>전체 동의</ThemedText>
          </Pressable>
          {REQUIRED.map((doc) => (
            <View key={doc.key} style={styles.row}>
              <Pressable
                accessibilityRole="checkbox"
                accessibilityState={{ checked: agreed[doc.key] }}
                accessibilityLabel={`필수 ${doc.label}`}
                onPress={() => setAgreed((a) => ({ ...a, [doc.key]: !a[doc.key] }))}
                style={styles.rowMain}>
                <Checkbox checked={agreed[doc.key]} />
                <ThemedText style={styles.rowLabel} numberOfLines={1}>
                  <ThemedText style={[styles.rowLabel, styles.required, { color: theme.accent }]}>필수 </ThemedText>
                  {doc.label}
                </ThemedText>
              </Pressable>
              <Pressable
                accessibilityRole="link"
                accessibilityLabel={`${doc.label} 보기`}
                onPress={() => router.push({ pathname: '/terms/[doc]', params: { doc: doc.key } })}
                hitSlop={8}>
                <ThemedText themeColor="textSecondary" style={styles.link}>
                  보기
                </ThemedText>
              </Pressable>
            </View>
          ))}
          <Pressable
            accessibilityRole="checkbox"
            accessibilityState={{ checked: reminders }}
            accessibilityLabel="선택 복약 알림 받기"
            onPress={() => setReminders((r) => !r)}
            style={[styles.row, styles.rowMain]}>
            <Checkbox checked={reminders} />
            <ThemedText style={styles.rowLabel}>
              <ThemedText themeColor="textSecondary" style={[styles.rowLabel, styles.required]}>
                선택{' '}
              </ThemedText>
              복약 알림 받기
            </ThemedText>
          </Pressable>
        </View>
      </ScrollView>

      <View style={[styles.footer, { paddingBottom: insets.bottom + 12 }]}>
        <Pressable
          accessibilityRole="button"
          disabled={!canSubmit}
          onPress={submit}
          style={({ pressed }) => [
            styles.submit,
            { backgroundColor: theme.accent, opacity: !canSubmit ? 0.4 : pressed ? 0.75 : 1 },
          ]}>
          {saving ? (
            <ActivityIndicator color={theme.onAccent} />
          ) : (
            <ThemedText style={[styles.submitLabel, { color: theme.onAccent }]}>가입하기</ThemedText>
          )}
        </Pressable>
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
  },
  content: {
    padding: 20,
    paddingTop: 12,
    gap: 12,
    width: '100%',
    maxWidth: MaxContentWidth,
    alignSelf: 'center',
  },
  heading: {
    gap: 4,
    paddingHorizontal: 4,
  },
  title: {
    fontSize: 22,
    lineHeight: 30,
    fontWeight: 800,
    letterSpacing: -0.5,
  },
  subtitle: {
    fontSize: 13.5,
    lineHeight: 20,
  },
  provider: {
    height: 56,
    paddingHorizontal: 16,
    borderRadius: 20,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  providerIcon: {
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  providerText: {
    flex: 1,
    fontSize: 15,
    fontWeight: 700,
  },
  link: {
    fontSize: 13,
    textDecorationLine: 'underline',
  },
  field: {
    gap: 6,
  },
  label: {
    paddingHorizontal: 4,
    fontSize: 13,
    fontWeight: 700,
  },
  input: {
    height: 52,
    paddingHorizontal: 16,
    borderWidth: 1.5,
    borderRadius: 16,
    fontSize: 15,
  },
  consents: {
    paddingVertical: 6,
    paddingHorizontal: 16,
    borderRadius: 24,
  },
  allRow: {
    height: 48,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  allLabel: {
    fontSize: 15,
    fontWeight: 700,
  },
  row: {
    minHeight: 40,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  rowMain: {
    flex: 1,
    minHeight: 40,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  rowLabel: {
    flexShrink: 1,
    fontSize: 14,
    lineHeight: 20,
  },
  required: {
    fontWeight: 700,
  },
  checkbox: {
    width: 22,
    height: 22,
    borderRadius: 6,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  footer: {
    paddingHorizontal: 20,
    paddingTop: 8,
    width: '100%',
    maxWidth: MaxContentWidth,
    alignSelf: 'center',
  },
  submit: {
    height: 56,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  submitLabel: {
    fontSize: 16,
    fontWeight: 700,
  },
});
