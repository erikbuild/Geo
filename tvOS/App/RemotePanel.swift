import SwiftUI

struct RemotePanel: View {
    @ObservedObject var clock: Clock
    let screen: Panel
    @State private var query = ""
    @State private var searchResults: [Place] = []
    @FocusState private var focus: String?
    @Namespace private var drawer
    private var settings: Settings { clock.settings }
    private var frame: Snapshot { clock.frame }
    private var title: String {
        switch screen {
        case .controls: "Controls"
        case .layers: "Map layers"
        case .time: "Time travel"
        case .satellites: "Ham satellites"
        case .activations: "Hams.at activations"
        case .activation(let a): a.call + " · " + a.satellite
        case .satellite: clock.selected?.name ?? "Satellite"
        case .find(.home): "Home station"
        case .find(.find): "Find on map"
        case .find(.clock): "Change clock city"
        case .place(let p, _): p.name
        case .about: "About GeoLine"
        case .privacy: "Privacy policy"
        }
    }
    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack(spacing: 18) {
                Text(title).font(.system(size: 40, weight: .bold, design: .rounded)).minimumScaleFactor(0.65)
                    .lineLimit(1)
                Spacer()
                Image(systemName: "chevron.backward.circle").foregroundStyle(Color.muted)
                Text("Back").font(.system(size: 23, weight: .medium)).foregroundStyle(Color.muted)
            }.padding(.horizontal, 36).padding(.bottom, 25)
            Divider()
            ScrollView {
                VStack(alignment: .leading, spacing: 15) {
                    switch screen {
                    case .controls: controls
                    case .layers: layers
                    case .time: time
                    case .satellites: satellites
                    case .activations: activations
                    case .activation(let alert): activation(alert)
                    case .satellite: satellite
                    case .find(let target): search(target)
                    case .place(let place, let index): location(place, index)
                    case .about: about
                    case .privacy: privacy
                    }
                    action("Return to map", icon: "map", id: "dismiss") { clock.dismiss() }
                }
                .padding(.vertical, 25).padding(.horizontal, 36)
            }
            .scrollIndicators(.hidden)
        }
        .font(.system(size: 26, weight: .medium))
        .buttonStyle(Tile())
        .focusScope(drawer)
        .padding(.top, 63).padding(.bottom, 30).padding(.trailing, 38)
        .frame(width: 640, height: 1080)
        .background(Color.panel)
        .shadow(color: .black.opacity(0.55), radius: 32)
        .frame(maxWidth: .infinity, alignment: .trailing)
        .task {
            await Task.yield()
            switch screen {
            case .controls: focus = "time"
            case .satellites: focus = "sat-layer"
            case .activations: focus = "hams-local"
            case .activation: focus = "alert-back"
            case .satellite: focus = frame.detail?.pass != nil ? "peak" : "sat-visible"
            case .layers: focus = Layer.satellites.rawValue
            case .time: focus = "lapse"
            case .place(_, let index):
                focus = frame.route?.bearing != nil ? "path" : index == nil ? "Edit home station" : "replace"
            case .find: focus = "query"
            case .about: focus = "privacy"
            case .privacy: focus = "dismiss"
            }
        }
    }

    private func action(
        _ label: String, icon: String? = nil, value: String? = nil, id: String? = nil,
        active: Bool? = nil, perform: @escaping () -> Void
    ) -> some View {
        Button(action: perform) {
            HStack(spacing: 14) {
                if let icon { Image(systemName: icon).frame(width: 32) }
                Text(label).lineLimit(1).minimumScaleFactor(0.62)
                Spacer(minLength: 5)
                if let value {
                    Text(value).font(.system(size: 23, weight: .medium)).lineLimit(1).minimumScaleFactor(0.62)
                        .opacity(0.86)
                }
                if let active {
                    Image(systemName: active ? "checkmark.circle.fill" : "circle").opacity(active ? 1 : 0.5)
                } else {
                    Image(systemName: "chevron.right").font(.system(size: 18, weight: .bold)).opacity(0.6)
                }
            }
            .frame(maxWidth: .infinity, minHeight: 66)
            .padding(.horizontal, 22).contentShape(Rectangle())
        }.accessibilityIdentifier(id ?? label)
            .accessibilityValue(active.map { $0 ? "On" : "Off" } ?? value ?? "")
            .focused($focus, equals: id ?? label)
    }

    private func caption(_ label: String) -> some View {
        Text(label.uppercased()).font(.system(size: 19, weight: .semibold)).tracking(2).foregroundStyle(
            Color.muted
        )
        .padding(.top, 10)
    }
    private func note(_ label: String) -> some View {
        Text(label).font(.system(size: 23)).foregroundStyle(Color.muted).fixedSize(
            horizontal: false, vertical: true)
    }
    private func pair(_ name: String, _ value: String, color: Color = .white) -> some View {
        HStack(spacing: 10) {
            Text(name).foregroundStyle(Color.muted)
            Spacer()
            Text(value).foregroundStyle(color).monospacedDigit()
        }.lineLimit(1).minimumScaleFactor(0.64)
    }

    @ViewBuilder private var controls: some View {
        action(
            "Time travel", icon: "clock.arrow.circlepath", value: clock.simulated ? "Simulated" : "Live",
            id: "time"
        ) { clock.push(.time) }
        .prefersDefaultFocus(true, in: drawer)
        action("Find on map", icon: "magnifyingglass", id: "find") { clock.push(.find(.find)) }
        action("Map layers", icon: "square.3.layers.3d", id: "layers") { clock.push(.layers) }
        action("Ham satellites", icon: "antenna.radiowaves.left.and.right", id: "birds") {
            clock.push(.satellites)
        }
        caption("Station")
        action("Home station", icon: "house", value: settings.home.name, id: "home") {
            clock.push(.find(.home))
        }
        HStack(spacing: 22) {
            Text("Call sign")
            TextField(
                "Optional",
                text: Binding(
                    get: { settings.call },
                    set: { input in
                        clock.settings.call = String(
                            input.uppercased().filter {
                                $0.isASCII && ($0.isLetter || $0.isNumber || $0 == "/" || $0 == "-")
                            }.prefix(14))
                    })
            )
            .font(.system(size: 25)).accessibilityIdentifier("callsign")
        }.padding(.leading, 22)
        action("Distance", icon: "ruler", value: settings.miles ? "Miles" : "Kilometers") {
            clock.settings.miles.toggle()
        }
        action("Keep display awake", icon: "tv", active: settings.keepAwake) {
            clock.settings.keepAwake.toggle()
        }
        action("About GeoLine", icon: "info.circle") { clock.push(.about) }
        note("Select a city clock to see its antenna heading or choose another city.")
    }

    @ViewBuilder private var layers: some View {
        ForEach(Layer.allCases, id: \.self) { layer in
            action(layer.rawValue, active: settings.layers.contains(layer)) { clock.toggle(layer) }
        }
        if settings.layers.contains(.beacons) {
            action("Beacon frequency", value: clock.catalog.frequencies[settings.band] + " MHz") {
                clock.settings.band = (settings.band + 1) % clock.catalog.frequencies.count
            }
            note("NCDXF/IARU schedule only. Reception and on-air status are unverified.")
        }
    }

    @ViewBuilder private var time: some View {
        Text(frame.utc + " UTC").monospacedDigit().font(.system(size: 44, weight: .bold, design: .rounded))
            .foregroundStyle(Color.gold)
        note(frame.date)
        action(
            clock.playing ? "Pause time lapse" : "Play time lapse",
            icon: clock.playing ? "pause.fill" : "play.fill", value: "1 min/s", id: "lapse"
        ) { clock.playPause() }
        action("Go live", icon: "dot.radiowaves.left.and.right", id: "live") { clock.travel(to: nil) }
        caption("Move the clock")
        ForEach([15, 60, 1440], id: \.self) { step in
            let unit = step == 15 ? "15 min" : step == 60 ? "1 hour" : "1 day"
            HStack(spacing: 17) {
                ForEach([-1, 1], id: \.self) { dir in
                    Button {
                        clock.travel(to: frame.ms + Double(dir * step) * 60000)
                    } label: {
                        Text((dir < 0 ? "− " : "+ ") + unit).frame(maxWidth: .infinity, minHeight: 68)
                    }.accessibilityIdentifier("step-\(dir*step)")
                }
            }
        }
        note(
            "Play/Pause on the remote starts or pauses time lapse anywhere in GeoLine. Choose Go live to return to the current time."
        )
    }

    @ViewBuilder private var satellites: some View {
        action("Show on map", id: "sat-layer", active: settings.layers.contains(.satellites)) {
            clock.toggle(.satellites)
        }
        action("Hams.at activations", icon: "calendar", id: "alerts") { clock.push(.activations) }
        caption("Elevation from " + settings.station)
        ForEach(frame.satellites) { bird in
            let enabled = settings.satellites.contains(bird.id)
            Button {
                clock.push(.satellite(bird.id))
            } label: {
                HStack(spacing: 15) {
                    Image(systemName: enabled ? "checkmark.circle.fill" : "circle").opacity(enabled ? 1 : 0.48)
                    Text(bird.name)
                    Text(bird.mode).font(.system(size: 21)).opacity(0.7)
                    Spacer()
                    if let p = bird.point {
                        if p.elevation >= 0 { Image(systemName: "arrow.up.right") }
                        Text(degrees(p.elevation)).monospacedDigit()
                    } else {
                        Text("—")
                    }
                    Image(systemName: "chevron.right").font(.system(size: 18, weight: .bold)).opacity(0.6)
                }.padding(.horizontal, 21).frame(maxWidth: .infinity, minHeight: 66).contentShape(Rectangle())
            }
            .accessibilityIdentifier("sat-\(bird.id)")
        }
        note(
            "Checks mark the satellites selected for the map. An arrow means a satellite is above your horizon."
        )
    }
    private func degrees(_ v: Double) -> String { String(format: "%.1f°", v) }

    @ViewBuilder private var activations: some View {
        let now = Date.now.timeIntervalSince1970 * 1000
        let items = clock.alerts.items.filter { !clock.localOnly || ($0.overlap?.set ?? 0) > now }
        action("In range of " + settings.home.grid, id: "hams-local", active: clock.localOnly) {
            clock.localOnly.toggle()
        }
        if clock.alerts.checked > 0 {
            let minutes = max(0, Int((now - clock.alerts.checked) / 60_000))
            caption("Upcoming · " + (minutes < 1 ? "Updated now" : "Saved \(minutes) min ago"))
            if items.isEmpty {
                note(clock.alerts.items.isEmpty ? "No upcoming activations announced."
                    : "No predicted overlaps. Turn off the filter to see all alerts.")
            }
        } else {
            note(clock.checkingAlerts ? "Checking Hams.at…" : "No recent schedule available.")
        }
        ForEach(items) { a in
            let inRange = (a.overlap?.set ?? 0) > now
            Button {
                clock.push(.activation(a))
            } label: {
                VStack(alignment: .leading, spacing: 7) {
                    HStack {
                        Text(a.call).bold()
                        Spacer()
                        Text(a.satellite)
                        Image(systemName: "chevron.right").font(.system(size: 18))
                    }
                    Text(a.grids + (a.radio.isEmpty ? "" : " · " + a.radio)).font(.system(size: 22))
                    Text((a.start <= now ? "Scheduled now · " : "") + a.schedule)
                        .monospacedDigit().font(.system(size: 22))
                    Label(inRange ? a.visibility : a.overlap != nil ? "Local window ended" : a.visibility,
                          systemImage: inRange ? "arrow.up.right" : "minus")
                        .font(.system(size: 21, weight: .medium)).opacity(0.85)
                }
                .lineLimit(1).minimumScaleFactor(0.7)
                .padding(.vertical, 18).padding(.horizontal, 22).contentShape(Rectangle())
            }
            .accessibilityIdentifier("activation-" + a.id)
        }
        note("Hams.at lists planned activity. An arrow marks a pass above your station’s horizon. Reception is not guaranteed.")
    }

    @ViewBuilder private func activation(_ a: Activation) -> some View {
        caption("Hams.at · Planned activation")
        Text(a.grids).foregroundStyle(Color.gold)
        Text(a.schedule).monospacedDigit()
        if !a.radio.isEmpty { Text(a.radio).foregroundStyle(Color.sea) }
        if !a.comment.isEmpty { note(a.comment) }
        Divider()
        caption("From " + settings.station)
        Text(a.visibility).foregroundStyle(a.overlap != nil ? Color.live : Color.muted)
        if let point = clock.selected?.point {
            pair("Preview", a.previewTime, color: .gold)
            pair("Azimuth · true", degrees(point.azimuth))
            pair("Elevation", degrees(point.elevation))
            pair("Slant range", settings.distance(point.range))
            note("Gold marks the announced grid. The dashed ring is the satellite’s radio horizon.")
        }
        action("All activations", icon: "calendar", id: "alert-back") { clock.back() }
        if clock.simulated {
            action("Go live", icon: "dot.radiowaves.left.and.right") {
                clock.dismiss()
                clock.travel(to: nil)
            }
        }
    }

    @ViewBuilder private var satellite: some View {
        if let s = clock.selected {
            note(s.alias + "  ·  NORAD " + String(s.id))
            if let p = s.point, let detail = frame.detail {
                let above = p.elevation >= 0
                pair(detail.grid, detail.coords, color: .sea)
                Divider()
                pair(settings.station, above ? "Above horizon" : "Below horizon", color: above ? .live : .muted)
                pair("Azimuth · true", degrees(p.azimuth))
                pair("Elevation", degrees(p.elevation), color: above ? .live : .white)
                pair("Altitude", settings.distance(p.altitude))
                pair("Slant range", settings.distance(p.range))
                if let pass = detail.pass {
                    caption((above ? "Current" : "Next") + " pass  ·  UTC")
                    note(pass.date)
                    HStack {
                        ForEach([("AOS", pass.rise), ("Peak", pass.peak), ("LOS", pass.set)], id: \.0) {
                            entry in
                            VStack(spacing: 5) {
                                Text(entry.0).font(.system(size: 19)).foregroundStyle(Color.muted)
                                Text(entry.1).monospacedDigit()
                            }.frame(maxWidth: .infinity)
                        }
                    }
                    let atPeak = clock.simulated && abs(frame.ms - pass.peakMS) < 1000
                    action(atPeak ? "Go live" : "View peak at " + degrees(pass.max), icon: "scope", id: "peak")
                    {
                        clock.travel(to: atPeak ? nil : pass.peakMS)
                    }
                } else {
                    note(
                        s.mode == "GEO"
                            ? "Geostationary above the equator."
                            : clock.playing
                                ? "Pause for pass predictions." : "No predicted pass in the next 24 hours.")
                }
                note(
                    (detail.track.count > 1
                        ? "Solid line · next \(Int(ceil(Double(detail.track.count-1)/4))) min. " : "")
                        + "Dashed ring · radio horizon.")
                note("Orbit epoch · " + detail.epoch + " UTC")
            } else {
                note(
                    "The clock is outside the seven-day prediction window for this orbit. Go live or reconnect to refresh orbital data."
                )
                if clock.simulated { action("Go live") { clock.travel(to: nil) } }
            }
            action(
                "Show on map", id: "sat-visible",
                active: settings.satellites.contains(s.id) && settings.layers.contains(.satellites)
            ) { clock.toggleSatellite(s.id) }
            note(s.mode + " · Nominal downlink " + s.downlink + " MHz")
        }
    }

    @ViewBuilder private func search(_ target: PickerTarget) -> some View {
        TextField("City, grid or coordinates", text: $query).font(.system(size: 27))
            .accessibilityIdentifier("query").focused($focus, equals: "query")
            .onChange(of: query, initial: true) { _, value in searchResults = clock.search(value) }
        note("Try Kyoto, FN31pr or 41.72, -72.73")
        if searchResults.isEmpty { note("No matches. Try another city or grid square.") }
        ForEach(searchResults, id: \.self) { p in
            action(p.name, value: p.region + "  ·  " + p.grid, id: "pick-" + p.name) {
                clock.choose(p, for: target)
            }
        }
    }
    @ViewBuilder private func location(_ place: Place, _ index: Int?) -> some View {
        if let route = frame.route {
            pair(place.grid, String(format: "%.2f, %.2f", place.lat, place.lon), color: .gold)
            Text(route.clock).font(.system(size: 56, weight: .bold, design: .rounded)).monospacedDigit()
            note(route.date + "  ·  " + route.abbr)
            pair("Sunrise", route.rise ?? "—")
            pair("Sunset", route.set ?? "—")
            if route.bearing != nil {
                caption("From " + settings.station)
                pair("Distance", settings.distance(route.distance))
                pair("True heading", route.bearing.map(degrees) ?? "—", color: .sea)
                action(
                    clock.longPath ? "Use short path" : "Use long path", icon: "arrow.triangle.swap", id: "path"
                ) { clock.longPath.toggle() }
            }
            if let index {
                action("Change clock city", icon: "clock", id: "replace") { clock.push(.find(.clock(index))) }
            }
            action(place == settings.home ? "Edit home station" : "Set as home station", icon: "house") {
                if place == settings.home {
                    clock.push(.find(.home))
                } else {
                    clock.settings.home = place
                    clock.dismiss()
                }
            }
        }
    }

    @ViewBuilder private var about: some View {
        action("Privacy policy", icon: "hand.raised", id: "privacy") { clock.push(.privacy) }
        note("Support at geoline.app/support/")
        note(
            "GeoLine is a world clock for amateur radio. The gold line marks sunrise and sunset. The ruler shows solar time by longitude. The clocks below the map show local civil time."
        )
        note(
            "Satellite positions use CelesTrak orbit data and SGP4. Green symbols are above your station’s geometric horizon. A pass does not guarantee an active transmitter. Predictions stop seven days from each orbit epoch."
        )
        note(
            "The NCDXF/IARU beacon layer follows the published schedule. Time zones near borders, line of sight and sunrise and sunset are estimates."
        )
        caption("Data and software")
        note(
            "NASA Earth Observatory, NASA SVS / LROC, Natural Earth, GeoNames (CC BY 4.0), Astronomy Engine, tz-lookup, satellite.js, Hams.at, CelesTrak and AMSAT."
        )
        note("Source and full credits at github.com/erikbuild/GeoLine")
    }

    private static let privacyText = Bundle.main.url(forResource: "Privacy", withExtension: "txt")
        .flatMap { try? String(contentsOf: $0, encoding: .utf8) }

    @ViewBuilder private var privacy: some View {
        note(Self.privacyText ?? "Read the GeoLine privacy policy at geoline.app/privacy/")
    }
}
