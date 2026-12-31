#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
app="GeoLine.app/Contents"
mkdir -p "$app/MacOS" "$app/Resources/Web"
cp mac/Info.plist "$app/Info.plist"
cp -R assets src index.html style.css CREDITS.md "$app/Resources/Web/"
node scripts/icon.cjs
cp build/GeoLineMenuTemplate.png "$app/Resources/"
iconutil -c icns build/GeoLine.iconset -o "$app/Resources/GeoLine.icns"
swiftc -swift-version 6 -O -target "$(uname -m)-apple-macosx14.0" Apple/Hams.swift mac/main.swift -o "$app/MacOS/GeoLine"
codesign --force --sign - GeoLine.app
codesign --verify --strict GeoLine.app
