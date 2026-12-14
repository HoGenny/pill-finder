import AsyncStorage from '@react-native-async-storage/async-storage';
import { isAuthRetryableFetchError, type User } from '@supabase/supabase-js';
import * as AppleAuthentication from 'expo-apple-authentication';
import Constants from 'expo-constants';
import * as Crypto from 'expo-crypto';
import * as Linking from 'expo-linking';
import * as WebBrowser from 'expo-web-browser';
import { useSyncExternalStore } from 'react';
import { AppState, Platform } from 'react-native';

import { TERMS_VERSION } from '@/content/legal';
import { createStore } from '@/lib/store';
import { supabase } from '@/lib/supabase';
import { flushSync, forgetAccount, startSync, stopSync } from '@/lib/sync';

export { TERMS_VERSION };

export type Provider = 'apple' | 'kakao';
export type Profile = { nickname: string; reminderOptIn: boolean };

export type AuthState =
  /** mobile/.env에 Supabase 값이 없음 */
  | { status: 'unconfigured' }
  | { status: 'loading' }
  | { status: 'signedOut' }
  /** 로그인은 했고 가입(닉네임·동의)을 아직 안 마침 */
  | { status: 'needsSignup'; user: User; provider: Provider; suggestedName: string; avatarUrl: string | null }
  /** avatarUrl: 카카오 프로필 사진 주소 (https만). 애플이거나 카카오가 주지 않았으면 null */
  | { status: 'signedIn'; user: User; provider: Provider; profile: Profile; avatarUrl: string | null };

let state: AuthState = supabase ? { status: 'loading' } : { status: 'unconfigured' };
const listeners = new Set<() => void>();
function setState(next: AuthState) {
  state = next;
  listeners.forEach((listener) => listener());
}

export function useAuth(): AuthState {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => state,
  );
}

export const getAuth = () => state;

/** 마지막으로 읽은 프로필. 인터넷 없이 앱을 켜도 로그인 상태를 보여 주려고 둔다. */
const profileCache = createStore<{ userId: string; profile: Profile | null }>('auth.profile.v1', {
  userId: '',
  profile: null,
});

/** 애플은 이름을 처음 로그인할 때 한 번만 준다. 가입 화면의 닉네임 칸에 미리 넣으려고 잠깐 둔다. */
let appleName = '';

/**
 * 애플 로그인 때 받은 일회용 코드 (5분 동안 쓸 수 있다). 로그인에는 쓰지 않고, 가입을 마치지 않고 그만두면
 * 애플 토큰 철회에 쓰려고 잠깐 둔다 (철회하지 않으면 애플 ID의 "Apple로 로그인한 앱" 목록에 남는다).
 */
let appleCode: { code: string; at: number } | null = null;
const APPLE_CODE_TTL_MS = 4.5 * 60_000;

/** 이름을 받지 못했을 때 가입 화면에 미리 넣는 닉네임 (설정에서 바꿀 수 있다) */
export const DEFAULT_NICKNAME = '알록 사용자';

/** 애플이 준 이름. 한글(한중일)은 "홍길동"처럼 성+이름을 붙이고, 그 밖에는 "John Doe"처럼 이름 성 순서로 띄운다. */
export function joinName(given?: string | null, family?: string | null): string {
  const g = given?.trim() ?? '';
  const f = family?.trim() ?? '';
  if (/[\u3040-\u30FF\u3131-\u318E\u4E00-\u9FFF\uAC00-\uD7A3]/.test(g + f)) return f + g;
  return [g, f].filter(Boolean).join(' ');
}

function providerOf(user: User): Provider {
  return user.app_metadata.provider === 'kakao' ? 'kakao' : 'apple';
}

/** 애플 로그인이 연결된 계정인지. 카카오로 가입한 뒤 같은 이메일의 애플로도 로그인하면 둘이 한 계정에 이어진다. */
function hasApple(user: User): boolean {
  const providers = user.app_metadata.providers;
  return (
    user.app_metadata.provider === 'apple' ||
    (Array.isArray(providers) && providers.includes('apple')) ||
    (user.identities ?? []).some((identity) => identity.provider === 'apple')
  );
}

/** 앱이 직접 만든 오류. 문구를 그대로 보여 줘도 된다. */
class AuthMessage extends Error {}

/** 인터넷이 없거나 서버에 닿지 못해 실패했는지 */
function isNetworkFailure(err: unknown): boolean {
  if (isAuthRetryableFetchError(err)) return err.status === 0;
  const e = err as { name?: unknown; message?: unknown; code?: unknown; details?: unknown } | null;
  if (!e || typeof e !== 'object') return false;
  if (e.name === 'FunctionsFetchError') return true;
  if (e instanceof TypeError) return /network|fetch/i.test(String(e.message));
  // PostgREST(supabase.from)는 요청을 보내지 못하면 code가 빈 오류 객체를 돌려준다 (Error가 아니다).
  return e.code === '' && typeof e.message === 'string' && 'details' in e;
}

/**
 * 로그인·가입·계정 삭제가 실패했을 때 보여 줄 문구. 라이브러리의 영어 문구는 보여 주지 않고 기록만 남긴다.
 * 앱이 직접 만든 한국어 오류(AuthMessage)만 그대로 보여 준다.
 */
export function authErrorMessage(err: unknown): string {
  if (err instanceof AuthMessage) return err.message;
  console.warn('로그인·계정 처리 오류', err);
  if (isNetworkFailure(err)) return '인터넷 연결을 확인하고 잠시 뒤 다시 해 주세요.';
  return '잠시 뒤 다시 해 주세요.';
}

function nameFrom(user: User): string {
  const meta = user.user_metadata ?? {};
  const name = String(appleName || meta.nickname || meta.name || meta.full_name || meta.preferred_username || '')
    .trim()
    .slice(0, 20);
  return name || DEFAULT_NICKNAME;
}

/**
 * 카카오 프로필 사진 주소. Supabase가 로그인할 때 계정 정보(user_metadata)에 넣어 둔 값을 읽기만 한다 (서버에 따로 저장하지 않음).
 * 설정의 프로필에 보여 주는 데만 쓴다. 카카오 사진 서버(kakaocdn.net)가 http 주소를 주면 https로 바꾸고, 그 밖의 http 주소는 쓰지 않는다.
 */
function avatarFrom(user: User): string | null {
  if (providerOf(user) !== 'kakao') return null;
  const meta = user.user_metadata ?? {};
  const raw = [meta.avatar_url, meta.picture].find((value) => typeof value === 'string' && value.trim());
  if (typeof raw !== 'string') return null;
  // React Native의 URL은 일부 속성을 지원하지 않아 정규식으로 본다.
  const url = raw.trim().replace(/^http:\/\/([\w-]+\.)*kakaocdn\.net\//i, (head) => head.replace(/^http:/i, 'https:'));
  return /^https:\/\/[^\s/]+\//i.test(url) ? url : null;
}

/**
 * applyUser를 부르거나 로그아웃할 때마다 늘린다. 프로필을 읽는 사이 로그아웃했거나 더 새로 부른 것이 있으면
 * 앞의 결과로 로그인 상태를 되돌리지 않는다 (예: 불러오는 중에 이 기기의 데이터 지우기).
 */
let authEpoch = 0;

/**
 * 로그인한 사용자의 프로필을 읽어 상태를 정한다.
 * 프로필을 읽지 못했고 이 기기에 전에 읽은 프로필도 없어 정하지 못했으면 false를 돌려준다 (인터넷이 돌아오면 다시 읽는다).
 */
async function applyUser(user: User | null): Promise<boolean> {
  if (!supabase) return true;
  // 이 로그인을 정리하는 중이다 (discardRestoredSignup): 정리를 끊지 않는다.
  if (user && discardingId === user.id) return true;
  const epoch = ++authEpoch;
  if (!user) {
    stopRestoreRetry();
    stopSync();
    setState({ status: 'signedOut' });
    return true;
  }
  const { data, error } = await supabase
    .from('profiles')
    .select('nickname, reminder_opt_in')
    .eq('id', user.id)
    .maybeSingle();
  if (epoch !== authEpoch) return true;
  const provider = providerOf(user);
  let profile: Profile | null;
  if (error) {
    // 인터넷이 없는 등: 이 기기에서 전에 읽은 프로필이 있으면 그것으로 로그인 상태를 보여 준다.
    console.warn('프로필을 읽지 못했어요', error);
    // 저장소를 읽지 못했으면 저장된 프로필이 없는 것으로 친다.
    await profileCache.ready().catch(() => {});
    if (epoch !== authEpoch) return true;
    const cached = profileCache.get();
    if (cached.userId !== user.id || !cached.profile) {
      if (state.status === 'loading') setState({ status: 'signedOut' });
      // 인터넷이 돌아오면 다시 읽는다 (가입을 마쳤는지, 마치지 않은 가입인지 알 수 있게).
      startRestoreRetry();
      return false;
    }
    profile = cached.profile;
  } else {
    profile = data ? { nickname: data.nickname, reminderOptIn: data.reminder_opt_in } : null;
    await profileCache.set(() => ({ userId: user.id, profile }));
    if (epoch !== authEpoch) return true;
  }
  stopRestoreRetry();
  if (!profile) {
    if (!signInStarted) {
      // 이번에 앱을 켠 뒤 로그인한 것이 아니다: 가입 화면에서 앱을 꺼 버려 가입을 마치지 않은 로그인이 남았다.
      // 가입 화면으로 보내지 않고, 가입 화면을 나갈 때처럼 서버의 로그인 정보를 지우고 로그아웃한다.
      discardRestoredSignup(user, provider).catch((e) => console.warn('가입하지 않은 로그인을 정리하지 못했어요', e));
      return true;
    }
    setState({ status: 'needsSignup', user, provider, suggestedName: nameFrom(user), avatarUrl: avatarFrom(user) });
    return true;
  }
  setState({ status: 'signedIn', user, provider, profile, avatarUrl: avatarFrom(user) });
  startSync(user.id).catch((e) => console.warn('동기화를 시작하지 못했어요', e));
  return true;
}

/** 이번에 앱을 켠 뒤 로그인 버튼으로 로그인을 시작했는지. 아니면 가입 화면을 보여 주지 않는다 (discardRestoredSignup). */
let signInStarted = false;
/** 가입을 마치지 않은 채 남은 로그인을 정리하는 중이면 그 계정 id */
let discardingId: string | null = null;

/**
 * 앱을 켰는데 지난번에 가입을 마치지 않은 로그인이 남아 있다 (가입 화면에서 앱을 꺼 화면을 나갈 때의 정리가 돌지 못했다).
 * 가입 화면을 나갈 때와 같이 서버에 생긴 로그인 정보를 지우고 이 기기에서 로그아웃한다. 이 기기의 내 약통은 그대로 둔다.
 * 지우지 못했으면(인터넷 연결 문제 등) 저장된 로그인을 남겨 두고 로그아웃한 것으로만 보여 준다: 다음에 앱을 켤 때 다시 지운다.
 * 그사이 다른 로그인이나 로그아웃이 있었으면 로그아웃은 하지 않는다.
 */
async function discardRestoredSignup(user: User, provider: Provider) {
  const epoch = ++authEpoch;
  stopRestoreRetry();
  // 정리하는 동안 가입 화면으로 가지 않게 불러오는 중으로 둔다.
  setState({ status: 'loading' });
  discardingId = user.id;
  let discarded = false;
  ownSignOuts += 1;
  try {
    // 이 계정과 맞추던 기록이 있으면(가입을 마쳤던 계정이 다른 기기에서 지워졌다) 잊는다. 다른 계정의 기록은 그대로 둔다.
    await forgetAccount(user.id);
    discarded = await discardSignup(user, provider);
  } finally {
    ownSignOuts -= 1;
    discardingId = null;
  }
  if (epoch !== authEpoch) return;
  if (discarded) {
    await signOutHere();
    if (epoch !== authEpoch) return;
  }
  authEpoch += 1;
  setState({ status: 'signedOut' });
}

/**
 * 저장된 로그인이 아직 유효한지 서버에 묻는다. 다른 기기에서 계정을 지웠거나
 * 카카오 쪽에서 연결을 끊어 계정이 지워졌으면 이 기기에서도 로그아웃한다 (기기의 내 약통은 그대로).
 * 인터넷이 없어서 실패한 경우는 그대로 둔다.
 * 앱을 쓰는 중에 로그인이 끊기는 경우는 onSessionLost가 맡는다.
 */
async function checkAccountExists() {
  if (!supabase) return;
  const checked = state;
  const { error } = await supabase.auth.getUser();
  if (!error) return;
  const status = (error as { status?: number }).status;
  const gone = status === 404 || error.code === 'user_not_found';
  if (gone || status === 401 || status === 403) {
    // 계정이 지워졌으면 이 기기의 내 약통은 이 기기 것으로 남긴다 (다음에 만드는 계정과 합칠 수 있게).
    // 가입을 마치기 전이었으면 이 계정과 맞춘 적이 없으니, 앞서 맞추던 다른 계정의 기록은 그대로 둔다 (계정 삭제와 같게).
    if (gone && checked.status === 'signedIn') await forgetAccount();
    else if (gone && checked.status === 'needsSignup') await forgetAccount(checked.user.id);
    else stopSync();
    stopRestoreRetry();
    await signOutHere();
    authEpoch += 1;
    setState({ status: 'signedOut' });
  }
}

/**
 * 이 앱에서 로그아웃하는 중인 횟수 (로그아웃 버튼, 계정 삭제, 지워진 계정 정리).
 * 이때가 아닌데 SIGNED_OUT이 오면 로그인이 이 앱 밖에서 끊긴 것이다: 다른 기기에서 계정을 지웠거나,
 * 카카오 쪽에서 연결을 끊어 계정이 지워졌거나, 서버가 로그인을 끊었다.
 */
let ownSignOuts = 0;

/** 이 기기만 로그아웃한다. 이때 오는 SIGNED_OUT은 이 앱이 한 것으로 친다. */
async function signOutHere() {
  ownSignOuts += 1;
  try {
    return await supabase?.auth.signOut({ scope: 'local' });
  } finally {
    ownSignOuts -= 1;
  }
}

/**
 * 로그인이 이 앱 밖에서 끊겼다. 계정이 지워졌을 수 있어 (서버의 백업도 함께 없어진다),
 * 이 기기가 그 계정과 맞추던 중이었으면 이 기기의 내 약통을 이 기기 것으로 남긴다 (계정 삭제와 같게).
 * 그러지 않으면 다음에 다른 계정으로 로그인할 때 기기의 내 약통이 지워질 수 있다.
 * 계정이 남아 있어 같은 계정으로 다시 로그인하면 끊기기 전처럼 이어서 맞춘다 (sync의 forgetAccount onlyFor).
 * 누구의 로그인이었는지 모르면 그대로 두고, 다음 로그인 때 합칠지 묻는다 (sync의 startSync).
 */
async function onSessionLost(userId: string | null) {
  stopSync();
  let lostId = userId;
  if (!lostId) {
    // 앱을 켜면서 저장된 로그인을 되살리지 못한 경우: 마지막으로 로그인을 마친 계정의 것으로 본다.
    // 저장소를 읽지 못했으면 저장된 프로필이 없는 것으로 친다.
    await profileCache.ready().catch(() => {});
    const cached = profileCache.get();
    if (cached.profile && cached.userId) lostId = cached.userId;
  }
  if (lostId) await forgetAccount(lostId);
  await applyUser(null);
}

/**
 * 인터넷이 없어 저장된 로그인을 확인하지 못한 채 앱을 켰다 (로그인 토큰이 만료돼 새로 받지 못했거나, 프로필을 읽지 못했다).
 * 앱을 쓰는 동안 잠깐씩 다시 해 보고, 로그인 토큰을 새로 받으면(TOKEN_REFRESHED) 바로 다시 읽는다.
 */
let restorePending = false;
let restoreTimer: ReturnType<typeof setInterval> | null = null;
let restoring = false;
const RESTORE_RETRY_MS = 60_000;

function startRestoreRetry() {
  restorePending = true;
  restoreTimer ??= setInterval(() => {
    if (AppState.currentState === 'active') retryRestore();
  }, RESTORE_RETRY_MS);
}

function stopRestoreRetry() {
  restorePending = false;
  if (restoreTimer) clearInterval(restoreTimer);
  restoreTimer = null;
}

/** 저장된 로그인으로 다시 상태를 읽는다. 다 읽었으면 다른 기기에서 계정을 지웠는지도 확인한다. */
async function restoreWith(user: User) {
  if (!restorePending) return;
  const resolved = await applyUser(user);
  if (resolved && (state.status === 'signedIn' || state.status === 'needsSignup')) await checkAccountExists();
}

async function retryRestore() {
  if (!supabase || !restorePending || restoring) return;
  restoring = true;
  try {
    // 만료된 토큰은 여기서 새로 받는다 (실패하면 Supabase가 잠깐 동안은 다시 요청하지 않고 같은 실패를 돌려준다).
    const { data, error } = await supabase.auth.getSession();
    if (data.session) await restoreWith(data.session.user);
    // 저장된 로그인이 없어졌거나 서버가 거절했다: 로그아웃은 SIGNED_OUT을 받아 처리한다 (onSessionLost).
    else if (!error || !isAuthRetryableFetchError(error)) stopRestoreRetry();
  } catch (e) {
    console.warn('저장된 로그인을 다시 불러오지 못했어요', e);
  } finally {
    restoring = false;
  }
}

/** 기기에 저장된 로그인(Supabase 세션)의 사용자. 인터넷 없이 로그인 상태를 보여 줄 때만 쓴다. */
async function savedUser(): Promise<User | null> {
  const key = (supabase?.auth as unknown as { storageKey?: unknown } | undefined)?.storageKey;
  if (typeof key !== 'string' || !key) return null;
  try {
    const raw = await AsyncStorage.getItem(key);
    const user = raw ? (JSON.parse(raw) as { user?: User | null }).user : null;
    return user && typeof user.id === 'string' ? user : null;
  } catch {
    return null;
  }
}

/**
 * 인터넷이 없어 만료된 로그인 토큰을 새로 받지 못했다 (Supabase는 저장된 로그인을 지우지 않고 그대로 둔다).
 * 이 기기에서 전에 읽은 프로필이 같은 계정의 것이면 로그인 상태를 보여 준다. 동기화는 다시 확인한 뒤에 시작한다.
 */
async function showSavedLogin() {
  // 그사이 로그인·로그아웃 등으로 상태가 정해졌으면 건드리지 않는다.
  if (state.status !== 'loading') return;
  startRestoreRetry();
  const user = await savedUser();
  // 저장소를 읽지 못했으면 저장된 프로필이 없는 것으로 친다.
  await profileCache.ready().catch(() => {});
  if (state.status !== 'loading') return;
  const cached = profileCache.get();
  authEpoch += 1;
  if (user && cached.userId === user.id && cached.profile) {
    setState({
      status: 'signedIn',
      user,
      provider: providerOf(user),
      profile: cached.profile,
      avatarUrl: avatarFrom(user),
    });
  } else {
    setState({ status: 'signedOut' });
  }
}

let started = false;

/** 앱을 켤 때 한 번: 저장된 로그인을 불러오고, 로그인·로그아웃을 따라간다. */
export function startAuth() {
  if (!supabase || started) return;
  started = true;
  supabase.auth
    .getSession()
    .then(async ({ data, error }) => {
      if (!data.session && error && isAuthRetryableFetchError(error)) {
        await showSavedLogin();
        return;
      }
      const resolved = await applyUser(data.session?.user ?? null);
      if (data.session && resolved && (state.status === 'signedIn' || state.status === 'needsSignup')) {
        await checkAccountExists();
      }
    })
    .catch((e) => console.warn('저장된 로그인을 불러오지 못했어요', e));
  AppState.addEventListener('change', (next) => {
    if (next === 'active') retryRestore();
  });
  supabase.auth.onAuthStateChange((event, session) => {
    if (event === 'SIGNED_OUT' && ownSignOuts === 0) {
      // 이 앱이 로그아웃하지 않았는데 끊겼다. 누구의 로그인이었는지는 지금 알아 둔다.
      const lostId = state.status === 'signedIn' || state.status === 'needsSignup' ? state.user.id : null;
      setTimeout(() => onSessionLost(lostId), 0);
      return;
    }
    if (event === 'TOKEN_REFRESHED' && session && restorePending) {
      // 인터넷이 돌아와 로그인 토큰을 새로 받았다: 앱을 켤 때 확인하지 못한 로그인을 다시 읽는다.
      setTimeout(() => restoreWith(session.user).catch((e) => console.warn('로그인 상태를 읽지 못했어요', e)), 0);
      return;
    }
    if (event === 'SIGNED_IN' || event === 'SIGNED_OUT' || event === 'USER_UPDATED') {
      // 콜백 안에서 Supabase를 다시 부르면 잠금이 걸릴 수 있어 한 박자 뒤에 처리한다.
      setTimeout(
        () => applyUser(session?.user ?? null).catch((e) => console.warn('로그인 상태를 읽지 못했어요', e)),
        0,
      );
    }
  });
}

/**
 * Apple 로그인은 서명 팀이 있어야 빌드되는 기능(entitlement)이라 app.json에서 켠 경우에만 보인다.
 * 켜는 방법: supabase/README.md 3번
 */
export const isAppleAvailable = () =>
  Platform.OS === 'ios' && Constants.expoConfig?.ios?.usesAppleSignIn
    ? AppleAuthentication.isAvailableAsync()
    : Promise.resolve(false);

/** 사용자가 창을 닫아 취소한 경우 */
export class Cancelled extends Error {}

export async function signInWithApple() {
  if (!supabase) throw new AuthMessage('로그인 설정이 아직 없어요');
  // 새로 로그인하니 앞서 불러오지 못한 로그인은 다시 읽지 않는다.
  // 로그인 창이 닫히며 앱이 다시 앞에 올 때 앞의 로그인을 읽어 가입 화면이나 로그인 상태로 바꾸지 않게 한다.
  stopRestoreRetry();
  const nonce = Crypto.randomUUID();
  const hashed = await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, nonce);
  let credential: AppleAuthentication.AppleAuthenticationCredential;
  try {
    credential = await AppleAuthentication.signInAsync({
      requestedScopes: [
        AppleAuthentication.AppleAuthenticationScope.FULL_NAME,
        AppleAuthentication.AppleAuthenticationScope.EMAIL,
      ],
      nonce: hashed,
    });
  } catch (err) {
    if ((err as { code?: string }).code === 'ERR_REQUEST_CANCELED') throw new Cancelled();
    throw err;
  }
  if (!credential.identityToken) throw new AuthMessage('애플에서 로그인 정보를 받지 못했어요');
  // 이름은 가입 화면에 미리 넣는 데만 쓰고, 동의 전에는 계정(서버)에 저장하지 않는다.
  // 다음 시도에 이름이 없으면 기본 닉네임이 들어간다.
  appleName = joinName(credential.fullName?.givenName, credential.fullName?.familyName);
  appleCode = credential.authorizationCode ? { code: credential.authorizationCode, at: Date.now() } : null;
  signInStarted = true;
  const { error } = await supabase.auth.signInWithIdToken({
    provider: 'apple',
    token: credential.identityToken,
    nonce,
  });
  if (error) throw error;
}

/** 카카오: Supabase가 만든 카카오 로그인 페이지를 앱 안 브라우저로 열고, 돌아온 코드로 로그인한다. */
export async function signInWithKakao() {
  if (!supabase) throw new AuthMessage('로그인 설정이 아직 없어요');
  const redirectTo = Linking.createURL('auth-callback');
  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: 'kakao',
    options: { redirectTo, skipBrowserRedirect: true },
  });
  if (error) throw error;
  stopRestoreRetry(); // signInWithApple과 같다
  const result = await WebBrowser.openAuthSessionAsync(data.url, redirectTo);
  if (result.type !== 'success') throw new Cancelled();
  const params = Linking.parse(result.url).queryParams ?? {};
  // 카카오 동의 화면에서 취소하면 access_denied로 돌아온다.
  if (params.error === 'access_denied') throw new Cancelled();
  if (params.error) throw new Error(String(params.error_description ?? params.error));
  const code = typeof params.code === 'string' ? params.code : '';
  if (!code) throw new AuthMessage('카카오에서 로그인 정보를 받지 못했어요');
  signInStarted = true;
  const exchanged = await supabase.auth.exchangeCodeForSession(code);
  if (exchanged.error) throw exchanged.error;
}

/**
 * 가입 화면에서 닉네임과 동의를 받아 가입을 마친다.
 * 복약 알림 수신은 따로 동의받지 않는다 (reminder_opt_in은 기본값 false로 남는다): 알림은 기기 권한과 알림 화면에서 켜고 끈다.
 */
export async function completeSignup(profile: Pick<Profile, 'nickname'>) {
  if (!supabase || state.status !== 'needsSignup') return;
  const { user } = state;
  const now = new Date().toISOString();
  const { error } = await supabase.from('profiles').insert({
    id: user.id,
    nickname: profile.nickname,
    terms_version: TERMS_VERSION,
    agreed_terms_at: now,
    agreed_privacy_at: now,
    agreed_health_at: now,
  });
  if (error) {
    // 이미 프로필이 있다 (그사이 다른 기기에서 가입을 마쳤다): 서버의 프로필로 로그인을 마친다.
    if (error.code === '23505') {
      appleName = '';
      appleCode = null;
      const current = getAuth();
      if (current.status !== 'needsSignup' || current.user.id !== user.id) return;
      await applyUser(user);
      // 서버의 프로필을 읽지 못했으면 가입 화면에 남겨 다시 해 보게 한다 (닫히면 가입을 그만둔 것으로 보고 로그아웃한다).
      if (getAuth().status === 'needsSignup') {
        throw new AuthMessage('가입 정보를 확인하지 못했어요. 잠시 뒤 다시 해 주세요.');
      }
      return;
    }
    throw error;
  }
  appleName = '';
  appleCode = null;
  // 저장은 됐으니 다시 읽지 않고 저장한 값으로 로그인을 마친다.
  // 다시 읽다가 실패하면 가입 화면이 닫히면서 로그아웃되어 버린다 (가입 화면은 가입을 마치지 않고 나가면 로그아웃한다).
  // 그사이 로그아웃했거나 다른 계정으로 바뀌었으면 건드리지 않는다.
  // 복약 알림 수신(reminder_opt_in)은 서버 기본값 false로 들어간다.
  if (state.status !== 'needsSignup' || state.user.id !== user.id) return;
  // 그 전에 시작한 로그인 상태 읽기(applyUser)가 끝나면서 가입 화면으로 되돌리지 않게 한다.
  authEpoch += 1;
  const saved: Profile = { nickname: profile.nickname, reminderOptIn: false };
  setState({ status: 'signedIn', user, provider: providerOf(user), profile: saved, avatarUrl: avatarFrom(user) });
  startSync(user.id).catch((e) => console.warn('동기화를 시작하지 못했어요', e));
  await profileCache.set(() => ({ userId: user.id, profile: saved }));
}

export async function updateNickname(nickname: string) {
  if (!supabase || state.status !== 'signedIn') return;
  const { error } = await supabase.from('profiles').update({ nickname }).eq('id', state.user.id);
  if (error) throw error;
  const current = state;
  const profile = { ...current.profile, nickname };
  await profileCache.set(() => ({ userId: current.user.id, profile }));
  setState({ ...current, profile });
}

/** 작업이 끝나거나 timeoutMs가 지날 때까지 기다린다. */
async function within(task: Promise<unknown>, timeoutMs: number) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  await Promise.race([task, new Promise<void>((resolve) => (timer = setTimeout(resolve, timeoutMs)))]);
  clearTimeout(timer);
}

/** delete-account가 건너뛴 단계 (카카오 연결 끊기, 애플 토큰 철회). 화면에는 보여 주지 않고 기록만 남긴다. */
function warnSkipped(context: string, data: unknown) {
  const warnings = (data as { warnings?: unknown } | null)?.warnings;
  if (Array.isArray(warnings) && warnings.length) console.warn(context, warnings);
}

/**
 * 가입을 마치지 않고 그만둔 로그인을 서버에서 지운다: 동의 없이 카카오 닉네임·이메일·사진을 남기지 않는다.
 * 계정 삭제와 같은 서버 함수(delete-account)를 쓰고, 카카오 연결 끊기·애플 토큰 철회도 한다
 * (애플은 로그인 때 받은 일회용 코드가 아직 쓸 수 있을 때만).
 * 프로필이 없을 때만 지운다: 그사이 다른 기기에서 가입을 마쳤으면 서버 함수도 지우지 않는다 (onlyIfNoProfile).
 * 가입 전이라 계정과 맞춘 적이 없으므로 이 기기의 내 약통과 동기화 기록은 건드리지 않는다.
 * 인터넷이 없거나 오래 걸리면 지우지 못한 채 넘어간다 (로그아웃은 그대로 한다).
 * 더 할 일이 없으면(지웠거나, 가입을 마친 계정이거나, 이미 없는 계정) true를 돌려준다.
 */
async function discardSignup(user: User, provider: Provider): Promise<boolean> {
  const client = supabase;
  if (!client) return true;
  let done = false;
  const code =
    provider === 'apple' && appleCode && Date.now() - appleCode.at < APPLE_CODE_TTL_MS ? appleCode.code : undefined;
  appleCode = null;
  // 기다리다 넘어간 뒤(로그아웃하고 다른 계정으로 다시 로그인했을 수 있다)에는 지우는 요청을 보내지 않고,
  // 보내더라도 그만둔 로그인의 토큰으로만 보낸다 (새로 로그인한 계정을 지우지 않게).
  let late = false;
  const task = (async () => {
    const { data: current, error: sessionError } = await client.auth.getSession();
    const session = current.session;
    if (late) return;
    // 이 로그인이 이미 없으면 이 토큰으로는 할 수 있는 것이 없다 (인터넷이 없어 토큰을 새로 받지 못한 경우는 빼고).
    if (!session || session.user.id !== user.id) {
      done = !(!session && isAuthRetryableFetchError(sessionError));
      return;
    }
    const { data: profile, error } = await client.from('profiles').select('id').eq('id', user.id).maybeSingle();
    if (error || late) return;
    if (profile) {
      done = true;
      return;
    }
    const result = await client.functions.invoke('delete-account', {
      headers: { Authorization: `Bearer ${session.access_token}` },
      body: { appleAuthorizationCode: code, onlyIfNoProfile: true },
    });
    if (late) return;
    if (result.error) {
      // 401: 이미 없는 계정, 409: 그사이 가입을 마친 계정
      const status = (result.error as { context?: { status?: unknown } }).context?.status;
      done = status === 401 || status === 409;
      console.warn('가입하지 않은 로그인 정보를 지우지 못했어요', result.error);
    } else {
      done = true;
      warnSkipped('가입하지 않은 로그인 정보를 지우며 건너뛴 단계', result.data);
    }
  })().catch((err) => console.warn('가입하지 않은 로그인 정보를 지우지 못했어요', err));
  await within(task, 8000);
  late = true;
  return done;
}

/**
 * 로그아웃. 기기에 저장된 내 약통은 그대로 둔다.
 * 먼저 아직 올리지 않은 것을 계정에 올려 본다 (인터넷이 없으면 잠깐만 기다리고 넘어간다).
 * 이 기기만 로그아웃한다 (scope 'local'): 기기의 로그인을 먼저 지우므로 인터넷이 없어도 확실히 로그아웃되고,
 * 같은 계정으로 로그인한 다른 기기는 그대로 둔다.
 * 가입을 마치지 않은 채면(가입 화면을 나가거나 바꾸기, 설정의 로그아웃) 서버에 생긴 로그인 정보도 지운다 (discardSignup).
 */
export async function signOut() {
  const unfinished = state.status === 'needsSignup' ? state : null;
  stopRestoreRetry();
  await flushSync();
  stopSync();
  appleName = '';
  if (unfinished) {
    // 지우는 사이 로그인이 끊겨도 이 앱 밖에서 끊긴 것으로 치지 않는다.
    ownSignOuts += 1;
    try {
      await discardSignup(unfinished.user, unfinished.provider);
    } finally {
      ownSignOuts -= 1;
    }
  }
  appleCode = null;
  const result = await signOutHere();
  if (result?.error) console.warn('로그아웃 중 오류', result.error);
  // 그사이 끝난 로그인 상태 읽기(applyUser)가 다시 로그인으로 바꾸지 않게 한다.
  authEpoch += 1;
  stopSync();
  setState({ status: 'signedOut' });
}

/**
 * 계정 삭제 (앱스토어 필수). 서버(Edge Function)가 계정과 백업을 지우고 카카오 연결 끊기·애플 토큰 철회를 한다.
 * 애플 로그인이 연결된 계정이면(처음엔 카카오로 가입했어도) 철회에 필요한 일회용 코드를 받으려고 한 번 더 확인 창을 띄운다.
 */
export async function deleteAccount() {
  if (!supabase || (state.status !== 'signedIn' && state.status !== 'needsSignup')) return;
  let appleAuthorizationCode: string | undefined;
  const { user, provider } = state;
  if (hasApple(user) && (await isAppleAvailable())) {
    try {
      const credential = await AppleAuthentication.signInAsync({ requestedScopes: [] });
      appleAuthorizationCode = credential.authorizationCode ?? undefined;
    } catch (err) {
      if ((err as { code?: string }).code === 'ERR_REQUEST_CANCELED') throw new Cancelled();
      // 애플로 가입한 계정은 철회 코드가 꼭 있어야 한다. 카카오로 가입하고 애플이 이어진 계정이면 철회 없이 지운다.
      if (provider === 'apple') throw err;
      console.warn('애플 확인을 받지 못해 토큰 철회 없이 지워요', err);
    }
  }
  if (state.status !== 'signedIn' && state.status !== 'needsSignup') return;
  const signedUp = state.status === 'signedIn';
  const { data, error } = await supabase.functions.invoke('delete-account', { body: { appleAuthorizationCode } });
  if (error) throw error;
  warnSkipped('계정을 지우며 건너뛴 단계', data);
  appleName = '';
  appleCode = null;
  // 계정이 없어졌으니 이 기기의 내 약통은 이 기기 것으로 남긴다 (다음에 만드는 계정과 합칠 수 있게).
  // 가입 전이었으면 이 계정과 맞춘 적이 없으니, 앞서 맞추던 계정의 기록은 그대로 둔다.
  if (signedUp) await forgetAccount();
  else stopSync();
  stopRestoreRetry();
  await signOutHere();
  authEpoch += 1;
  setState({ status: 'signedOut' });
}

WebBrowser.maybeCompleteAuthSession();
