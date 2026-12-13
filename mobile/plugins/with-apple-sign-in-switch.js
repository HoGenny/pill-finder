// expo-apple-authentication을 설치하면 Expo가 Apple 로그인 기능(entitlement)을 항상 넣는다.
// 이 기능은 Apple 개발자 서명 팀이 있어야 빌드되므로, app.json의 ios.usesAppleSignIn이 true일 때만 남긴다.
// 켜는 방법: supabase/README.md 3번
const { withEntitlementsPlist } = require('expo/config-plugins');

module.exports = function withAppleSignInSwitch(config) {
  return withEntitlementsPlist(config, (c) => {
    if (c.ios?.usesAppleSignIn !== true) delete c.modResults['com.apple.developer.applesignin'];
    return c;
  });
};
