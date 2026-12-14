import DateTimePicker from '@react-native-community/datetimepicker';
import { useState } from 'react';
import { Modal, Platform, Pressable, StyleSheet, TextInput, View } from 'react-native';

import { Button } from '@/components/button';
import { ThemedText } from '@/components/themed-text';
import { useTheme } from '@/hooks/use-theme';

function toDate(time: string): Date {
  const [h, m] = time.split(':').map(Number);
  const d = new Date();
  d.setHours(h, m, 0, 0);
  return d;
}

function toTime(date: Date): string {
  return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
}

type Props = {
  title: string;
  /** "08:00" */
  value: string | null;
  onDone: (time: string) => void;
  onClose: () => void;
};

/** 알림 시간 고르기. iOS는 아래에서 올라오는 시트, 안드로이드는 시스템 시계 창, 웹은 글자 입력. */
export function TimePicker({ title, value, onDone, onClose }: Props) {
  if (value === null) return null;
  if (Platform.OS === 'android') {
    return (
      <DateTimePicker
        value={toDate(value)}
        mode="time"
        onValueChange={(_, date) => onDone(toTime(date))}
        onDismiss={onClose}
      />
    );
  }
  return <TimeSheet key={value} title={title} value={value} onDone={onDone} onClose={onClose} />;
}

function TimeSheet({ title, value, onDone, onClose }: Props & { value: string }) {
  const theme = useTheme();
  const [picked, setPicked] = useState(value);
  return (
    <Modal transparent animationType="slide" onRequestClose={onClose}>
      <Pressable accessibilityLabel="닫기" style={styles.backdrop} onPress={onClose} />
      <View style={[styles.sheet, { backgroundColor: theme.backgroundElement }]}>
        <ThemedText style={styles.title}>{title}</ThemedText>
        {Platform.OS === 'web' ? (
          <TextInput
            value={picked}
            onChangeText={setPicked}
            placeholder="08:00"
            style={[styles.input, { color: theme.text, borderColor: theme.border }]}
          />
        ) : (
          <DateTimePicker
            value={toDate(picked)}
            mode="time"
            display="spinner"
            minuteInterval={5}
            locale="ko-KR"
            onValueChange={(_, date) => setPicked(toTime(date))}
          />
        )}
        <Button
          label="완료"
          onPress={() => (/^\d{1,2}:\d{2}$/.test(picked) ? onDone(picked.padStart(5, '0')) : onClose())}
        />
      </View>
    </Modal>
  );
}

/** "2026-12-15" → 그날 정오 (시간대가 바뀌어도 날짜가 밀리지 않게) */
function dayToDate(day: string): Date {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(y, m - 1, d, 12);
}

function dateToDay(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

type DateProps = {
  title: string;
  /** "2026-12-15" */
  value: string | null;
  onDone: (day: string) => void;
  onClose: () => void;
};

/** 날짜 고르기 (복약 알림 시작일). 시간 고르기와 같은 모양: iOS는 시트, 안드로이드는 시스템 달력 창, 웹은 글자 입력. */
export function DatePicker({ title, value, onDone, onClose }: DateProps) {
  if (value === null) return null;
  if (Platform.OS === 'android') {
    return (
      <DateTimePicker
        value={dayToDate(value)}
        mode="date"
        onValueChange={(_, date) => onDone(dateToDay(date))}
        onDismiss={onClose}
      />
    );
  }
  return <DateSheet key={value} title={title} value={value} onDone={onDone} onClose={onClose} />;
}

function DateSheet({ title, value, onDone, onClose }: DateProps & { value: string }) {
  const theme = useTheme();
  const [picked, setPicked] = useState(value);
  const valid = /^\d{4}-\d{2}-\d{2}$/.test(picked) && dateToDay(dayToDate(picked)) === picked;
  return (
    <Modal transparent animationType="slide" onRequestClose={onClose}>
      <Pressable accessibilityLabel="닫기" style={styles.backdrop} onPress={onClose} />
      <View style={[styles.sheet, { backgroundColor: theme.backgroundElement }]}>
        <ThemedText style={styles.title}>{title}</ThemedText>
        {Platform.OS === 'web' ? (
          <TextInput
            value={picked}
            onChangeText={setPicked}
            placeholder="2026-12-15"
            style={[styles.input, { color: theme.text, borderColor: theme.border }]}
          />
        ) : (
          <DateTimePicker
            value={dayToDate(picked)}
            mode="date"
            display="spinner"
            locale="ko-KR"
            onValueChange={(_, date) => setPicked(dateToDay(date))}
          />
        )}
        <Button label="완료" onPress={() => (valid ? onDone(picked) : onClose())} />
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.3)',
  },
  sheet: {
    padding: 20,
    paddingBottom: 40,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    gap: 8,
  },
  title: {
    fontSize: 17,
    lineHeight: 24,
    fontWeight: 700,
    textAlign: 'center',
  },
  input: {
    minHeight: 48,
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: 14,
    fontSize: 18,
    textAlign: 'center',
  },
});
