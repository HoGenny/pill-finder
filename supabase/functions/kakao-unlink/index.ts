// 카카오 연결 해제 웹훅.
// 사용자가 앱 밖에서 연결을 끊으면(카카오톡 > 연결된 서비스 관리, 카카오계정 탈퇴, 고객센터 요청)
// 카카오가 이 주소로 알려 준다. 그 사용자의 계정과 백업(profiles·user_data, cascade)을 지운다.
// 앱 안의 "계정 삭제"는 우리가 직접 연결을 끊으므로(delete-account) 이 웹훅이 오지 않는다.
//
// 문서: https://developers.kakao.com/docs/latest/ko/kakaologin/callback#unlink
// - GET(쿼리) 또는 POST(폼) 로 app_id, user_id, referrer_type 를 보낸다
// - 헤더 Authorization: KakaoAK {대표 어드민 키} 로 카카오가 보낸 요청인지 확인한다
// - 3초 안에 200 OK 로 답해야 하고, 사용자가 없거나 오류가 나도 200 으로 답한다
//
// 배포: 카카오는 Supabase 로그인 토큰을 보내지 않으므로 JWT 검사를 끄고, 대신 어드민 키로 검증한다.
//   npx supabase functions deploy kakao-unlink --no-verify-jwt
// 비밀 값: KAKAO_ADMIN_KEY (대표 어드민 키), 선택: KAKAO_APP_ID (다른 앱 요청을 거른다)
// 카카오 콘솔 > 앱 > 웹훅 > 연결 해제 웹훅: https://<프로젝트 ref>.supabase.co/functions/v1/kakao-unlink

import { createClient } from 'npm:@supabase/supabase-js@2';

const env = (name: string) => Deno.env.get(name) ?? '';
const ok = () => new Response('OK', { status: 200 });

/** 길이와 상관없이 같은 시간에 비교한다 (키를 한 글자씩 맞춰 보는 공격 방지) */
function safeEqual(a: string, b: string) {
  const x = new TextEncoder().encode(a);
  const y = new TextEncoder().encode(b);
  let diff = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) diff |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return diff === 0;
}

async function params(req: Request): Promise<URLSearchParams> {
  if (req.method === 'POST') {
    const type = req.headers.get('Content-Type') ?? '';
    if (type.includes('application/json')) {
      const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
      return new URLSearchParams(Object.entries(body).map(([k, v]) => [k, String(v)]));
    }
    return new URLSearchParams(await req.text());
  }
  return new URL(req.url).searchParams;
}

Deno.serve(async (req) => {
  if (req.method !== 'GET' && req.method !== 'POST') return new Response(null, { status: 405 });

  const adminKey = env('KAKAO_ADMIN_KEY');
  if (!adminKey) {
    console.error('KAKAO_ADMIN_KEY가 없어 연결 해제 웹훅을 처리하지 못함');
    return ok();
  }
  if (!safeEqual(req.headers.get('Authorization') ?? '', `KakaoAK ${adminKey}`)) {
    return new Response('Unauthorized', { status: 401 });
  }

  const p = await params(req);
  const kakaoUserId = p.get('user_id') ?? '';
  const appId = env('KAKAO_APP_ID');
  if (!kakaoUserId || (appId && p.get('app_id') !== appId)) return ok();

  try {
    const admin = createClient(env('SUPABASE_URL'), env('SUPABASE_SERVICE_ROLE_KEY'));
    const { data: userId, error } = await admin.rpc('user_id_for_kakao', { kakao_id: kakaoUserId });
    if (error) throw error;
    if (!userId) return ok(); // 로그인만 하고 가입하지 않았거나 이미 지운 사용자

    const deleted = await admin.auth.admin.deleteUser(userId as string);
    if (deleted.error) throw deleted.error;
    console.log('카카오 연결 해제로 계정 삭제', { userId, referrer: p.get('referrer_type') });
  } catch (err) {
    // 카카오에는 200 으로 답하고, 실패는 함수 로그에서 확인해 직접 지운다.
    console.error('연결 해제 처리 실패', { kakaoUserId, error: (err as { message?: string })?.message ?? String(err) });
  }
  return ok();
});
