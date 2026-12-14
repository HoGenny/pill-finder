import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Linking, Platform, Pressable, StyleSheet, View } from 'react-native';
import MapView, { Marker } from 'react-native-maps';

import { Icon } from '@/components/icon';
import { TabScreen } from '@/components/tab-screen';
import { ThemedText } from '@/components/themed-text';
import { useTheme } from '@/hooks/use-theme';
import { refreshLocation, requestLocation, useLocation } from '@/lib/location';
import {
  describe,
  hasPharmacyData,
  nearby,
  PHARMACY_SOURCE,
  type Filter,
  type Nearby,
  type Pharmacy,
} from '@/lib/pharmacies';

const FILTERS: { key: Filter; label: string }[] = [
  { key: 'open', label: '지금 영업 중' },
  { key: 'late', label: '심야' },
  { key: 'holiday', label: '휴일' },
  { key: 'all', label: '가까운 순' },
];

const MAP_DELTA = 0.012;
const MAP_PINS = 15;
/** 목록을 한 번에 이만큼씩 보여 준다 ("더 보기") */
const PAGE = 30;
const RADIUS = 5000;

const COUNT_LABEL: Record<Filter, string> = {
  open: '지금 영업 중인 약국',
  late: '오늘 밤 22시 넘어서까지 여는 약국',
  holiday: '일요일·공휴일에 여는 약국',
  all: '약국',
};

/** 1분마다, 그리고 탭에 돌아올 때마다 영업 여부를 다시 계산한다. */
function useNow(): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(timer);
  }, []);
  useFocusEffect(
    useCallback(() => {
      setNow(new Date());
    }, []),
  );
  return now;
}

function openDirections(pharmacy: Pharmacy) {
  const { lat, lon } = pharmacy;
  const name = encodeURIComponent(pharmacy.name);
  const system =
    Platform.OS === 'ios'
      ? `http://maps.apple.com/?daddr=${lat},${lon}&q=${name}&dirflg=w`
      : `geo:${lat},${lon}?q=${lat},${lon}(${name})`;
  Alert.alert(pharmacy.name, '어느 지도로 길을 찾을까요?', [
    { text: Platform.OS === 'ios' ? 'Apple 지도' : '지도 앱', onPress: () => Linking.openURL(system) },
    { text: '카카오맵', onPress: () => Linking.openURL(`https://map.kakao.com/link/to/${name},${lat},${lon}`) },
    { text: '취소', style: 'cancel' },
  ]);
}

function call(tel: string) {
  Linking.openURL(`tel:${tel.replace(/[^0-9+]/g, '')}`);
}

export default function PharmacyScreen() {
  const location = useLocation();
  // 탭에 돌아올 때 위치를 새로 잡는다 (1분 안에 잡았으면 그대로). 설정에서 권한을 켜고 돌아온 경우도 여기서 반영된다.
  useFocusEffect(
    useCallback(() => {
      refreshLocation(60_000);
    }, []),
  );

  let body;
  if (!hasPharmacyData) {
    body = <Message title="약국 정보를 준비하고 있어요" text="곧 내 주변 약국과 영업시간을 보여 드릴게요." />;
  } else if (location.status === 'checking') {
    body = <ActivityIndicator style={styles.loading} />;
  } else if (location.status === 'undetermined') {
    body = (
      <Message
        title="내 위치를 허용해 주세요"
        text="가까운 약국과 거리를 알려 드리는 데만 쓰고, 위치는 저장하지 않아요."
        action="위치 허용하기"
        onAction={requestLocation}
      />
    );
  } else if (location.status === 'denied') {
    body = (
      <Message
        title="위치 권한이 꺼져 있어요"
        text="설정에서 위치를 '앱을 사용하는 동안'으로 바꾸면 가까운 약국을 찾아 드려요."
        action="설정 열기"
        onAction={() => Linking.openSettings()}
      />
    );
  } else if (location.status === 'unavailable') {
    body = (
      <Message
        title="위치를 찾지 못했어요"
        text="잠시 뒤 다시 시도해 주세요."
        action="다시 찾기"
        onAction={() => refreshLocation()}
      />
    );
  } else if (!location.coords) {
    body = <Message title="내 위치를 찾고 있어요" text="잠시만 기다려 주세요." />;
  } else {
    body = <Nearest lat={location.coords.lat} lon={location.coords.lon} />;
  }

  return <TabScreen title="지금 문 연 곳">{body}</TabScreen>;
}

function Nearest({ lat, lon }: { lat: number; lon: number }) {
  const theme = useTheme();
  const now = useNow();
  const map = useRef<MapView>(null);
  const [filter, setFilter] = useState<Filter>('open');
  const [selected, setSelected] = useState<number | null>(null);
  const [shown, setShown] = useState(PAGE);
  // 5km 안에서 조건에 맞는 약국 전부 (가까운 순). 화면에는 shown곳까지만 그린다.
  const all = useMemo(
    () => nearby(lat, lon, now, { filter, limit: Infinity, radius: RADIUS }),
    [lat, lon, now, filter],
  );
  const list = all.slice(0, shown);

  const changeFilter = (next: Filter) => {
    setFilter(next);
    setShown(PAGE);
  };

  // 위치가 더 정확해지면 지도도 따라간다 (처음 위치는 initialRegion).
  useEffect(() => {
    map.current?.animateToRegion(
      { latitude: lat, longitude: lon, latitudeDelta: MAP_DELTA, longitudeDelta: MAP_DELTA },
      300,
    );
  }, [lat, lon]);

  const select = (item: Nearby) => {
    setSelected(item.pharmacy.id === selected ? null : item.pharmacy.id);
    map.current?.animateToRegion(
      {
        latitude: item.pharmacy.lat,
        longitude: item.pharmacy.lon,
        latitudeDelta: MAP_DELTA,
        longitudeDelta: MAP_DELTA,
      },
      300,
    );
  };

  return (
    <>
      <View style={styles.filters}>
        {FILTERS.map(({ key, label }) => {
          const on = filter === key;
          return (
            <Pressable
              key={key}
              accessibilityRole="button"
              accessibilityState={{ selected: on }}
              onPress={() => changeFilter(key)}
              style={[
                styles.filter,
                on
                  ? { backgroundColor: theme.accentSoft, borderColor: theme.accent }
                  : { backgroundColor: theme.backgroundElement, borderColor: theme.border },
              ]}>
              <ThemedText style={[styles.filterText, { color: on ? theme.accent : theme.textSecondary }]}>
                {label}
              </ThemedText>
            </Pressable>
          );
        })}
      </View>

      <View style={[styles.mapBox, { backgroundColor: theme.backgroundElement }]}>
        <MapView
          ref={map}
          style={StyleSheet.absoluteFill}
          initialRegion={{ latitude: lat, longitude: lon, latitudeDelta: MAP_DELTA, longitudeDelta: MAP_DELTA }}
          showsUserLocation
          showsPointsOfInterests={false}
          toolbarEnabled={false}>
          {list.slice(0, MAP_PINS).map((item) => {
            const on = item.pharmacy.id === selected;
            return (
              <Marker
                key={item.pharmacy.id}
                coordinate={{ latitude: item.pharmacy.lat, longitude: item.pharmacy.lon }}
                title={item.pharmacy.name}
                description={describe(item)}
                pinColor={on ? theme.accent : theme.textSecondary}
                onPress={() => setSelected(item.pharmacy.id)}
              />
            );
          })}
        </MapView>
      </View>

      {list.length === 0 ? (
        <Message
          title="조건에 맞는 약국이 없어요"
          text="5km 안에서 찾았어요. 다른 조건을 골라 보세요."
          action={filter === 'all' ? undefined : '가까운 순으로 보기'}
          onAction={() => changeFilter('all')}
        />
      ) : (
        <>
          <ThemedText themeColor="textSecondary" style={styles.count}>
            5km 안 {COUNT_LABEL[filter]} {all.length.toLocaleString()}곳
          </ThemedText>
          {list.map((item) => (
            <Row
              key={item.pharmacy.id}
              item={item}
              selected={item.pharmacy.id === selected}
              onPress={() => select(item)}
            />
          ))}
          {all.length > list.length && (
            <Pressable
              accessibilityRole="button"
              onPress={() => setShown((n) => n + PAGE)}
              style={({ pressed }) => [
                styles.more,
                { backgroundColor: theme.backgroundElement, opacity: pressed ? 0.6 : 1 },
              ]}>
              <ThemedText style={[styles.smallButtonText, { color: theme.accent }]}>
                더 보기 ({(all.length - list.length).toLocaleString()}곳 남음)
              </ThemedText>
            </Pressable>
          )}
        </>
      )}

      <ThemedText themeColor="textSecondary" style={styles.footnote}>
        {PHARMACY_SOURCE}. 영업시간은 바뀔 수 있으니 가기 전에 전화로 확인하세요.
      </ThemedText>
    </>
  );
}

function Row({ item, selected, onPress }: { item: Nearby; selected: boolean; onPress: () => void }) {
  const theme = useTheme();
  const { pharmacy, status } = item;
  const tag = status.open
    ? status.late
      ? { label: '심야', color: theme.accent }
      : { label: '영업 중', color: theme.safe }
    : null;

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ expanded: selected }}
      onPress={onPress}
      style={[
        styles.row,
        { backgroundColor: theme.backgroundElement, borderColor: selected ? theme.accent : 'transparent' },
      ]}>
      <View style={styles.rowMain}>
        <View style={[styles.rowIcon, { backgroundColor: theme.accentSoft }]}>
          <Icon name="pin" color={theme.accent} />
        </View>
        <View style={styles.rowText}>
          <ThemedText numberOfLines={1} style={styles.rowName}>
            {pharmacy.name}
          </ThemedText>
          <ThemedText numberOfLines={1} themeColor="textSecondary" style={styles.rowSub}>
            {describe(item)}
            {tag && (
              <ThemedText style={[styles.rowSub, styles.rowTag, { color: tag.color }]}> · {tag.label}</ThemedText>
            )}
          </ThemedText>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${pharmacy.name} 길찾기`}
          onPress={() => openDirections(pharmacy)}
          hitSlop={6}
          style={({ pressed }) => [
            styles.smallButton,
            { backgroundColor: theme.accentSoft, opacity: pressed ? 0.6 : 1 },
          ]}>
          <ThemedText style={[styles.smallButtonText, { color: theme.accent }]}>길찾기</ThemedText>
        </Pressable>
      </View>
      {selected && (
        <View style={[styles.detail, { borderColor: theme.border }]}>
          <ThemedText themeColor="textSecondary" style={styles.rowSub}>
            {pharmacy.address}
          </ThemedText>
          {pharmacy.tel ? (
            <Pressable
              accessibilityRole="button"
              onPress={() => call(pharmacy.tel)}
              hitSlop={6}
              style={({ pressed }) => [
                styles.smallButton,
                styles.phoneButton,
                { backgroundColor: theme.accentSoft, opacity: pressed ? 0.6 : 1 },
              ]}>
              <ThemedText style={[styles.smallButtonText, { color: theme.accent }]}>전화 {pharmacy.tel}</ThemedText>
            </Pressable>
          ) : null}
        </View>
      )}
    </Pressable>
  );
}

function Message({
  title,
  text,
  action,
  onAction,
}: {
  title: string;
  text: string;
  action?: string;
  onAction?: () => void;
}) {
  const theme = useTheme();
  return (
    <View style={[styles.message, { backgroundColor: theme.backgroundElement }]}>
      <View style={[styles.rowIcon, { backgroundColor: theme.accentSoft }]}>
        <Icon name="pin" color={theme.accent} />
      </View>
      <ThemedText style={styles.messageTitle}>{title}</ThemedText>
      <ThemedText themeColor="textSecondary" style={styles.messageText}>
        {text}
      </ThemedText>
      {action && onAction && (
        <Pressable
          accessibilityRole="button"
          onPress={onAction}
          style={({ pressed }) => [
            styles.messageButton,
            { backgroundColor: theme.accent, opacity: pressed ? 0.8 : 1 },
          ]}>
          <ThemedText style={[styles.messageButtonText, { color: theme.onAccent }]}>{action}</ThemedText>
        </Pressable>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  loading: {
    marginTop: 40,
  },
  filters: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  filter: {
    height: 36,
    paddingHorizontal: 12,
    borderRadius: 12,
    borderWidth: 1.5,
    justifyContent: 'center',
  },
  filterText: {
    fontSize: 13,
    fontWeight: 500,
  },
  mapBox: {
    height: 200,
    borderRadius: 24,
    overflow: 'hidden',
  },
  row: {
    borderRadius: 20,
    borderWidth: 1.5,
    paddingLeft: 14,
    paddingRight: 12,
  },
  rowMain: {
    minHeight: 76,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  rowIcon: {
    width: 44,
    height: 44,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rowText: {
    flex: 1,
    minWidth: 0,
    gap: 1,
  },
  rowName: {
    fontSize: 15,
    fontWeight: 700,
  },
  rowSub: {
    fontSize: 12.5,
    lineHeight: 18,
  },
  rowTag: {
    fontWeight: 700,
  },
  smallButton: {
    height: 36,
    paddingHorizontal: 12,
    borderRadius: 12,
    justifyContent: 'center',
  },
  phoneButton: {
    alignSelf: 'flex-start',
  },
  smallButtonText: {
    fontSize: 13,
    fontWeight: 700,
  },
  detail: {
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: 10,
    paddingBottom: 14,
    gap: 10,
  },
  message: {
    borderRadius: 24,
    padding: 20,
    gap: 6,
    alignItems: 'flex-start',
  },
  messageTitle: {
    marginTop: 8,
    fontSize: 17,
    fontWeight: 700,
  },
  messageText: {
    fontSize: 14,
    lineHeight: 21,
  },
  messageButton: {
    marginTop: 10,
    height: 44,
    paddingHorizontal: 18,
    borderRadius: 14,
    justifyContent: 'center',
  },
  messageButtonText: {
    fontSize: 15,
    fontWeight: 700,
  },
  count: {
    fontSize: 13,
    fontWeight: 700,
    paddingHorizontal: 4,
    paddingTop: 4,
  },
  more: {
    height: 48,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  footnote: {
    fontSize: 12,
    lineHeight: 18,
    paddingHorizontal: 4,
  },
});
