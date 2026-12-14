#!/usr/bin/env bash
# 이 맥에서 iOS 출시 빌드(아카이브)를 만들고, --upload 를 주면 App Store Connect에 올린다.
#
#   mobile/scripts/release-ios.sh            # 아카이브만 만든다 (올리지 않는다)
#   mobile/scripts/release-ios.sh --upload   # 아카이브를 만들어 App Store Connect(TestFlight)에 올린다
#
# 클라우드(EAS) 대신 여기서 빌드하는 까닭: 사진 인식 모델(AI Hub 데이터로 학습)은 저장소에 없어서
# 클라우드 빌드에는 들어가지 않고, 모델 파일을 해외 서버에 올리지 않아야 해서다.
#
# 미리 할 것
# - 모델: cd ml && .venv/bin/python -m train.export_coreml runs/pill1000_mnv3l_bgswap --data data/pill1000
# - mobile/.env 에 EXPO_PUBLIC_SUPABASE_URL, EXPO_PUBLIC_SUPABASE_ANON_KEY
# - Xcode > Settings > Accounts 에 개발자 계정 로그인 (서명은 Xcode가 자동으로 한다)
# - 올릴 때마다 app.json 의 ios.buildNumber 를 하나씩 올린다 (같은 번호는 다시 올릴 수 없다)
set -euo pipefail

cd "$(dirname "$0")/.."
export LANG=en_US.UTF-8 LC_ALL=en_US.UTF-8  # CocoaPods가 한글 경로에서 멈추지 않게

UPLOAD=false
[[ "${1:-}" == "--upload" ]] && UPLOAD=true

MODEL=modules/pill-classifier/ios/PillClassifier.mlmodelc
if [[ ! -d "$MODEL" ]]; then
  echo "사진 인식 모델이 없어요. 먼저 실행하세요:"
  echo "  cd ml && .venv/bin/python -m train.export_coreml runs/pill1000_mnv3l_bgswap --data data/pill1000"
  exit 1
fi

for key in EXPO_PUBLIC_SUPABASE_URL EXPO_PUBLIC_SUPABASE_ANON_KEY; do
  if ! grep -q "^$key=." .env 2>/dev/null; then
    echo "mobile/.env 에 $key 가 없어요 (로그인과 백업이 꺼진 채로 빌드돼요)."
    exit 1
  fi
done

VERSION=$(node -p "require('./app.json').expo.version")
BUILD=$(node -p "require('./app.json').expo.ios.buildNumber")
TEAM=$(node -p "require('./app.json').expo.ios.appleTeamId")
echo "알록 $VERSION ($BUILD) 출시 빌드를 만들어요."

# --clean: app.json에서 뺀 설정(권한 문구 등)이 예전 ios 폴더에 남지 않게 매번 새로 만든다
npx expo prebuild --platform ios --clean --no-install >/dev/null
(cd ios && pod install >/dev/null)

OUT=release  # ios 폴더는 --clean 으로 지워지므로 밖에 둔다 (gitignore)
ARCHIVE=$OUT/alrok-$VERSION-$BUILD.xcarchive
rm -rf "$ARCHIVE"
xcodebuild archive \
  -workspace ios/app.xcworkspace -scheme app -configuration Release \
  -destination 'generic/platform=iOS' -archivePath "$ARCHIVE" \
  -allowProvisioningUpdates -quiet

APP_DIR="$ARCHIVE/Products/Applications/app.app"
if [[ ! -d "$APP_DIR/PillClassifier.mlmodelc" ]]; then
  echo "아카이브에 사진 인식 모델이 빠졌어요. ios 폴더에서 pod install 을 다시 해 보세요."
  exit 1
fi
echo "아카이브: $ARCHIVE ($(du -sh "$APP_DIR" | cut -f1))"

if ! $UPLOAD; then
  echo "올리려면: mobile/scripts/release-ios.sh --upload"
  exit 0
fi

OPTIONS=$OUT/ExportOptions.plist
cat > "$OPTIONS" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>method</key><string>app-store-connect</string>
  <key>destination</key><string>upload</string>
  <key>teamID</key><string>$TEAM</string>
  <key>signingStyle</key><string>automatic</string>
  <key>manageAppVersionAndBuildNumber</key><false/>
</dict>
</plist>
PLIST
xcodebuild -exportArchive -archivePath "$ARCHIVE" -exportOptionsPlist "$OPTIONS" \
  -exportPath "$OUT/export" -allowProvisioningUpdates -quiet
echo "App Store Connect에 올렸어요. 처리가 끝나면 TestFlight에 $VERSION ($BUILD)이 나타나요."
