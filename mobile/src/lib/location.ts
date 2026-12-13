import * as Location from 'expo-location';
import { useSyncExternalStore } from 'react';

export type LocationState =
  | { status: 'checking' }
  | { status: 'undetermined' }
  | { status: 'denied' }
  | { status: 'unavailable' }
  | { status: 'granted'; coords?: { lat: number; lon: number }; locating: boolean };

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

async function locate() {
  const prev = state.status === 'granted' ? state.coords : undefined;
  set({ status: 'granted', coords: prev, locating: true });
  try {
    // 마지막으로 알던 위치를 먼저 보여 주고, 정확한 위치로 바꾼다.
    const last = prev ? null : await Location.getLastKnownPositionAsync();
    if (last) set({ status: 'granted', coords: toCoords(last), locating: true });
    const now = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
    fixedAt = Date.now();
    set({ status: 'granted', coords: toCoords(now), locating: false });
  } catch {
    if (state.status === 'granted' && state.coords) set({ ...state, locating: false });
    else set({ status: 'unavailable' });
  }
}

function toCoords(position: Location.LocationObject) {
  return { lat: position.coords.latitude, lon: position.coords.longitude };
}

/** 권한이 이미 있으면 위치를 잡고, 없으면 묻지 않고 상태만 알려 준다. */
export async function checkLocation() {
  const { status } = await Location.getForegroundPermissionsAsync();
  if (status === 'granted') return locate();
  set({ status: status === 'denied' ? 'denied' : 'undetermined' });
}

/** 위치 권한을 묻고 위치를 잡는다. */
export async function requestLocation() {
  const { status } = await Location.requestForegroundPermissionsAsync();
  if (status === 'granted') return locate();
  set({ status: 'denied' });
}

/** 다시 찾기. 화면에 돌아올 때 부르며, 위치를 잡은 지 maxAge(ms)가 안 됐으면 그대로 둔다. */
export function refreshLocation(maxAge = 0) {
  if (state.status === 'granted') {
    if (state.locating || Date.now() - fixedAt < maxAge) return;
    return locate();
  }
  if (state.status !== 'checking') return checkLocation();
}
