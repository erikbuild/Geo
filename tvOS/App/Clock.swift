import JavaScriptCore
import SwiftUI

struct Point: Decodable {
    let lat, lon: Double
}

struct Place: Hashable, Codable {
    let name, zone, grid, region: String
    let lat, lon: Double
    var point: Point { Point(lat: lat, lon: lon) }
}

struct Satellite: Identifiable, Decodable {
    struct Position: Decodable {
        let lat, lon, altitude, azimuth, elevation, range: Double
        var point: Point { Point(lat: lat, lon: lon) }
    }
    let id: Int
    let name, alias, mode, downlink: String
    let point: Position?
}

struct Activation: Identifiable, Hashable, Codable {
    struct Site: Hashable, Codable {
        let name: String
        let lat, lon: Double
    }
    struct Window: Hashable, Codable {
        let set: Double
    }
    let id, call, grids, satellite, schedule, radio, comment, visibility, previewTime: String
    let number: Int
    let sites: [Site]
    let start: Double
    let preview: Double?
    let overlap: Window?
}

struct ActivationList: Decodable {
    let checked: Double
    let items: [Activation]
}

struct Snapshot: Decodable {
    struct Sky: Decodable {
        let sun, moon: Point
        let phase: Double
    }
    struct Dial: Decodable {
        let clock, weekday: String
        let night: Bool
    }
    struct Tracking: Decodable {
        struct Pass: Decodable {
            let date, rise, peak, set: String
            let max, peakMS: Double
        }
        let grid, coords, epoch: String
        let ring, track: [Point]
        let pass: Pass?
    }
    struct Route: Decodable {
        let distance: Double
        let bearing: Double?
        let points: [Point]
        let rise, set: String?
        let date, clock, abbr: String
    }
    struct Beacon: Decodable {
        let name, frequency: String
        let lat, lon: Double
        let remaining: Int
    }
    let ms: Double
    let date, utc: String
    let sky: Sky
    let clocks: [Dial]
    let satellites: [Satellite]
    let links: [[Point]]
    let beacon: Beacon
    let detail: Tracking?
    let route: Route?
}

enum Layer: String, CaseIterable, Codable {
    case satellites = "Ham satellites"
    case peters = "Gall–Peters (experimental)"
    case cities = "City names"
    case home = "Home station"
    case day = "Day & night"
    case line = "Gray line"
    case sun = "Sun"
    case moon = "Moon & phase"
    case grid = "Latitude & longitude"
    case borders = "Country borders"
    case maidenhead = "Maidenhead fields"
    case beacons = "Beacon schedule"
    case follow = "Follow the Sun"
}

struct Catalog: Decodable {
    let dials, labels: [Place]
    let home: Place
    let frequencies: [String]
    let ids: [Int]
}

struct Settings: Codable {
    var home: Place
    var dials: [Place]
    var satellites: Set<Int>
    var layers: Set<Layer> = [.satellites, .cities, .home, .day, .line, .sun, .moon, .grid, .borders]
    var band = 0
    var miles = false
    // Older installs persisted keepAwake=false even when nobody touched it.
    // A new optional key gives existing stations the new default exactly once.
    private var allowScreenSaver: Bool?
    var keepAwake: Bool {
        get { allowScreenSaver != true }
        set { allowScreenSaver = !newValue }
    }
    var call = ""

    init(_ catalog: Catalog) {
        home = catalog.home
        dials = catalog.dials
        satellites = Set(catalog.ids)
    }

    var station: String { call.isEmpty ? home.name : call }
    func distance(_ km: Double) -> String {
        let amount = Int((km * (miles ? 0.621371192 : 1)).rounded())
        return amount.formatted() + (miles ? " mi" : " km")
    }
}

// One JavaScriptCore context runs the same bundled ephemerides, SGP4, locator,
// time zone and path calculations as the browser. No HTML or JavaScript downloads.
@MainActor
final class Engine {
    private let context: JSContext
    private let bridge: JSValue
    private let decoder = JSONDecoder()
    enum EngineError: Error {
        case missing(String)
        case failed(String)
    }

    init() throws {
        guard let js = JSContext() else { throw EngineError.failed("JavaScriptCore") }
        context = js
        for path in [
            "assets/vendor/astronomy.js", "assets/vendor/timezone.js", "assets/vendor/sgp4.js",
            "assets/cities.js", "assets/borders.js", "assets/orbits.js", "src/geoline.js",
            "src/orbits.js", "src/activations.js", "Engine.js",
        ] {
            guard let url = Bundle.main.url(forResource: path, withExtension: nil) else {
                throw EngineError.missing(path)
            }
            js.evaluateScript(try String(contentsOf: url, encoding: .utf8), withSourceURL: url)
            if let error = js.exception { throw EngineError.failed(path + " " + error.description) }
        }
        guard let api = js.objectForKeyedSubscript("Television"), !api.isUndefined else {
            throw EngineError.failed("Engine.js")
        }
        bridge = api
    }

    func read<T: Decodable>(_ method: String, _ args: [Any] = []) throws -> T {
        let reply = bridge.invokeMethod(method, withArguments: args)
        guard context.exception == nil, let text = reply?.toString() else {
            throw EngineError.failed(context.exception?.description ?? method)
        }
        return try decoder.decode(T.self, from: Data(text.utf8))
    }

    func object(_ value: some Encodable) throws -> Any {
        try JSONSerialization.jsonObject(with: JSONEncoder().encode(value))
    }

    private let defaults = UserDefaults.standard
    private let alertsKey = "GeoLineTV.hams"

    func restoreAlerts(now: Double) {
        if let saved = defaults.string(forKey: alertsKey) {
            _ = bridge.invokeMethod("ingestAlerts", withArguments: [saved, now])
        }
    }

    func saveAlerts(_ text: String, now: Double) throws {
        guard let result = bridge.invokeMethod("ingestAlerts", withArguments: [text, now]),
            result.isString, let json = result.toString()
        else { throw EngineError.failed("Invalid Hams.at response") }
        defaults.set(json, forKey: alertsKey)
    }

    private let cacheKey = "GeoLineTV.orbits"
    private struct Elements: Codable {
        let csv: String
        let checked: Double
    }

    private func load(_ data: Elements) -> Bool {
        bridge.invokeMethod("ingest", withArguments: [data.csv, data.checked])?.toBool() == true
    }

    func loadCachedElements() {
        if let saved = defaults.data(forKey: cacheKey),
            let data = try? decoder.decode(Elements.self, from: saved)
        {
            _ = load(data)
        }
    }

    func refreshElements() async -> Bool {
        let now = Date.now.timeIntervalSince1970 * 1000
        let retryKey = cacheKey + ".attempt"
        let attempt = defaults.double(forKey: retryKey)
        guard let checked = bridge.invokeMethod("checked", withArguments: [])?.toDouble(),
            now - checked >= 21_600_000, now - attempt >= 7_200_000 || now < attempt,
            let feed = bridge.forProperty("feed")?.toString(), let url = URL(string: feed)
        else { return false }
        defaults.set(now, forKey: retryKey)
        do {
            let (data, response) = try await URLSession.shared.data(
                for: URLRequest(url: url, timeoutInterval: 15))
            guard (response as? HTTPURLResponse)?.statusCode == 200, data.count < 500_000,
                let csv = String(data: data, encoding: .utf8)
            else { return false }
            let elements = Elements(csv: csv, checked: now)
            guard load(elements) else { return false }
            defaults.set(try JSONEncoder().encode(elements), forKey: cacheKey)
            return true
        } catch { return false }  // The last usable catalog stays in memory.
    }
}

enum PickerTarget: Hashable {
    case home, find
    case clock(Int)
}
enum Panel: Hashable {
    case controls, layers, time, satellites
    case activations, activation(Activation)
    case satellite(Int)
    case find(PickerTarget)
    case place(Place, Int?)
    case about, privacy
}

@MainActor
final class Clock: ObservableObject {
    private let engine: Engine
    let catalog: Catalog
    let art: EarthArt
    private static let key = "GeoLineTV.settings"
    @Published private(set) var frame: Snapshot!
    @Published private(set) var panels = [Panel]()
    @Published private(set) var simulation: Double?
    @Published private(set) var playing = false
    @Published private(set) var alerts = ActivationList(checked: 0, items: [])
    @Published private(set) var checkingAlerts = false
    @Published var localOnly = false
    private var lastAttempt = 0.0
    @Published var longPath = false { didSet { update() } }
    @Published var settings: Settings {
        didSet {
            if let data = try? JSONEncoder().encode(settings) {
                UserDefaults.standard.set(data, forKey: Self.key)
            }
            update()
        }
    }

    init() throws {
        let engine = try Engine()
        self.engine = engine
        let setup: Catalog = try engine.read("setup")
        catalog = setup
        art = try EarthArt(engine: engine)
        if let data = UserDefaults.standard.data(forKey: Self.key),
            let saved = try? JSONDecoder().decode(Settings.self, from: data),
            saved.dials.count == setup.dials.count, setup.frequencies.indices.contains(saved.band)
        {
            settings = saved
        } else {
            settings = Settings(setup)
        }
        engine.loadCachedElements()
        engine.restoreAlerts(now: now)
        frame = try calculate()
    }

    var panel: Panel? { panels.last }
    var tracking: Bool {
        panel == .satellites || panel == .activations || selectedID != nil
            || (settings.layers.contains(.satellites) && !settings.satellites.isEmpty)
    }
    var selectedID: Int? {
        if case .satellite(let id) = panel { return id }
        if let activation, activation.preview != nil { return activation.number }
        return nil
    }
    var activation: Activation? {
        if case .activation(let alert) = panel { return alert }
        return nil
    }
    var destination: Place? {
        if case .place(let p, _) = panel { return p }
        return nil
    }
    var selected: Satellite? { frame.satellites.first { $0.id == selectedID } }
    // The inspector occupies the eastern third. Keep a tracked spacecraft or
    // the midpoint of a short path centered in the exposed 240 degrees.
    var center: Double {
        func wrap(_ value: Double) -> Double { value - 360 * floor((value + 180) / 360) }
        if let p = selected?.point { return wrap(p.lon + 60) }
        if let destination {
            return wrap(settings.home.lon + wrap(destination.lon - settings.home.lon) / 2 + 60)
        }
        return settings.layers.contains(.follow) ? frame.sky.sun.lon : 0
    }
    var simulated: Bool { simulation != nil || activation?.preview != nil }
    private var now: Double { (Date.now.timeIntervalSince1970 * 1000).rounded(.down) }

    private func calculate() throws -> Snapshot {
        let target: Any = try destination.map { try engine.object($0) } ?? NSNull()
        let alert: Any = try activation.map { try engine.object($0) } ?? NSNull()
        return try engine.read(
            "frame",
            [
                activation?.preview ?? simulation ?? now, try engine.object(settings),
                selectedID ?? 0, target, longPath, playing, alert,
            ])
    }
    func update() {
        do { frame = try calculate() } catch { print("Clock update failed", error) }
    }

    func refreshElements() async {
        if await engine.refreshElements() {
            update()
            if panel == .activations { listAlerts() }
        }
    }
    private func listAlerts() {
        if let list: ActivationList = try? engine.read("alerts", [engine.object(settings.home), now]) {
            alerts = list
        }
    }
    func refreshAlerts() async {
        listAlerts()
        guard !checkingAlerts, now - alerts.checked >= 900_000, now - lastAttempt >= 60_000 else { return }
        checkingAlerts = true
        lastAttempt = now
        defer { checkingAlerts = false }
        do {
            let text = try await Hams.alerts()
            try engine.saveAlerts(text, now: now)
            listAlerts()
        } catch {
            if Task.isCancelled { lastAttempt = 0 }
        }
    }
    func tick() {
        if activation?.preview != nil { return }
        if playing { simulation = (simulation ?? now) + 60_000 }
        if playing || !simulated { update() }
    }
    func travel(to ms: Double?) {
        playing = false
        simulation = ms
        update()
    }
    func playPause() {
        if activation?.preview != nil { return }
        if playing {
            playing = false
        } else {
            simulation = frame.ms
            playing = true
        }
        update()
    }
    func search(_ text: String) -> [Place] {
        (try? engine.read("search", [text])) ?? []
    }
    func push(_ item: Panel) {
        panels.append(item)
        longPath = false
    }
    func back() {
        if !panels.isEmpty { panels.removeLast() }
        longPath = false
    }
    func dismiss() {
        panels.removeAll()
        longPath = false
    }
    func choose(_ place: Place, for target: PickerTarget) {
        back()
        switch target {
        case .find: push(.place(place, nil))
        case .home: settings.home = place
        case .clock(let index):
            settings.dials[index] = place
            if destination != nil { back() }
            push(.place(place, index))
        }
    }
    func toggle(_ layer: Layer) {
        if settings.layers.contains(layer) {
            settings.layers.remove(layer)
        } else {
            settings.layers.insert(layer)
        }
    }
    func toggleSatellite(_ id: Int) {
        if settings.satellites.contains(id) && settings.layers.contains(.satellites) {
            settings.satellites.remove(id)
        } else {
            settings.satellites.insert(id)
            settings.layers.insert(.satellites)
        }
    }
}
