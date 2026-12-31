#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
app="Geo.app/Contents"
mkdir -p "$app/MacOS" "$app/Resources/Web"
cp mac/Info.plist "$app/Info.plist"
cp -R assets src index.html style.css CREDITS.md "$app/Resources/Web/"
node scripts/icon.cjs
cp build/GeoMenuTemplate.png "$app/Resources/"
iconutil -c icns build/Geo.iconset -o "$app/Resources/Geo.icns"
swiftc -swift-version 6 -O -target "$(uname -m)-apple-macosx14.0" mac/main.swift -o "$app/MacOS/Geo"
codesign --force --sign - Geo.app
codesign --verify --strict Geo.app
