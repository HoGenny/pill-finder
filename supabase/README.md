# 로그인·백업 설정

앱은 Supabase로 카카오·Apple 로그인을 하고, 내 약통과 복약 알림 설정을 `user_data` 표에 백업합니다.
아래 값이 없으면 앱은 로그인 버튼을 끈 채로 지금처럼 기기에만 저장합니다.

키와 시크릿은 저장소나 채팅에 붙여 넣지 말고, 각 콘솔과 `mobile/.env`(저장소에 올라가지 않음)에만 넣습니다.
콘솔 메뉴 이름은 바뀔 수 있으니 비슷한 이름을 찾아 주세요.

## 1. Supabase 프로젝트

1. [supabase.com](https://supabase.com)에서 새 프로젝트를 만듭니다. Region은 **Northeast Asia (Seoul)** 를 고릅니다.
   (개인정보 처리방침 초안에 서울 지역으로 적어 두었습니다. 다른 지역을 고르면 그 문장도 고칩니다.)
2. Project Settings > API(또는 상단 Connect)에서 **Project URL**과 **anon(publishable) key**를 `mobile/.env`에 넣습니다.

   ```bash
   cp mobile/.env.example mobile/.env
   ```

   anon 키는 앱에 들어가도 되는 공개 키입니다. **service_role(secret) 키는 절대 앱에 넣지 않습니다.**
3. SQL Editor에 [`migrations/20261213000000_accounts.sql`](migrations/20261213000000_accounts.sql) 내용을 붙여 넣고 실행합니다.
   `profiles`(닉네임·동의 기록)와 `user_data`(백업) 표가 만들어지고, 본인 것만 읽고 쓰도록 행 단위 보안이 켜집니다.
4. Authentication > URL Configuration > **Redirect URLs**에 `pillfinder://auth-callback`을 추가합니다.

## 2. 카카오 로그인

1. [Kakao Developers](https://developers.kakao.com)에서 애플리케이션을 만듭니다.
2. 카카오 로그인을 **활성화**하고, **Redirect URI**에 `https://<프로젝트 ref>.supabase.co/auth/v1/callback`을 등록합니다.
3. 보안(카카오 로그인 > 보안 또는 앱 키 설정)에서 **Client Secret**을 만들고 활성화합니다.
4. 동의 항목에서 **닉네임**과 **프로필 사진**을 켭니다. 프로필 사진을 끄면 로그인할 때 카카오 오류(KOE205)가 나서 켜 두기로 했습니다.
   Supabase가 사진 주소를 계정 정보(`user_metadata`)에 저장하고, 앱은 그 주소로 설정 화면의 프로필에 사진을 보여 주는 데만 씁니다 (사진은 카카오 이미지 서버 `k.kakaocdn.net`에서 받음, 서버에 따로 저장하지 않음).
   개인정보 처리방침(1번 항목, 외부 서버 접속)과 App Store 개인정보 항목(`store/app-store-ko.md`)에도 적어 두었습니다. **카카오계정(이메일)** 은 비즈 앱 전환이 필요할 수 있습니다.
   이메일을 받지 않을 거면 Supabase의 Kakao 설정에서 이메일 없는 사용자 허용(Allow users without an email) 옵션을 켭니다.
5. Supabase > Authentication > Sign In / Providers > **Kakao**를 켜고, REST API 키를 Client ID로, Client Secret을 넣습니다.
6. 계정 삭제 때 카카오 연결 끊기에 쓰는 **Admin 키**는 아래 4번 Edge Function 비밀 값으로만 넣습니다.

## 3. Apple 로그인

Apple 개발자 프로그램(유료) 가입이 필요합니다.

1. 앱 번들 ID는 `com.hogenny.alrok`입니다 (`mobile/app.json`의 `ios.bundleIdentifier`, 안드로이드 `package`도 같음).
   카카오 로그인은 Supabase를 거치는 웹 로그인이라 카카오 콘솔에 번들 ID를 등록할 필요는 없습니다. 같은 파일의 `ios`에 `"usesAppleSignIn": true`를 추가합니다. 이 값이 있어야 앱에 Apple 로그인 버튼이 보이고 빌드에 Apple 로그인 기능이 들어갑니다.
   없으면 서명 팀 없이도 시뮬레이터용으로 빌드됩니다 (`mobile/plugins/with-apple-sign-in-switch.js`).
2. Apple Developer > Certificates, Identifiers & Profiles > Identifiers에서 그 번들 ID로 App ID를 만들고 **Sign in with Apple**을 켭니다.
3. Keys에서 **Sign in with Apple**을 켠 키를 만들어 `.p8` 파일을 받습니다 (한 번만 받을 수 있음). Key ID와 Team ID를 적어 둡니다.
   이 키는 계정 삭제 때 Apple 토큰 철회에 씁니다.
4. Supabase > Authentication > Sign In / Providers > **Apple**을 켜고 **Client IDs**에 번들 ID를 넣습니다.
   (앱은 기기의 Apple 로그인 창으로 받은 토큰을 쓰므로 웹 로그인용 Secret Key는 없어도 됩니다.)
5. Xcode에서 서명 팀을 고르고 다시 빌드합니다. 시뮬레이터에서는 설정 앱에 Apple 계정으로 로그인해 있어야 합니다.

## 4. 계정 삭제 함수와 카카오 연결 해제 웹훅 (Edge Functions)

앱스토어는 앱 안에서 계정을 지울 수 있어야 하고, 카카오는 사용자가 앱 밖에서 연결을 끊은 경우도 처리하길 요구합니다.

| 함수 | 하는 일 |
|---|---|
| [`delete-account`](functions/delete-account/index.ts) | 앱의 설정 > 계정 삭제. 카카오 연결 끊기, Apple 토큰 철회, 계정 삭제 (백업은 함께 삭제) |
| [`kakao-unlink`](functions/kakao-unlink/index.ts) | 카카오 연결 해제 웹훅. 사용자가 카카오톡 > 연결된 서비스 관리에서 연결을 끊거나 카카오계정을 탈퇴하면 카카오가 알려 주고, 그 사용자의 계정과 백업을 지웁니다 |

1. SQL Editor에서 [`migrations/20261213010000_kakao_unlink.sql`](migrations/20261213010000_kakao_unlink.sql)도 실행합니다 (카카오 회원번호로 계정을 찾는 함수).
2. 함수를 배포합니다. `kakao-unlink`는 카카오가 Supabase 로그인 토큰 없이 부르므로 `--no-verify-jwt`로 배포하고, 대신 함수 안에서 어드민 키로 카카오가 보낸 요청인지 확인합니다.

   ```bash
   npx supabase login
   ```
   ```bash
   npx supabase link --project-ref <프로젝트 ref>
   ```
   ```bash
   npx supabase functions deploy delete-account
   ```
   ```bash
   npx supabase functions deploy kakao-unlink --no-verify-jwt
   ```

3. Supabase > Edge Functions > Secrets에 비밀 값을 넣습니다.

   | 이름 | 값 |
   |---|---|
   | `KAKAO_ADMIN_KEY` | 카카오 **앱 > 어드민 키**의 대표 어드민 키 (두 함수가 함께 씀) |
   | `KAKAO_APP_ID` | (선택) 카카오 앱 ID. 넣으면 다른 앱 이름으로 온 웹훅을 거릅니다 |
   | `APPLE_CLIENT_ID` | 앱 번들 ID |
   | `APPLE_TEAM_ID` | Apple 개발자 Team ID |
   | `APPLE_KEY_ID` | 3번에서 만든 키의 Key ID |
   | `APPLE_PRIVATE_KEY` | `.p8` 파일 내용 전체 |

   값이 없으면 그 단계만 건너뛰고 계정은 지웁니다 (함수 로그에 경고). Apple 값은 Apple 개발자 계정이 생긴 뒤에 넣어도 됩니다.
4. 카카오 콘솔 **앱 > 웹훅 > 연결 해제 웹훅**에 `https://<프로젝트 ref>.supabase.co/functions/v1/kakao-unlink`를 등록합니다 (GET, POST 어느 쪽이든 됩니다).
   "계정 상태 변경 웹훅"은 설정하지 않아도 됩니다.

## 5. 출시 전에

- `mobile/src/app/terms/[doc].tsx`의 이용약관·개인정보 처리방침·건강정보 동의는 **초안**입니다. `[운영자 이름]`, `[문의 이메일]`을 채우고 내용을 확인합니다.
  문서를 고치면 `mobile/src/content/legal.ts`의 `TERMS_VERSION`을 올리고 `node mobile/scripts/make-legal-pages.mjs`로 웹 페이지(docs/)를 다시 만듭니다.
- App Store Connect의 개인정보 항목(앱이 수집하는 데이터)에 건강 정보·식별자를 맞게 적습니다.
