# GeoLine on TestFlight

GeoLine has one [App Store Connect record](https://appstoreconnect.apple.com/apps/6854799092/testflight) and two Release archives, both signed for `com.github.erikbuild.GeoLine`. The Apple TV Debug build still uses `com.github.erikbuild.GeoLineTV`. On a TV that already has the development build, the TestFlight app appears separately and has its own settings.

## Prepare a build

Sign in to the publishing team in Xcode and set the local signing team as described in the [README](README.md#iphone-and-apple-tv). Install the iOS and tvOS SDKs and Metal toolchain. The release script runs on macOS and uses Xcode automatic signing.

1. Set `MARKETING_VERSION` in [project.yml](project.yml) to the release year, month and patch, for example `2026.12.0`. Set `CURRENT_PROJECT_VERSION` to the date followed by a two-digit upload counter, for example `2026123101`. Increment the counter for a new build on the same day.
2. Run `xcodegen generate`, then run `npm test`, `npm run test:ui` and the GeoLine and GeoLineTV simulator tests. See [the development guide](README.md#development) for dependencies.
3. Run the following from the repository root.

```sh
scripts/testflight.sh archive
scripts/testflight.sh validate
```

The archive step creates and verifies the products under `build/testflight/<version>-<build>/`. The validate step uses Apple’s validation service. Run `scripts/testflight.sh check` for local verification of existing archives. Save the archives and their matching debug symbols for crash reports.

## Upload

```sh
scripts/testflight.sh upload
```

The upload uses the verified archives and keeps their build numbers. Each command accepts `ios` or `tvos` as a second argument to run just that platform. For example, if the iPhone upload succeeded and the Apple TV upload failed, check App Store Connect first, then use `scripts/testflight.sh upload tvos` if Apple has no copy of that TV build.

Check both platforms in TestFlight after Apple finishes processing. Uploading does not create a tester group, send invitations or submit an App Store release. Existing groups configured for automatic distribution can receive new builds. TestFlight builds expire after 90 days.

## Beta information

**Description**

GeoLine is a world clock for amateur radio. Watch sunrise and sunset move across the map, compare six cities, find antenna headings and preview satellite passes. Use Hams.at to find announced activations above your station’s horizon. No account is required.

**What to test**

Set a home station using a city or grid and check its position. Preview a satellite pass and return to live time. Try the Hams.at filter and compare the UTC window with the preview. On iPhone, rotate the phone and try full screen. On Apple TV, use the remote to change a city and toggle Keep display awake. Report your device, OS version and any unexpected behavior.

**Contact and privacy**

- Feedback email is [company@brewed3d.com](mailto:company@brewed3d.com).
- [Support](https://geoline.app/support/) and [iPhone privacy policy](https://geoline.app/privacy/)
- [Apple TV privacy text](tvOS/App/Privacy.txt) is also bundled under Controls → About GeoLine → Privacy policy.

**Review notes**

Use the default New York station or enter FN31pr. No login or radio hardware is required. Public Hams.at alerts vary with operators’ plans and may be empty. The clock and map work offline. Satellite predictions require orbital elements within seven days of the selected date.
