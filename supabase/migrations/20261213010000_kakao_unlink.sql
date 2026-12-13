-- 카카오 연결 해제 웹훅(functions/kakao-unlink)이 카카오 회원번호로 Supabase 계정을 찾을 때 쓴다.
-- auth 스키마는 API로 직접 읽을 수 없어 함수로 감싸고, service_role(서버)만 부를 수 있게 한다.
create or replace function public.user_id_for_kakao(kakao_id text)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select user_id from auth.identities
  where provider = 'kakao' and provider_id = kakao_id
  limit 1;
$$;

revoke execute on function public.user_id_for_kakao(text) from public, anon, authenticated;
grant execute on function public.user_id_for_kakao(text) to service_role;
