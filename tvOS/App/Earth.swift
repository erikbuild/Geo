import ImageIO
import SwiftUI

extension Color {
    static let gold = Color(red: 1, green: 0.73, blue: 0.32)
    static let sea = Color(red: 0.52, green: 0.89, blue: 1)
    static let live = Color(red: 0.35, green: 0.89, blue: 0.65)
    static let muted = Color(red: 0.67, green: 0.73, blue: 0.81)
    static let ink = Color(red: 0.035, green: 0.06, blue: 0.096)
    static let panel = Color(red: 0.063, green: 0.099, blue: 0.146)
}

struct EarthArt {
    let day, night, moon: Image
    let borders, petersBorders: Path

    @MainActor init(engine: Engine) throws {
        func image(_ name: String) throws -> Image {
            // Decode at most 4K across, including on the older HD hardware.
            let options =
                [
                    kCGImageSourceCreateThumbnailFromImageAlways: true,
                    kCGImageSourceThumbnailMaxPixelSize: 3840,
                    kCGImageSourceShouldCacheImmediately: true,
                ] as CFDictionary
            guard let url = Bundle.main.url(forResource: "assets/" + name, withExtension: nil),
                let source = CGImageSourceCreateWithURL(url as CFURL, nil),
                let cg = CGImageSourceCreateThumbnailAtIndex(source, 0, options)
            else {
                throw Engine.EngineError.missing(name)
            }
            return Image(decorative: cg, scale: 1)
        }
        day = try image("day.webp")
        night = try image("night.webp")
        moon = try image("moon.png")
        let outlines: [[Double]] = try engine.read("boundaries")
        func outline(_ northing: (Double) -> Double) -> Path {
            Path { path in
                for line in outlines {
                    for i in stride(from: 0, to: line.count - 1, by: 2) {
                        let point = CGPoint(x: line[i] / 1000, y: -northing(line[i + 1] / 1000))
                        if i == 0 { path.move(to: point) } else { path.addLine(to: point) }
                    }
                }
            }
        }
        borders = outline { $0 }
        petersBorders = outline(petersNorthing)
    }
}

private let rad = Double.pi / 180
private func petersNorthing(_ lat: Double) -> Double { 90 * sin(lat * rad) }
private func wrap(_ lon: Double) -> Double { lon - 360 * floor((lon + 180) / 360) }

struct Earth: View {
    private static let petersHeight = 898.0
    static let petersWidth = petersHeight * Double.pi / 2
    private let peters: Bool
    private var width: Double { peters ? Self.petersWidth : 1920 }
    private var height: Double { peters ? Self.petersHeight : 738 }
    private var dx: Double { width / 360 }
    private var dy: Double { height / (peters ? 180 : 144) }
    @ObservedObject var clock: Clock
    private var frame: Snapshot { clock.frame }
    private var settings: Settings { clock.settings }
    private var layers: Set<Layer> { settings.layers }
    private let center, latitude: Double

    init(clock: Clock) {
        self.clock = clock
        center = clock.center
        peters = clock.settings.layers.contains(.peters)
        // Only the standard map crops the poles and needs to follow a target.
        let target = clock.selected?.point?.lat ?? clock.destination?.lat ?? clock.settings.home.lat
        latitude = peters ? 0 : min(18, max(-18, max(target - 64, min(6, target + 54))))
    }

    private func x(_ lon: Double) -> Double { width / 2 + wrap(lon - center) * dx }
    private func y(_ lat: Double) -> Double {
        height / 2 + (latitude - (peters ? petersNorthing(lat) : lat)) * dy
    }
    private func pixel(_ p: Point) -> CGPoint { CGPoint(x: x(p.lon), y: y(p.lat)) }
    private var shift: Double { -center * dx }
    private var offsets: [Double] { shift == 0 ? [0] : [shift, shift + (shift < 0 ? width : -width)] }

    var body: some View {
        ZStack {
            let sun = frame.sky.sun
            ForEach(offsets.indices, id: \.self) { index in
                clock.art.day.resizable()
                    .frame(width: width, height: dy * 180)
                    .colorEffect(
                        ShaderLibrary.twilight(
                            .image(clock.art.night),
                            .float2(width, dy * 180), .float2(sun.lon * rad, sun.lat * rad),
                            .float(layers.contains(.line) ? 1 : 0)), isEnabled: layers.contains(.day)
                    )
                    .distortionEffect(
                        ShaderLibrary.gallPeters(.float(height)),
                        maxSampleOffset: CGSize(width: 0, height: height * 0.11), isEnabled: peters
                    )
                    .offset(x: offsets[index], y: latitude * dy)
            }
            Canvas { context, _ in
                drawGeography(&context)
                drawRoutes(&context)
                drawLabels(&context)
            }
            .frame(width: width, height: height)
            VStack {
                Spacer()
                HStack(spacing: 20) {
                    Label(settings.station, systemImage: "antenna.radiowaves.left.and.right")
                        .foregroundStyle(Color.gold)
                    Text(settings.home.grid).foregroundStyle(.white)
                    Spacer()
                    if layers.contains(.beacons) {
                        Text(
                            "Scheduled   " + frame.beacon.name + "   " + frame.beacon.frequency + " MHz   "
                                + String(frame.beacon.remaining) + "s"
                        )
                        .foregroundStyle(Color.gold)
                    } else if clock.simulated {
                        Text(clock.playing ? "Time lapse  ·  1 min/s" : "Time travel").foregroundStyle(
                            Color.gold)
                    } else if layers.contains(.satellites) {
                        let count = frame.satellites.filter {
                            settings.satellites.contains($0.id) && $0.point != nil
                        }.count
                        if count > 0 {
                            HStack(spacing: 9) {
                                OrbitSymbol()
                                Text("\(count) tracked")
                            }.foregroundStyle(Color.sea)
                        } else if !settings.satellites.isEmpty {
                            Text("Orbit data unavailable").foregroundStyle(Color.gold)
                        }
                    }
                }
                .lineLimit(1).font(.system(size: 23, weight: .medium))
                .padding(.horizontal, 82).padding(.bottom, 22).padding(.top, 38)
                .background(
                    LinearGradient(
                        colors: [.clear, Color.ink.opacity(0.9)], startPoint: .top, endPoint: .bottom))
            }.frame(width: width, height: height)
        }
        .frame(width: width, height: height).clipped()
    }

    private func drawGeography(_ c: inout GraphicsContext) {
        if layers.contains(.borders) {
            for offset in offsets {
                let transform = CGAffineTransform(translationX: width / 2 + offset, y: y(0)).scaledBy(
                    x: dx, y: dy)
                let borders = peters ? clock.art.petersBorders : clock.art.borders
                c.stroke(borders.applying(transform), with: .color(.white.opacity(0.31)), lineWidth: 0.85)
            }
        }
        let maiden = layers.contains(.maidenhead)
        if layers.contains(.grid) || maiden {
            var grid = Path()
            let sx = maiden ? 20 : 15
            let sy = maiden ? 10 : 15
            for lon in stride(from: -180, to: 180, by: sx) {
                let a = x(Double(lon))
                grid.move(to: CGPoint(x: a, y: 0))
                grid.addLine(to: CGPoint(x: a, y: height))
            }
            for lat in stride(from: -90, to: 90, by: sy) {
                let a = y(Double(lat))
                grid.move(to: CGPoint(x: 0, y: a))
                grid.addLine(to: CGPoint(x: width, y: a))
            }
            c.stroke(grid, with: .color(.sea.opacity(maiden ? 0.42 : 0.19)), lineWidth: 1)
            if maiden {
                let abc = Array("ABCDEFGHIJKLMNOPQR")
                for i in 0..<18 {
                    for j in 0..<18 {
                        let top = y(Double(j * 10 - 80)), bottom = y(Double(j * 10 - 90))
                        guard bottom - top >= 20 else { continue }
                        let value = String(abc[i]) + String(abc[j])
                        c.draw(
                            Text(value).font(.system(size: 17, weight: .medium)).foregroundColor(
                                .sea.opacity(0.56)),
                            at: CGPoint(x: x(Double(i * 20 - 170)), y: (top + bottom) / 2))
                    }
                }
            }
        }
        if layers.contains(.line) && !layers.contains(.day) {
            let sun = frame.sky.sun
            let points = (0...720).map { i in
                let a = Double(i) * rad / 2
                return Point(
                    lat: asin(cos(sun.lat * rad) * cos(a)) / rad,
                    lon: sun.lon + atan2(sin(a), -sin(sun.lat * rad) * cos(a)) / rad)
            }
            curve(&c, points, .gold)
        }
    }

    private func curve(_ c: inout GraphicsContext, _ points: [Point], _ color: Color, dash: [CGFloat] = []) {
        var line = Path()
        var previous: CGPoint?
        for p in points {
            let current = pixel(p)
            if let prev = previous {
                if abs(current.x - prev.x) > width / 2 {
                    let jump = current.x > prev.x ? -width : width
                    line.addLine(to: CGPoint(x: current.x + jump, y: current.y))
                    line.move(to: CGPoint(x: prev.x - jump, y: prev.y))
                }
                line.addLine(to: current)
            } else {
                line.move(to: current)
            }
            previous = current
        }
        c.stroke(line, with: .color(.ink.opacity(0.55)), style: StrokeStyle(lineWidth: 5, dash: dash))
        c.stroke(line, with: .color(color), style: StrokeStyle(lineWidth: 2.5, dash: dash))
    }

    private func drawRoutes(_ c: inout GraphicsContext) {
        if let route = frame.route { curve(&c, route.points, .sea, dash: [12, 7]) }
        for link in frame.links { curve(&c, link, .gold, dash: [8, 5]) }
        if let orbit = frame.detail {
            curve(&c, orbit.track, .sea)
            curve(&c, orbit.ring, (clock.selected?.point?.elevation ?? -90) >= 0 ? .live : .sea, dash: [6, 6])
            for point in orbit.track.enumerated() where point.offset > 0 && point.offset % 60 == 0 {
                let p = pixel(point.element)
                c.fill(Path(ellipseIn: box(p, 4)), with: .color(.white))
            }
        }
    }

    private func box(_ p: CGPoint, _ r: Double) -> CGRect {
        CGRect(x: p.x - r, y: p.y - r, width: 2 * r, height: 2 * r)
    }

    private func bodies(_ c: inout GraphicsContext) -> [CGRect] {
        var used = [CGRect]()
        if layers.contains(.sun) {
            let p = pixel(frame.sky.sun)
            let glow = Gradient(colors: [.white, Color.gold.opacity(0.55), .clear])
            c.fill(
                Path(ellipseIn: box(p, 85)),
                with: .radialGradient(glow, center: p, startRadius: 0, endRadius: 85))
            c.fill(
                Path(ellipseIn: box(p, 18)),
                with: .radialGradient(
                    Gradient(colors: [.white, .gold]), center: p, startRadius: 2, endRadius: 21))
            c.stroke(Path(ellipseIn: box(p, 24)), with: .color(.white.opacity(0.84)), lineWidth: 1.3)
            for i in 0..<16 {
                let a = Double(i) * Double.pi / 8
                func ray(_ r: Double) -> CGPoint { CGPoint(x: p.x + r * cos(a), y: p.y + r * sin(a)) }
                var line = Path()
                line.move(to: ray(28))
                line.addLine(to: ray(i % 2 == 0 ? 40 : 34))
                c.stroke(line, with: .color(.white.opacity(0.86)), lineWidth: 1.8)
            }
            used.append(box(p, 40))
        }
        if layers.contains(.moon) {
            let p = pixel(frame.sky.moon)
            let r = 19.0
            let disk = Path(ellipseIn: box(p, r))
            c.drawLayer { group in
                group.clip(to: disk)
                group.draw(clock.art.moon, in: box(p, r))
                let phase = frame.sky.phase * rad
                var shade = Path()
                for n in 0...96 {
                    let a = Double(n) * Double.pi / 48
                    let k = n <= 48 ? -1.0 : cos(phase)
                    let x = p.x + (phase < Double.pi ? 1.0 : -1.0) * k * sin(a) * r
                    let q = CGPoint(x: x, y: p.y + r * cos(a))
                    if n == 0 { shade.move(to: q) } else { shade.addLine(to: q) }
                }
                group.fill(shade, with: .color(.ink.opacity(0.85)))
            }
            c.stroke(disk, with: .color(.white.opacity(0.65)), lineWidth: 1.3)
            used.append(box(p, 23))
        }
        return used
    }

    private func drawLabels(_ c: inout GraphicsContext) {
        var occupied = bodies(&c)
        let area = CGRect(x: 19, y: 6, width: width - 38, height: height - 72)
        func free(_ rect: CGRect) -> Bool {
            area.contains(rect) && !occupied.contains(where: { $0.intersects(rect) })
        }
        func label(
            _ point: CGPoint, _ name: String, _ color: Color, satellite: Bool = false, city: Bool = false,
            selected: Bool = false
        ) {
            // Keep the clock still during a polar crossing. An arrow at the
            // satellite's longitude marks the direction beyond the map edge.
            var p = point
            if satellite { p.y = max(area.minY + 18, min(area.maxY - 18, point.y)) }
            guard p.y >= 0 && p.y <= height else { return }
            let size = city ? 18.0 : 20.0
            let text = c.resolve(
                Text(name).font(.system(size: size, weight: city ? .medium : .semibold)).foregroundColor(color))
            let w = ceil(text.measure(in: CGSize(width: 360, height: 42)).width) + 14
            let gap = satellite ? 24.0 : city ? 8.0 : 16.0
            let spots = [
                CGPoint(x: p.x + gap + w / 2, y: p.y), CGPoint(x: p.x - gap - w / 2, y: p.y),
                CGPoint(x: p.x, y: p.y - gap - 16), CGPoint(x: p.x, y: p.y + gap + 16),
            ]
            let rect = spots.map { CGRect(x: $0.x - w / 2, y: $0.y - 15, width: w, height: 30) }.first(
                where: free)
            if city && (!free(box(p, 7)) || rect == nil) { return }
            if p.y != point.y {
                let sign = point.y < p.y ? -1.0 : 1.0
                let arrow = Path { path in
                    path.move(to: CGPoint(x: p.x - 11, y: p.y - sign * 6))
                    path.addLine(to: CGPoint(x: p.x, y: p.y + sign * 6))
                    path.addLine(to: CGPoint(x: p.x + 11, y: p.y - sign * 6))
                }
                c.stroke(arrow, with: .color(.ink), lineWidth: 8)
                c.stroke(arrow, with: .color(color), lineWidth: 4)
            } else if satellite {
                var g = c
                g.translateBy(x: p.x, y: p.y)
                g.rotate(by: .degrees(-40))
                if selected { g.stroke(Path(ellipseIn: box(.zero, 22)), with: .color(color), lineWidth: 2.5) }
                let symbol = Path { path in
                    path.addRect(CGRect(x: -15, y: -5, width: 10, height: 10))
                    path.addRect(CGRect(x: -3.7, y: -8, width: 7.4, height: 16))
                    path.addRect(CGRect(x: 5, y: -5, width: 10, height: 10))
                }
                g.stroke(symbol, with: .color(.ink), lineWidth: 3.8)
                g.fill(symbol, with: .color(color))
                g.fill(Path(CGRect(x: -7, y: -1, width: 14, height: 2)), with: .color(color))
                for i in [-11.0, 9.0] {
                    g.fill(Path(CGRect(x: i, y: -5, width: 1.7, height: 10)), with: .color(.ink))
                }
            } else {
                if !city {
                    c.fill(Path(ellipseIn: box(p, 13)), with: .color(.ink.opacity(0.66)))
                    c.stroke(Path(ellipseIn: box(p, 13)), with: .color(color), lineWidth: 2.5)
                }
                c.fill(Path(ellipseIn: box(p, city ? 4 : 5)), with: .color(color))
            }
            occupied.append(box(p, gap - 1))
            if let rect {
                if !city { c.fill(Path(roundedRect: rect, cornerRadius: 6), with: .color(.ink.opacity(0.88))) }
                c.drawLayer { t in
                    t.addFilter(.shadow(color: .black, radius: 2))
                    t.draw(text, at: CGPoint(x: rect.midX, y: rect.midY))
                }
                occupied.append(rect.insetBy(dx: -3, dy: -1))
            }
        }
        if let destination = clock.destination { label(pixel(destination.point), destination.name, .sea) }
        if let alert = clock.activation, alert.preview != nil {
            for site in alert.sites {
                label(pixel(Point(lat: site.lat, lon: site.lon)), site.name, .gold)
            }
        }
        if layers.contains(.home) && clock.destination != settings.home {
            label(pixel(settings.home.point), settings.station, .gold)
        }
        if layers.contains(.beacons) {
            let b = frame.beacon
            label(pixel(Point(lat: b.lat, lon: b.lon)), b.name, .gold)
        }
        for s in frame.satellites {
            let selected = s.id == clock.selectedID
            if let p = s.point, selected || (layers.contains(.satellites) && settings.satellites.contains(s.id))
            {
                label(
                    pixel(p.point), s.name, p.elevation >= 0 ? .live : .sea, satellite: true, selected: selected
                )
            }
        }
        if layers.contains(.cities) {
            for city in settings.dials + clock.catalog.labels {
                label(pixel(city.point), city.name, .white, city: true)
            }
        }
    }
}
