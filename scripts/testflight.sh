#!/bin/bash
# Archive and check both products before either upload. Ship only on explicit request.
set -euo pipefail
cd "$(dirname "$0")/.."
mode="${1:-archive}"
target="${2:-both}"
case "$mode" in
  archive|check|validate|upload) ;;
  *) echo 'Usage: scripts/testflight.sh [archive|check|validate|upload] [both|ios|tvos]' >&2; exit 2 ;;
esac
case "$target" in
  both) schemes=(GeoLine GeoLineTV) ;;
  ios) schemes=(GeoLine) ;;
  tvos) schemes=(GeoLineTV) ;;
  *) echo 'Choose both, ios or tvos.' >&2; exit 2 ;;
esac
version=$(awk '/^    MARKETING_VERSION:/{gsub(/\047/, "", $2);print $2}' project.yml)
build=$(awk '/^    CURRENT_PROJECT_VERSION:/{print $2}' project.yml)
[[ "$version" =~ ^[0-9]{4}\.[0-9]{1,2}\.[0-9]+$ && "$build" =~ ^[0-9]{10}$ ]] || {
  echo 'Check MARKETING_VERSION and CURRENT_PROJECT_VERSION in project.yml.' >&2
  exit 1
}
root="$PWD/build/testflight/$version-$build"
mkdir -p "$root"
echo "GeoLine $version ($build) • $root"

expect() {
  local actual
  actual=$(plutil -extract "$2" raw "$1")
  if [[ "$actual" != "$3" ]]; then
    echo "Unexpected $2 in $1. Expected $3, found $actual" >&2
    exit 1
  fi
}
run_xcode() {
  local log="$1"
  shift
  # Apple's rsync launches a second copy via PATH while packaging symbols.
  # A Homebrew rsync there rejects Apple's extended-attribute option.
  if ! PATH="/usr/bin:/bin:/usr/sbin:/sbin:$PATH" xcodebuild "$@" > "$log" 2>&1; then
    tail -25 "$log" >&2
    echo "Xcode log: $log" >&2
    exit 1
  fi
}
for scheme in "${schemes[@]}"; do
  archive="$root/$scheme.xcarchive"
  platform=iOS
  sdk=iphoneos
  if [[ "$scheme" == GeoLineTV ]]; then platform=tvOS; sdk=appletvos; fi
  if [[ "$mode" == archive ]]; then
    echo "Archiving $scheme for $platform"
    run_xcode "$root/$scheme-archive.log" -project GeoLine.xcodeproj -scheme "$scheme" \
      -configuration Release -destination "generic/platform=$platform" \
      -derivedDataPath "$PWD/build/testflight/DerivedData/$scheme" \
      -archivePath "$archive" -allowProvisioningUpdates archive
  fi
  app="$archive/Products/Applications/$scheme.app"
  info="$app/Info.plist"
  manifest="$app/PrivacyInfo.xcprivacy"
  codesign --verify --deep --strict "$app"
  expect "$info" CFBundleIdentifier com.github.erikbuild.GeoLine
  expect "$info" CFBundleShortVersionString "$version"
  expect "$info" CFBundleVersion "$build"
  expect "$info" DTPlatformName "$sdk"
  expect "$info" ITSAppUsesNonExemptEncryption false
  expect "$manifest" NSPrivacyTracking false
  plutil -lint "$info" "$manifest" >/dev/null
  resources=(Assets.car assets/orbits.js assets/vendor/sgp4.js src/activations.js src/orbits.js)
  if [[ "$scheme" == GeoLineTV ]]; then
    expect "$manifest" NSPrivacyAccessedAPITypes.0.NSPrivacyAccessedAPIType NSPrivacyAccessedAPICategoryUserDefaults
    expect "$manifest" NSPrivacyAccessedAPITypes.0.NSPrivacyAccessedAPITypeReasons.0 CA92.1
    resources+=(Engine.js Privacy.txt default.metallib)
  else
    resources+=(index.html style.css src/app.js src/hams.js)
  fi
  for resource in "${resources[@]}"; do
    [[ -s "$app/$resource" ]] || { echo "Missing $scheme resource: $resource" >&2; exit 1; }
  done
  symbols="$archive/dSYMs/$scheme.app.dSYM/Contents/Resources/DWARF/$scheme"
  binary_id=$(xcrun dwarfdump --uuid "$app/$scheme" | awk '{print $2}')
  symbol_id=$(xcrun dwarfdump --uuid "$symbols" | awk '{print $2}')
  [[ -n "$binary_id" && "$binary_id" == "$symbol_id" ]] || {
    echo "Missing or mismatched debug symbols for $scheme" >&2
    exit 1
  }
  echo "Verified $scheme.xcarchive"
done

case "$mode" in
  archive|check) exit 0 ;;
  validate) method=validation ;;
  upload) method=app-store-connect ;;
esac
# Xcode uses the team recorded in each archive and the account signed into Xcode.
options="$root/$mode.plist"
plutil -create xml1 "$options"
plutil -insert method -string "$method" "$options"
plutil -insert destination -string upload "$options"
plutil -insert signingStyle -string automatic "$options"
plutil -insert manageAppVersionAndBuildNumber -bool NO "$options"
plutil -insert uploadSymbols -bool YES "$options"
for scheme in "${schemes[@]}"; do
  echo "$mode $scheme with App Store Connect"
  run_xcode "$root/$scheme-$mode.log" -exportArchive -allowProvisioningUpdates \
    -archivePath "$root/$scheme.xcarchive" -exportPath "$root/$scheme-$mode" \
    -exportOptionsPlist "$options"
  echo "Xcode completed $mode for $scheme."
done
