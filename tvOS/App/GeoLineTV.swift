import SwiftUI

@main
struct GeoLineTV: App {
    @State private var clock: Clock?
    @State private var failure: String?

    var body: some Scene {
        WindowGroup {
            Group {
                if let clock {
                    Dashboard(clock: clock)
                } else if let failure {
                    Text("Could not open GeoLine. " + failure)
                } else {
                    ProgressView("GeoLine")
                }
            }
            .preferredColorScheme(.dark)
            .task {
                guard clock == nil else { return }
                do { clock = try Clock() } catch {
                    failure = String(describing: error)
                    print("GeoLine start failed", error)
                }
            }
        }
    }
}

struct Dashboard: View {
    @ObservedObject var clock: Clock
    @Environment(\.scenePhase) private var phase
    @FocusState private var focus: String?
    @State private var lastFocus = "satellites"
    var body: some View {
        GeometryReader { proxy in
            ZStack {
                VStack(spacing: 0) {
                    Header(focus: $focus, clock: clock).frame(height: 134).focusSection()
                    if clock.settings.layers.contains(.peters) {
                        HStack(spacing: 0) {
                            Dials(clock: clock, focus: $focus, indices: 0..<3).focusSection()
                            world.frame(width: Earth.petersWidth)
                            Dials(clock: clock, focus: $focus, indices: 3..<6).focusSection()
                        }
                    } else {
                        world
                        Dials(clock: clock, focus: $focus).frame(height: 160).focusSection()
                    }
                }.frame(width: 1920, height: 1080)
                    .id(clock.panel != nil)
                    .disabled(clock.panel != nil)
                    .accessibilityHidden(clock.panel != nil)
                if let screen = clock.panel {
                    RemotePanel(clock: clock, screen: screen)
                        .id(screen)
                        .onExitCommand { clock.back() }
                }
            }
            .frame(width: 1920, height: 1080)
            .background(Color.ink)
            .scaleEffect(min(proxy.size.width / 1920, proxy.size.height / 1080))
            .frame(width: proxy.size.width, height: proxy.size.height)
        }
        .ignoresSafeArea()
        .background(Color.ink)
        .onChange(of: focus) { _, value in
            if let value, clock.panel == nil { lastFocus = value }
        }
        .task(id: clock.panel) {
            if clock.panel == nil {
                try? await Task.sleep(for: .milliseconds(100))
                if !Task.isCancelled { focus = lastFocus }
            } else {
                focus = nil
            }
        }
        .onPlayPauseCommand { clock.playPause() }
        .onChange(of: phase == .active && clock.settings.keepAwake, initial: true) { _, awake in
            UIApplication.shared.isIdleTimerDisabled = awake
        }
        .onDisappear { UIApplication.shared.isIdleTimerDisabled = false }
        .task(id: phase) {
            guard phase == .active else { return }
            clock.update()
            while !Task.isCancelled {
                let now = Date.now.timeIntervalSince1970
                try? await Task.sleep(for: .seconds(1.02 - (now - floor(now))))
                if !Task.isCancelled { clock.tick() }
            }
        }
        .task(id: phase == .active && clock.tracking) {
            guard phase == .active && clock.tracking else { return }
            while !Task.isCancelled {
                await clock.refreshElements()
                try? await Task.sleep(for: .seconds(900))
            }
        }
        .task(id: phase == .active && clock.panel == .activations) {
            guard phase == .active && clock.panel == .activations else { return }
            while !Task.isCancelled {
                await clock.refreshAlerts()
                try? await Task.sleep(for: .seconds(60))
            }
        }
    }

    private var world: some View {
        VStack(spacing: 0) {
            Ruler(frame: clock.frame, center: clock.center).frame(height: 48)
            Earth(clock: clock)
        }
    }
}

struct Tile: ButtonStyle {
    @Environment(\.isFocused) private var focused
    var accent: Color = .sea
    var idle: Color = .white.opacity(0.055)
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .foregroundStyle(focused ? Color.ink : Color.white)
            .background(focused ? accent : idle, in: RoundedRectangle(cornerRadius: 16))
            .overlay(
                RoundedRectangle(cornerRadius: 16).stroke(.white.opacity(focused ? 0.6 : 0.13), lineWidth: 1.4)
            )
            .scaleEffect(configuration.isPressed ? 0.96 : focused ? 1.034 : 1)
            .animation(.easeOut(duration: 0.14), value: focused)
    }
}

struct Header: View {
    let focus: FocusState<String?>.Binding
    @ObservedObject var clock: Clock
    var body: some View {
        ZStack {
            HStack(spacing: 14) {
                Image("Mark").resizable().frame(width: 61, height: 61)
                Text("GeoLine").font(.system(size: 51, weight: .bold, design: .rounded)).tracking(-2)
                Spacer()
                Button {
                    clock.push(.satellites)
                } label: {
                    HStack(spacing: 10) {
                        OrbitSymbol()
                        Text("Satellites")
                    }.padding(.horizontal, 24).frame(height: 62)
                }.accessibilityIdentifier("satellites").focused(focus, equals: "satellites")
                Button {
                    clock.push(.controls)
                } label: {
                    Label("Controls", systemImage: "slider.horizontal.3").padding(.horizontal, 24).frame(
                        height: 62)
                }.accessibilityIdentifier("controls").focused(focus, equals: "controls")
            }
            .font(.system(size: 25, weight: .semibold)).buttonStyle(Tile())
            .padding(.horizontal, 78)
            HStack(spacing: 20) {
                HStack(alignment: .firstTextBaseline, spacing: 12) {
                    Text(clock.frame.utc).font(.system(size: 56, weight: .semibold, design: .rounded))
                        .monospacedDigit()
                    Text("UTC").font(.system(size: 24, weight: .bold)).foregroundStyle(Color.gold)
                }
                Rectangle().frame(width: 1, height: 36).foregroundStyle(.white.opacity(0.24))
                Text(clock.frame.date).font(.system(size: 25, weight: .medium)).foregroundStyle(Color.muted)
                let tint: Color = clock.simulated ? .gold : .live
                HStack(spacing: 9) {
                    Circle().frame(width: 10, height: 10)
                    Text(clock.simulated ? "SIM" : "LIVE").font(.system(size: 18, weight: .bold)).tracking(1.3)
                }.foregroundStyle(tint).padding(.horizontal, 15).padding(.vertical, 9)
                    .background(tint.opacity(0.12), in: Capsule())
            }.offset(x: clock.panel == nil ? 0 : -170)
        }.padding(.top, 25).defaultFocus(focus, "satellites")
    }
}

struct Ruler: View {
    let frame: Snapshot
    let center: Double
    var body: some View {
        Canvas { c, size in
            let start = frame.ms.truncatingRemainder(dividingBy: 86_400_000) / 3_600_000 + center / 15 - 12
            let first = Int(floor(start * 4))
            for tick in first...(first + 97) {
                let x = (Double(tick) / 4 - start) * size.width / 24
                let hour = (tick / 4 % 24 + 24) % 24
                let major = tick % 4 == 0
                let color: Color = major ? (hour == 12 ? .gold : .muted) : .muted.opacity(0.45)
                if major {
                    c.draw(
                        Text(String(format: "%02d", hour)).font(.system(size: 19, weight: .semibold))
                            .foregroundColor(color),
                        at: CGPoint(x: x, y: 17))
                }
                let h = major ? 14.0 : 6.0
                c.fill(Path(CGRect(x: x, y: size.height - h, width: 1.7, height: h)), with: .color(color))
            }
        }.background(Color.panel)
    }
}

struct Dials: View {
    @ObservedObject var clock: Clock
    let focus: FocusState<String?>.Binding
    var indices = 0..<6
    var body: some View {
        let side = indices.count == 3
        let row = side ? AnyLayout(VStackLayout(spacing: 13)) : AnyLayout(HStackLayout(spacing: 13))
        let face = side ? AnyLayout(VStackLayout(spacing: 18)) : AnyLayout(HStackLayout(spacing: 15))
        row {
            ForEach(indices, id: \.self) { i in
                let p = clock.settings.dials[i]
                let dial = clock.frame.clocks[i]
                Button {
                    clock.push(.place(p, i))
                } label: {
                    face {
                        Analog(dial: dial, second: Int(clock.frame.utc.suffix(2)) ?? 0)
                        VStack(alignment: side ? .center : .leading, spacing: 2) {
                            HStack(spacing: 9) {
                                Text(p.name).font(.system(size: 22, weight: .medium))
                                Image(systemName: dial.night ? "moon.fill" : "sun.max.fill").font(
                                    .system(size: 17))
                            }
                            HStack(alignment: .firstTextBaseline, spacing: 7) {
                                Text(dial.clock).font(.system(size: 37, weight: .semibold, design: .rounded))
                                    .monospacedDigit()
                                Text(dial.weekday).font(.system(size: 18, weight: .medium))
                            }
                        }
                        .lineLimit(1).minimumScaleFactor(0.72)
                    }
                    .padding(.horizontal, 10).frame(maxWidth: .infinity, maxHeight: side ? .infinity : 98)
                }
                .opacity(clock.panel == nil || i < (side ? 3 : 4) ? 1 : 0)
                .buttonStyle(Tile(idle: .clear)).accessibilityIdentifier("dial-\(i)").focused(
                    focus, equals: "dial-\(i)")
            }
        }.padding(.horizontal, side ? 18 : 74).padding(.bottom, 26)
    }
}

private struct Analog: View {
    let dial: Snapshot.Dial
    let second: Int
    var body: some View {
        Canvas { c, _ in
            let values = dial.clock.split(separator: ":").compactMap { Double($0) }
            guard values.count == 2 else { return }
            let ring = Path(ellipseIn: CGRect(x: 1, y: 1, width: 68, height: 68))
            c.fill(ring, with: .color(.panel))
            c.stroke(ring, with: .color(.muted.opacity(0.65)), lineWidth: 1.4)
            func hand(_ value: Double, _ inner: Double, _ outer: Double, _ thickness: CGFloat, _ color: Color) {
                let a = (value / 30 - 0.5) * Double.pi
                func point(_ r: Double) -> CGPoint { CGPoint(x: 35 + cos(a) * r, y: 35 + sin(a) * r) }
                var p = Path()
                p.move(to: point(inner))
                p.addLine(to: point(outer))
                c.stroke(p, with: .color(color), style: StrokeStyle(lineWidth: thickness, lineCap: .round))
            }
            for i in 0..<60 {
                let major = i % 5 == 0
                hand(Double(i), major ? 26 : 29, 31, major ? 1.7 : 0.85, major ? .white : .muted)
            }
            hand(values[0] * 5 + values[1] / 12, -3, 16, 3.4, .white)
            hand(values[1] + Double(second) / 60, -4, 24, 2.3, .white)
            hand(Double(second), -6, 25, 1.6, .gold)
            c.fill(Path(ellipseIn: CGRect(x: 32.3, y: 32.3, width: 5.4, height: 5.4)), with: .color(.gold))
        }.frame(width: 70, height: 70)
    }
}

struct OrbitSymbol: View {
    var body: some View {
        ZStack {
            Rectangle().frame(width: 23, height: 2)
            HStack(spacing: 3) {
                Rectangle().frame(width: 8, height: 10)
                RoundedRectangle(cornerRadius: 1.2).frame(width: 7, height: 15)
                Rectangle().frame(width: 8, height: 10)
            }
        }.rotationEffect(.degrees(-40)).frame(width: 32, height: 32)
    }
}
