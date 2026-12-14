import * as Location from 'expo-location';
import { useSyncExternalStore } from 'react';
import { AppState } from 'react-native';

type Coords = { lat: number; lon: number };

export type LocationState =
  | { status: 'checking' }
  | { status: 'undetermined' }
  | { status: 'denied' }
  /** 기기 전체의 위치 서비스가 꺼져 있다. 앱 권한과 상관없이 설정에서 켜야 한다. */
  | { status: 'servicesOff' }
  | { status: 'unavailable' }
  /** approximate: '정확한 위치'가 꺼져 있어 몇 km까지 어긋날 수 있는 대략적인 위치다. */
  | { status: 'granted'; coords?: Coords; locating: boolean; approximate: boolean };

/** 권한과 위치 서비스를 함께 본 결과 */
type Access = { status: 'granted'; approximate: boolean } | { status: 'undetermined' | 'denied' | 'servicesOff' };

/** 현재 위치는 기기에 저장하지 않고 앱이 켜져 있는 동안만 기억한다. */
let state: LocationState = { status: 'checking' };
let fixedAt = 0;
const listeners = new Set<() => void>();

function set(next: LocationState) {
  state = next;
  listeners.forEach((l) => l());
}

export function useLocation(): LocationState {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => state,
  );
}

async function servicesEnabled(): Promise<boolean> {
  try {
    return await Location.hasServicesEnabledAsync();
  } catch {
    // 알 수 없으면 켜져 있다고 보고 위치를 잡아 본다.
    return true;
  }
}

/** 위치 서비스, 앱 권한, 정확한 위치를 차례로 본다. permission을 주면 권한은 다시 묻지 않는다. */
async function readAccess(permission?: Location.LocationPermissionResponse): Promise<Access> {
  const [response, services] = await Promise.all([
    permission ?? Location.getForegroundPermissionsAsync(),
    servicesEnabled(),
  ]);
  if (!services) return { status: 'servicesOff' };
  if (response.status === 'granted') {
    // iOS '정확한 위치' 끔 → reduced, 안드로이드 '대략적인 위치'만 허용 → coarse
    const approximate = response.ios?.accuracy === 'reduced' || response.android?.accuracy === 'coarse';
    return { status: 'granted', approximate };
  }
  return { status: response.status === 'denied' ? 'denied' : 'undetermined' };
}

async function locate(approximate: boolean) {
  const prev = state.status === 'granted' ? state.coords : undefined;
  // 대략적인 위치에서 정확한 위치로 바뀌는 중이면, 새 위치를 잡을 때까지는 예전 위치를 대략으로 보여 준다.
  const prevApproximate = state.status === 'granted' && !!prev && state.approximate;
  set({ status: 'granted', coords: prev, locating: true, approximate: approximate || prevApproximate });
  try {
    // 마지막으로 알던 위치를 먼저 보여 주고, 정확한 위치로 바꾼다.
    const last = prev ? null : await Location.getLastKnownPositionAsync();
    if (last) set({ status: 'granted', coords: toCoords(last), locating: true, approximate });
    const now = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
    fixedAt = Date.now();
    set({ status: 'granted', coords: toCoords(now), locating: false, approximate });
  } catch {
    // 권한을 거두었거나 위치 서비스를 껐으면 예전 위치를 버린다. 잠깐의 오류일 때만 예전 위치를 그대로 둔다.
    const access = await readAccess().catch(() => null);
    if (access && access.status !== 'granted') {
      set({ status: access.status });
      return;
    }
    if (state.status === 'granted' && state.coords) set({ ...state, locating: false });
    else set({ status: 'unavailable' });
  }
}

function toCoords(position: Location.LocationObject) {
  return { lat: position.coords.latitude, lon: position.coords.longitude };
}

let watching = false;
/** 설정에서 권한·정확한 위치·위치 서비스를 바꾸고 앱으로 돌아오면 바로 반영한다. */
function watchAppState() {
  if (watching) return;
  watching = true;
  AppState.addEventListener('change', (next) => {
    if (next === 'active') refreshLocation(60_000);
  });
}

/** 권한이 이미 있으면 위치를 잡고, 없으면 묻지 않고 상태만 알려 준다. */
export async function checkLocation() {
  watchAppState();
  let access: Access;
  try {
    access = await readAccess();
  } catch {
    // 권한을 읽지 못하면 'checking'에 멈추지 않게 한다. '다시 찾기'(refreshLocation)로 다시 본다.
    set({ status: 'unavailable' });
    return;
  }
  if (access.status === 'granted') return locate(access.approximate);
  set({ status: access.status });
}

let requesting = false;
/** 위치 권한을 묻고 위치를 잡는다. */
export async function requestLocation() {
  // 권한 창이 닫히며 앱이 다시 active가 될 때 refreshLocation이 끼어들지 않게 한다.
  requesting = true;
  let access: Access;
  try {
    const response = await Location.requestForegroundPermissionsAsync();
    access = await readAccess(response);
  } finally {
    requesting = false;
  }
  if (access.status === 'granted') return locate(access.approximate);
  // 허용하지 않았으면 다시 묻지 않고 설정으로 안내한다.
  set({ status: access.status === 'servicesOff' ? 'servicesOff' : 'denied' });
}

let refreshing = false;
/**
 * 다시 찾기. 화면에 돌아올 때 부른다. 권한과 위치 서비스는 매번 다시 보고,
 * 위치는 잡은 지 maxAge(ms)가 안 됐고 정확한 위치 설정도 그대로면 다시 잡지 않는다.
 */
export async function refreshLocation(maxAge = 0) {
  if (state.status === 'checking' || refreshing || requesting) return;
  if (state.status === 'granted' && state.locating) return;
  refreshing = true;
  const before = state;
  try {
    const access = await readAccess();
    // 그사이 다른 곳(권한 묻기 등)에서 상태가 바뀌었으면 그쪽을 따른다.
    if (state !== before) return;
    if (access.status !== 'granted') {
      set({ status: access.status });
      return;
    }
    if (state.status === 'granted') {
      if (state.locating) return;
      const fresh = !!state.coords && Date.now() - fixedAt < maxAge;
      if (fresh && state.approximate === access.approximate) return;
    }
    await locate(access.approximate);
  } catch {
    // 권한을 읽지 못했으면 지금 상태를 그대로 둔다.
  } finally {
    refreshing = false;
  }
}
