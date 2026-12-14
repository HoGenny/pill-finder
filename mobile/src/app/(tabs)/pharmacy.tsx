import { useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Linking, Platform, Pressable, StyleSheet, View } from 'react-native';
import MapView, { Marker } from 'react-native-maps';

import { Icon } from '@/components/icon';
import { TabScreen } from '@/components/tab-screen';
import { ThemedText } from '@/components/themed-text';
import { useTheme } from '@/hooks/use-theme';
import { refreshLocation, requestLocation, useLocation } from '@/lib/location';
import { describeNearby, useNow } from '@/lib/pharmacy-distance';
import {
  closest,
  hasPharmacyData,
  holidaysCoverDate,
  isCovered,
  nearby,
  PHARMACY_SOURCE,
  type Filter,
  type Nearby,
  type Pharmacy,
} from '@/lib/pharmacies';

/** 켜고 끄는 필터. 여러 개를 켜면 모두 맞는 약국만 남는다. 아무것도 안 켜면 가까운 약국 전부. '심야'는 오늘 22시 넘어서까지 여는 약국. */
const FILTERS: { key: Filter; label: string; count: string }[] = [
  { key: 'open', label: '지금 영업 중', count: '지금 영업 중' },
  { key: 'late', label: '심야', count: '심야' },
  { key: 'holiday', label: '휴일', count: '휴일 영업' },
];

const MAP_DELTA = 0.012;
const MAP_PINS = 15;
/** 목록을 한 번에 이만큼씩 보여 준다 ("더 보기") */
const PAGE = 30;
const RADIUS = 5000;
/** 5km 안에 (켠 필터에 맞는) 약국이 하나도 없을 때 대신 보여 줄 가장 가까운 약국 수 */
const WIDE_COUNT = 10;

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
  // 전화가 없는 기기(iPad 등)에서는 열리지 않는다.
  Linking.openURL(`tel:${tel.replace(/[^0-9+]/g, '')}`).catch(() =>
    Alert.alert('전화를 걸 수 없어요', `이 기기에서는 전화를 걸 수 없어요.\n전화번호: ${tel}`),
  );
}

export default function PharmacyScreen() {
  const location = useLocation();
  // 홈의 "지금 문 연 가장 가까운 약국" 카드로 들어오면 open에 누른 시각이 온다 → 영업 중 필터를 켠다.
  const { open } = useLocalSearchParams<{ open?: string }>();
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
  } else if (location.status === 'servicesOff') {
    body = (
      <Message
        title="위치 서비스가 꺼져 있어요"
        text={
          Platform.OS === 'ios'
            ? "설정의 '개인정보 보호 및 보안 > 위치 서비스'를 켜면 가까운 약국을 찾아 드려요."
            : '기기 설정에서 위치를 켜면 가까운 약국을 찾아 드려요.'
        }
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
    body = (
      <Nearest
        lat={location.coords.lat}
        lon={location.coords.lon}
        approximate={location.approximate}
        openRequest={open}
      />
    );
  }

  return <TabScreen title="내 주변 약국">{body}</TabScreen>;
}

function Nearest({
  lat,
  lon,
  approximate,
  openRequest,
}: {
  lat: number;
  lon: number;
  /** '정확한 위치'가 꺼져 있어 위치가 몇 km까지 어긋날 수 있다 → 거리를 대략으로만 보여 준다. */
  approximate: boolean;
  openRequest?: string;
}) {
  const theme = useTheme();
  const now = useNow();
  const map = useRef<MapView>(null);
  const [filters, setFilters] = useState<Filter[]>(openRequest ? ['open'] : []);
  const [selected, setSelected] = useState<number | null>(null);
  const [shown, setShown] = useState(PAGE);
  // COVERAGE_RADIUS(80km) 안에 약국이 하나도 없으면 약국 정보가 없는 곳(한국 밖)이다.
  const covered = useMemo(() => isCovered(lat, lon), [lat, lon]);
  // 5km 안에서 켠 필터에 맞는 약국 전부 (가까운 순).
  const inRadius = useMemo(
    () => nearby(lat, lon, now, { filters, limit: Infinity, radius: RADIUS }),
    [lat, lon, now, filters],
  );
  // 5km 안에 (켠 필터에 맞는) 약국이 없으면(밤, 군 지역 등) 더 먼 곳까지 같은 조건으로 가장 가까운 약국을 찾는다.
  const widened = covered && inRadius.length === 0;
  const all = useMemo(
    () => (widened ? closest(lat, lon, now, { filters, limit: WIDE_COUNT }) : inRadius),
    [widened, lat, lon, now, filters, inRadius],
  );
  // 화면에는 shown곳까지만 그린다.
  const list = all.slice(0, shown);
  // 지도에는 앞쪽 MAP_PINS곳만 핀을 꽂는다. 그 뒤의 약국을 고르면 그 약국 핀도 꽂는다.
  const pins = list.slice(0, MAP_PINS);
  const picked = list.find((item) => item.pharmacy.id === selected);
  if (picked && !pins.includes(picked)) pins.push(picked);
  // 넓혀 보여 줄 때는 지도에 내 위치와 가장 가까운 약국이 함께 들어오게 한다.
  const focus = widened ? all[0]?.pharmacy : undefined;

  const changeFilters = (next: Filter[]) => {
    setFilters(next);
    setShown(PAGE);
  };
  const toggle = (key: Filter) =>
    changeFilters(filters.includes(key) ? filters.filter((f) => f !== key) : [...filters, key]);

  // 홈 카드로 다시 들어올 때마다(누른 시각이 바뀔 때) 영업 중 필터만 켠다.
  const [handledRequest, setHandledRequest] = useState(openRequest);
  if (openRequest !== handledRequest) {
    setHandledRequest(openRequest);
    if (openRequest) changeFilters(['open']);
  }

  // 앱에 담긴 공휴일 목록이 올해를 담고 있지 않으면 설날 같은 날도 평일로 계산된다.
  const holidaysKnown = holidaysCoverDate(now);

  const countLabel = FILTERS.filter((f) => filters.includes(f.key))
    .map((f) => f.count)
    .join(' · ');

  // 위치가 더 정확해지면 지도도 따라간다 (처음 위치는 initialRegion).
  useEffect(() => {
    if (focus) {
      map.current?.fitToCoordinates(
        [
          { latitude: lat, longitude: lon },
          { latitude: focus.lat, longitude: focus.lon },
        ],
        { edgePadding: { top: 40, right: 40, bottom: 40, left: 40 }, animated: true },
      );
      return;
    }
    map.current?.animateToRegion(
      { latitude: lat, longitude: lon, latitudeDelta: MAP_DELTA, longitudeDelta: MAP_DELTA },
      300,
    );
  }, [lat, lon, focus]);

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

  if (!covered) {
    return (
      <>
        <Message
          title="알록의 약국 정보는 대한민국 약국만 담고 있어요"
          text="지금 계신 곳 근처에는 담긴 약국이 없어요. 한국에서 열면 가까운 약국과 영업시간을 지도와 함께 보여 드려요."
        />
        <ThemedText themeColor="textSecondary" style={styles.footnote}>
          {PHARMACY_SOURCE}.
        </ThemedText>
      </>
    );
  }

  return (
    <>
      {approximate && <ApproximateNotice />}
      <View style={styles.filters}>
        {FILTERS.map(({ key, label }) => {
          const on = filters.includes(key);
          return (
            <Pressable
              key={key}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: on }}
              onPress={() => toggle(key)}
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
      {!holidaysKnown && (
        <ThemedText themeColor="textSecondary" style={styles.footnote}>
          공휴일 정보가 오래됐어요. 공휴일 영업시간은 약국에 확인해 주세요.
        </ThemedText>
      )}

      <View style={[styles.mapBox, { backgroundColor: theme.backgroundElement }]}>
        <MapView
          ref={map}
          style={StyleSheet.absoluteFill}
          initialRegion={{ latitude: lat, longitude: lon, latitudeDelta: MAP_DELTA, longitudeDelta: MAP_DELTA }}
          showsUserLocation
          showsPointsOfInterests={false}
          toolbarEnabled={false}>
          {pins.map((item) => {
            const on = item.pharmacy.id === selected;
            return (
              <Marker
                key={item.pharmacy.id}
                coordinate={{ latitude: item.pharmacy.lat, longitude: item.pharmacy.lon }}
                title={item.pharmacy.name}
                description={describeNearby(item, approximate)}
                pinColor={on ? theme.accent : theme.textSecondary}
                onPress={() => setSelected(item.pharmacy.id)}
              />
            );
          })}
        </MapView>
      </View>

      {list.length === 0 ? (
        // 5km 안이 비면 더 먼 곳까지 넓혀 찾으므로, 여기는 필터를 켜고 넓혀도 없을 때만 온다.
        <Message
          title="조건에 맞는 약국이 없어요"
          text="더 먼 곳까지 찾아봤지만 없었어요. 다른 조건을 골라 보세요."
          action="필터 모두 끄기"
          onAction={() => changeFilters([])}
        />
      ) : (
        <>
          <ThemedText themeColor="textSecondary" style={styles.count}>
            {widened
              ? countLabel
                ? `5km 안에 ${countLabel} 약국이 없어서 더 먼 곳까지 찾았어요`
                : '5km 안에는 없어서 가장 가까운 약국을 보여 드려요'
              : `5km 안 ${countLabel ? `${countLabel} ` : ''}약국 ${all.length.toLocaleString()}곳`}
          </ThemedText>
          {list.map((item) => (
            <Row
              key={item.pharmacy.id}
              item={item}
              approximate={approximate}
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

function Row({
  item,
  approximate,
  selected,
  onPress,
}: {
  item: Nearby;
  approximate: boolean;
  selected: boolean;
  onPress: () => void;
}) {
  const theme = useTheme();
  const { pharmacy, status } = item;
  // 열려 있으면 늘 '영업 중'. 늦게까지 여는지는 '심야' 필터와 닫는 시각으로 알 수 있다.
  const tag = status.open ? { label: '영업 중', color: theme.safe } : null;

  // 펼치기(약국 정보)와 길찾기·전화 버튼을 형제로 둔다. 버튼을 감싼 Pressable은 iOS VoiceOver에서 하나로 묶여 버튼에 닿을 수 없다.
  return (
    <View
      style={[
        styles.row,
        { backgroundColor: theme.backgroundElement, borderColor: selected ? theme.accent : 'transparent' },
      ]}>
      <View style={styles.rowMain}>
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ expanded: selected }}
          accessibilityHint={selected ? '주소와 전화번호를 접어요' : '주소와 전화번호를 펼쳐요'}
          onPress={onPress}
          style={styles.rowInfo}>
          <View style={[styles.rowIcon, { backgroundColor: theme.accentSoft }]}>
            <Icon name="pin" color={theme.accent} />
          </View>
          <View style={styles.rowText}>
            <ThemedText numberOfLines={1} style={styles.rowName}>
              {pharmacy.name}
            </ThemedText>
            {/* 큰 글씨에서 영업 상태가 잘리지 않게 두 줄까지 */}
            <ThemedText numberOfLines={2} themeColor="textSecondary" style={styles.rowSub}>
              {describeNearby(item, approximate)}
              {tag && (
                <ThemedText style={[styles.rowSub, styles.rowTag, { color: tag.color }]}> · {tag.label}</ThemedText>
              )}
            </ThemedText>
          </View>
        </Pressable>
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
              accessibilityLabel={`${pharmacy.name} 전화 ${pharmacy.tel}`}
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
    </View>
  );
}

/** '정확한 위치'가 꺼져 있을 때 목록 위에 띄우는 안내 */
function ApproximateNotice() {
  const theme = useTheme();
  return (
    <View style={[styles.notice, { backgroundColor: theme.warningBackground }]}>
      <ThemedText style={[styles.noticeText, { color: theme.warningText }]}>
        정확한 위치가 꺼져 있어 거리와 가까운 순서가 정확하지 않아요.
      </ThemedText>
      <Pressable
        accessibilityRole="button"
        onPress={() => Linking.openSettings()}
        hitSlop={6}
        style={({ pressed }) => [styles.noticeButton, { borderColor: theme.warningText, opacity: pressed ? 0.6 : 1 }]}>
        <ThemedText style={[styles.smallButtonText, { color: theme.warningText }]}>설정 열기</ThemedText>
      </Pressable>
    </View>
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
            { backgroundColor: theme.accentFill, opacity: pressed ? 0.8 : 1 },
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
  // 높이 대신 최소 높이: 기본 글자 크기에서는 36 그대로, 글자를 키우면 늘어난다.
  filter: {
    minHeight: 36,
    paddingHorizontal: 12,
    paddingVertical: 4,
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
  // 줄 왼쪽 여백(row의 paddingLeft)과 위아래까지 눌리게 넓힌다.
  rowInfo: {
    flex: 1,
    alignSelf: 'stretch',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginLeft: -14,
    paddingLeft: 14,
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
    minHeight: 36,
    paddingHorizontal: 12,
    paddingVertical: 6,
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
    minHeight: 44,
    paddingHorizontal: 18,
    paddingVertical: 10,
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
    minHeight: 48,
    paddingVertical: 12,
    paddingHorizontal: 16,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  notice: {
    borderRadius: 16,
    padding: 14,
    gap: 10,
    alignItems: 'flex-start',
  },
  noticeText: {
    fontSize: 13,
    lineHeight: 19,
  },
  noticeButton: {
    minHeight: 32,
    paddingHorizontal: 12,
    paddingVertical: 3,
    borderRadius: 10,
    borderWidth: 1,
    justifyContent: 'center',
  },
  footnote: {
    fontSize: 12,
    lineHeight: 18,
    paddingHorizontal: 4,
  },
});
