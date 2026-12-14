// 계정 삭제 (앱 설정 > 계정 삭제). 앱스토어는 앱 안에서 계정을 지울 수 있어야 한다.
// 1) 카카오 연결 끊기  2) 애플 토큰 철회  3) Supabase 계정 삭제 (profiles·user_data는 cascade로 함께 삭제)
//
// 가입을 마치지 않고 그만둔 경우에도 앱이 부른다 (body.onlyIfNoProfile: true).
// 동의 없이 로그인 정보(카카오 닉네임·이메일·사진)를 남기지 않으려는 것이라, 이때는 가입을 마친 계정이면
// (그사이 다른 기기에서 가입을 마쳤으면) 아무것도 지우지 않고 409로 답한다.
//
// 배포: supabase functions deploy delete-account
// 비밀 값 (Supabase 대시보드 > Edge Functions > Secrets, 또는 supabase secrets set):
//   KAKAO_ADMIN_KEY     카카오 디벨로퍼스 > 앱 > 앱 키 > Admin 키
//   APPLE_CLIENT_ID     앱 번들 ID
//   APPLE_TEAM_ID       애플 개발자 Team ID
//   APPLE_KEY_ID        Sign in with Apple 용 키(.p8)의 Key ID
//   APPLE_PRIVATE_KEY   그 .p8 파일 내용 전체
// 값이 없으면 그 단계는 건너뛰고 계정만 지운다 (응답의 warnings에 남김).

import { createClient } from 'npm:@supabase/supabase-js@2';
import { importPKCS8, SignJWT } from 'npm:jose@5';

const env = (name: string) => Deno.env.get(name) ?? '';

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

async function unlinkKakao(kakaoUserId: string) {
  const adminKey = env('KAKAO_ADMIN_KEY');
  if (!adminKey) return 'KAKAO_ADMIN_KEY가 없어 카카오 연결 끊기를 건너뜀';
  const res = await fetch('https://kapi.kakao.com/v1/user/unlink', {
    method: 'POST',
    headers: { Authorization: `KakaoAK ${adminKey}`, 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ target_id_type: 'user_id', target_id: kakaoUserId }),
  });
  return res.ok ? null : `카카오 연결 끊기 실패 (${res.status})`;
}

async function revokeApple(authorizationCode: string) {
  const clientId = env('APPLE_CLIENT_ID');
  const teamId = env('APPLE_TEAM_ID');
  const keyId = env('APPLE_KEY_ID');
  const privateKey = env('APPLE_PRIVATE_KEY').replace(/\\n/g, '\n');
  if (!clientId || !teamId || !keyId || !privateKey) return '애플 비밀 값이 없어 토큰 철회를 건너뜀';

  const now = Math.floor(Date.now() / 1000);
  const clientSecret = await new SignJWT({})
    .setProtectedHeader({ alg: 'ES256', kid: keyId })
    .setIssuer(teamId)
    .setIssuedAt(now)
    .setExpirationTime(now + 300)
    .setAudience('https://appleid.apple.com')
    .setSubject(clientId)
    .sign(await importPKCS8(privateKey, 'ES256'));

  // 일회용 코드 → refresh token → 철회
  const tokenRes = await fetch('https://appleid.apple.com/auth/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      code: authorizationCode,
      grant_type: 'authorization_code',
    }),
  });
  if (!tokenRes.ok) return `애플 토큰 받기 실패 (${tokenRes.status})`;
  const { refresh_token: refreshToken } = await tokenRes.json();
  if (!refreshToken) return '애플 refresh token이 없음';

  const revokeRes = await fetch('https://appleid.apple.com/auth/revoke', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      token: refreshToken,
      token_type_hint: 'refresh_token',
    }),
  });
  return revokeRes.ok ? null : `애플 토큰 철회 실패 (${revokeRes.status})`;
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ error: 'POST만 받아요' }, 405);
  const authorization = req.headers.get('Authorization') ?? '';
  const url = env('SUPABASE_URL');

  // 요청한 사람이 누구인지 로그인 토큰으로 확인한다.
  const asUser = createClient(url, env('SUPABASE_ANON_KEY'), { global: { headers: { Authorization: authorization } } });
  const { data, error } = await asUser.auth.getUser();
  if (error || !data.user) return json({ error: '로그인이 필요해요' }, 401);
  const user = data.user;

  const { appleAuthorizationCode, onlyIfNoProfile } = (await req.json().catch(() => ({}))) as {
    appleAuthorizationCode?: string;
    onlyIfNoProfile?: boolean;
  };
  const warnings: string[] = [];
  const admin = createClient(url, env('SUPABASE_SERVICE_ROLE_KEY'));

  if (onlyIfNoProfile === true) {
    // 가입을 그만둔 경우: 가입을 마친 계정이나 백업이 있는 계정은 지우지 않는다 (연결 끊기·철회도 하지 않는다).
    const [profile, backup] = await Promise.all([
      admin.from('profiles').select('id').eq('id', user.id).maybeSingle(),
      admin.from('user_data').select('user_id').eq('user_id', user.id).limit(1),
    ]);
    if (profile.error || backup.error) {
      return json({ error: (profile.error ?? backup.error)?.message ?? '가입 여부를 확인하지 못했어요' }, 500);
    }
    if (profile.data || (backup.data?.length ?? 0) > 0) return json({ error: '가입을 마친 계정이에요' }, 409);
  }

  for (const identity of user.identities ?? []) {
    try {
      let warning: string | null = null;
      if (identity.provider === 'kakao') {
        warning = await unlinkKakao(String(identity.identity_data?.sub ?? identity.id));
      } else if (identity.provider === 'apple') {
        warning = appleAuthorizationCode
          ? await revokeApple(appleAuthorizationCode)
          : '애플 일회용 코드가 없어 토큰 철회를 건너뜀';
      }
      if (warning) warnings.push(warning);
    } catch (err) {
      warnings.push(`${identity.provider} 처리 중 오류: ${(err as { message?: string })?.message ?? String(err)}`);
    }
  }

  const deleted = await admin.auth.admin.deleteUser(user.id);
  if (deleted.error) return json({ error: deleted.error.message, warnings }, 500);

  if (warnings.length) console.warn('계정 삭제 경고', user.id, warnings);
  return json({ ok: true, warnings });
});
