# GeoLine

[**GeoLine for iPhone, Apple TV and Mac**](https://geoline.app/) · [Support](https://geoline.app/support/) · [Privacy](https://geoline.app/privacy/) · [Support development on Ko-fi](https://ko-fi.com/erikbuild)

GeoLine is a world clock for the ham shack. Follow the gray line, track amateur satellites and see where to point your antenna. All calculations run on your device.

[![GeoLine showing the gray line and amateur satellite positions on a live world map](docs/clock.jpg)](https://geoline.app/)

## Set up your station

1. Open **Settings → Home station**. Enter a city, a Maidenhead locator such as `FN31pr`, or decimal latitude and longitude such as `41.72, -72.73`. The initial station is New York. Add a call sign if you want it on the map.
2. Select a location on the map or press **/** to search. The panel shows local time, sunrise, sunset, grid square, distance and initial bearing from your station. Switch between **Short path** and **Long path** to trace the two great-circle routes. Bearings use true north.
3. Select any of the six clocks to inspect that location or change its city. The clocks follow local civil time, including daylight saving where applicable. Your settings are saved on this device.

## Track satellites

Open **Satellites** or press **O**. The map starts with the ISS, SO-50, AO-91, RS-44, AO-7 and QO-100. You can also select AO-123, AO-73, FO-29, JO-97, PO-101 and CAS-3H. Checkboxes control which satellites stay on the map. **Layers → Ham satellites** hides the group while keeping your choices.

Select a marker or satellite name to see the point below it, true azimuth, elevation, altitude, slant range and nominal downlink. Green means the satellite is above the geometric horizon at your home station. The dashed ring estimates its line-of-sight footprint. The solid track looks ahead 45 minutes, with dots every 15 minutes.

For a moving satellite, GeoLine looks for the current pass or the next one in 24 hours. Times are in UTC. AOS and LOS mark the predicted rise and set at zero elevation. **View peak** takes the clock to maximum elevation. **Go live** resumes live tracking. QO-100 is geostationary, so it has a footprint without a pass schedule. Terrain, antenna height and transmitter activity can affect reception. Check [AMSAT operating reports](https://status.amsat.org/) for activity.

GeoLine uses [CelesTrak amateur orbital elements](https://celestrak.org/NORAD/elements/table.php?GROUP=amateur) and computes positions locally with SGP4. While satellite tracking is in use, GeoLine checks for fresh elements every six hours. Your station and call sign stay on your device. Offline, it uses the last saved or bundled elements. Accuracy declines with time, especially after maneuvers. GeoLine hides a satellite when the displayed time is more than seven days from its orbit epoch, including during time travel.

### Find a Hams.at activation

Open **Satellites → Hams.at** to see what operators plan to work, including their callsigns, grids, modes, frequencies and UTC windows. Select **In range of** your grid to show only activations with time remaining above your horizon. The green window shows the predicted overlap and highest elevation during that window. Plans can change, and an overlap does not guarantee a contact.

**Preview** moves the clock to the best elevation during the overlap, or to the middle of the announced pass if it stays below your horizon. The map marks the centers of the announced grids as approximate operator locations. Use Back to return to the schedule or **Go live** to resume the clock. An alert without usable orbital elements still shows the plan and a link to Hams.at.

GeoLine reads public [Hams.at alerts](https://hams.at/api/docs#description/introduction) directly from Hams.at without an account. Refreshes run about every 15 minutes. During outages, GeoLine uses a saved schedule for up to 24 hours and removes ended activations based on real time, even in a simulation.

## Explore the map

The gold curve marks the geometric horizon of the Sun. Night lights fade in through twilight. The Sun and Moon disks mark the points directly below them. The upper scale shows local mean solar time by longitude, which can differ from the clock used by a city.

To try an equal-area world map, turn on **Layers → Gall–Peters (experimental)**. It shows both poles and preserves the relative areas of countries. On wide screens the clocks move to the sides. Bearings, distances and satellite predictions stay the same. GeoLine remembers your choice on this device. Turn the switch off to return to the standard map.

* **Layers → Follow the Sun** moves the world beneath the daylight pattern. Drag to shift the view and press **0** to recenter.
* **Layers → Maidenhead grid** shows two-letter fields and, at higher zoom, four-character squares. Click any location for its six-character locator.
* **Layers → Beacon schedule** highlights the scheduled NCDXF/IARU station on one of five frequencies. It follows the displayed UTC time. A scheduled slot does not confirm that a beacon is on the air or audible.
* **Time travel** lets you set a UTC date and time, drag through a day, or play a time lapse. You can also drag the hour scale directly. **Go live** returns to your device clock.

The day and night images are satellite composites. Illumination is computed for the displayed instant. Terrain, weather and radio propagation are not modeled. The rise and set estimates use a standard horizon, and time zones from map clicks are approximate near boundaries.

| Key | Action |
| --- | --- |
| F | Full screen |
| / | Find a city, grid or coordinates |
| O | Choose satellites and inspect passes |
| L or S | Layers or settings |
| T | Toggle time travel |
| Esc | Close the panel or return to live time |
| Arrow keys | Pan |
| + or − | Zoom |
| 0 | Reset the view |
| ? | About and keyboard shortcuts |

## Get GeoLine

If you have an invitation, follow the [TestFlight instructions for iPhone and Apple TV](https://geoline.app/support/#beta). You can also build all three apps from source. The clock and map work offline.

### macOS

With Node.js 24 and Xcode Command Line Tools with Swift 6 installed, run the following in the project directory.

```sh
npm ci
npm run mac
open GeoLine.app
```

The build produces a locally signed app for your Mac's architecture, targeting macOS 14 or newer. Click the **orbiting globe** in the menu bar to bring GeoLine forward, including after you close, minimize or hide its window. Right-click the globe for settings or **Quit GeoLine**. Closing the window leaves the app running with your map intact. **⌘Q** quits and removes the icon.

The View menu includes **Keep Display Awake** and **Always on Top**. Both are opt-in. GeoLine releases its display wake request when you close, hide or minimize the clock.

### iPhone and Apple TV

Open [GeoLine.xcodeproj](GeoLine.xcodeproj) in Xcode. Choose **GeoLine** for iPhone or **GeoLineTV** for Apple TV, select a simulator or paired device and press **Run**. Both apps require OS version 17 or newer. Install the matching simulator runtime and Metal Toolchain from Xcode’s Components settings if needed.

To run on your own devices, add your Apple account in Xcode and [pair each device](https://developer.apple.com/documentation/xcode/managing-your-simulated-and-physical-devices-in-device-hub). Enable Developer Mode on the iPhone when prompted. Both targets use automatic signing. To set one team for both, create a local `Config/Signing.local.xcconfig` file with the following line, replacing the example with your [Team ID](https://developer.apple.com/help/glossary/team-id).

```xcconfig
DEVELOPMENT_TEAM = ABCDE12345
```

Git ignores this file. Xcode manages development certificates and provisioning profiles. Leave the team unset for simulator-only builds.

The iPhone app runs the bundled clock in WebKit. Rotate to landscape for a wider map, pinch to zoom and tap **Ham satellites** to inspect a pass. The map, clocks and calculations work offline. The full-screen control hides the system overlays.

See the [support page](https://geoline.app/support/) for setup and troubleshooting and the [privacy policy](https://geoline.app/privacy/) for data handling. The [TestFlight guide](https://github.com/erikbuild/GeoLine/blob/main/TESTFLIGHT.md) covers both Apple release targets.

#### Apple TV controls

![GeoLine on Apple TV with the gray line, satellites and six city clocks](docs/apple-tv.jpg)

* Use the Siri Remote clickpad to move between **Satellites**, **Controls** and the six city clocks. Select a city for its local sunrise, sunset and antenna heading, or replace the clock with another city.
* **Controls → Home station** accepts a city, Maidenhead grid or coordinates. **Controls → Map layers** includes the optional **Gall–Peters (experimental)** projection, the gray line, Maidenhead fields, Follow the Sun and the beacon schedule.
* GeoLine keeps the display awake by default while the TV app is active. Turn off **Controls → Keep display awake** to allow the usual screen saver. Leaving GeoLine restores normal idle behavior.
* Select a satellite to follow it on the map. A chevron at the top or bottom of the map points to a satellite beyond the visible latitudes. **View peak** previews the current or next pass. **Go live** returns to the present.
* Open **Satellites → Hams.at activations** and select an operator to preview a pass. An arrow marks a predicted overlap. **Back** returns to the list and restores the previous clock.
* **Play/Pause** starts or pauses time lapse. **Controls → Time travel** steps the clock by 15 minutes, one hour or one day. Use **Back** for the previous screen or **Return to map** to close the controls.

The native TV app uses SwiftUI and Metal. JavaScriptCore runs the same local astronomy and radio calculations as the iPhone and Mac apps. GeoLine bundles its map and data. Refreshing orbital elements and Hams.at alerts uses the network. Apple TV settings are stored on that device.

## Development

The root `index.html`, `style.css` and `src/` contain the clock that iPhone and Mac load in WebKit. The public homepage, support and privacy pages live in [site/](site/). Run `npm run site` to assemble just those pages and their assets in `build/site/`. The [Pages workflow](.github/workflows/pages.yml) publishes that directory to [geoline.app](https://geoline.app/) on pushes to `main`, manual runs and scheduled refreshes.

For existing portable copies, the workflow also refreshes [the Hams.at snapshot](https://geoline.app/api/alerts.json) about every 15 minutes. The pages never request this feed. The snapshot stays out of Git history. Run `node scripts/hams.cjs` after building the site to generate it locally.

```sh
npm ci
npm test
npm run test:ui
npm run test:site
```

The UI suites use an installed copy of Google Chrome. The clock tests cover live updates, time travel, satellite selection and pass previews, map interactions, settings, radio tools and full screen. The website tests check navigation, images, contact links and layout at 14 viewport sizes. Run `npm run test:site -- https://geoline.app/` to check the deployed site.

Run `npm run sgp4` to rebuild the bundled orbital calculations. To replace the offline snapshot, download the [CelesTrak amateur CSV](https://celestrak.org/NORAD/elements/gp.php?GROUP=amateur&FORMAT=csv) and run `npm run orbits -- path/to/amateur.csv`. The file’s modification time records when it was fetched.

The checked-in Xcode project and artwork are ready to use. After changing [the project specification](project.yml), run `xcodegen generate` from the repository root. Use `node scripts/icon.cjs --ios` to regenerate the iPhone icon and `node scripts/tv-assets.cjs` for the layered TV icon and Top Shelf artwork. Run **Product → Test** in either simulator scheme for the touch or Siri Remote UI tests.

The optional `npm run assets` task downloads NASA rasters and the GeoNames city extract using curl, then regenerates the display textures, borders, city index and bundled dependencies. It requires unzip and caches downloads in `.cache/`. The GeoNames extract changes over time.

See [data and software credits](CREDITS.md) for sources, transformations and license notices.
