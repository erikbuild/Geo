import AppKit
import WebKit

@MainActor
final class ClockApp: NSObject, NSApplicationDelegate, NSWindowDelegate, WKScriptMessageHandler, WKNavigationDelegate {
    private var window: NSWindow!
    private var webView: WKWebView!
    private let statusItem = NSStatusBar.system.statusItem(withLength: NSStatusItem.squareLength)
    private let awakeItem = NSMenuItem(title: "Keep Display Awake", action: #selector(toggleAwake(_:)), keyEquivalent: "")
    private var awake: NSObjectProtocol?

    func applicationDidFinishLaunching(_ notification: Notification) {
        makeMenu()
        let config = WKWebViewConfiguration()
        config.userContentController.add(self, name: "geoline")
        config.userContentController.addScriptMessageHandler(HamsFeed(), contentWorld: .page, name: "hamsat")
        webView = WKWebView(frame: .zero, configuration: config)
        webView.navigationDelegate = self
        webView.underPageBackgroundColor = NSColor(calibratedRed: 0.035, green: 0.06, blue: 0.094, alpha: 1)

        let visible = NSScreen.main?.visibleFrame ?? NSRect(x: 0, y: 0, width: 1440, height: 900)
        let width = min(1480, visible.width * 0.94, (visible.height - 62) * 1.65)
        let rect = NSRect(x: 0, y: 0, width: width, height: width / 1.65)
        window = NSWindow(contentRect: rect, styleMask: [.titled, .closable, .miniaturizable, .resizable],
                          backing: .buffered, defer: false)
        window.title = "GeoLine"
        window.appearance = NSAppearance(named: .darkAqua)
        window.backgroundColor = webView.underPageBackgroundColor
        window.titlebarAppearsTransparent = true
        window.titlebarSeparatorStyle = .none
        window.contentMinSize = NSSize(width: 700, height: 430)
        window.contentView = webView
        window.delegate = self
        window.isReleasedWhenClosed = false
        window.center()
        window.setFrameAutosaveName("GeoLineClock")
        if let button = statusItem.button {
            let mark = NSImage(named: "GeoLineMenuTemplate")
            mark?.size = NSSize(width: 20, height: 20)
            mark?.isTemplate = true
            button.image = mark ?? NSImage(systemSymbolName: "globe", accessibilityDescription: "Show GeoLine")
            button.setAccessibilityLabel("Show GeoLine")
            button.toolTip = "Show GeoLine"
            button.target = self
            button.action = #selector(statusClicked(_:))
            button.sendAction(on: [.leftMouseUp, .rightMouseUp])
        }
        guard let file = Bundle.main.url(forResource: "index", withExtension: "html", subdirectory: "Web") else {
            NSApplication.shared.terminate(nil)
            return
        }
        webView.loadFileURL(file, allowingReadAccessTo: file.deletingLastPathComponent())
        showClock()
    }

    @objc private func showClock() {
        if NSApp.isHidden { NSApp.unhide(nil) }
        if window.isMiniaturized { window.deminiaturize(nil) }
        window.makeKeyAndOrderFront(nil)
        NSApp.activate()
        // A reopened window can become visible before macOS grants it focus.
        updateDisplayActivity()
    }

    @objc private func statusClicked(_ sender: NSStatusBarButton) {
        let event = NSApp.currentEvent
        guard event?.type == .rightMouseUp || event?.modifierFlags.contains(.control) == true else {
            showClock()
            return
        }
        let menu = NSMenu()
        menu.addItem(withTitle: "Show GeoLine", action: #selector(showClock), keyEquivalent: "").target = self
        menu.addItem(withTitle: "Settings…", action: #selector(showSettings), keyEquivalent: ",").target = self
        menu.addItem(.separator())
        menu.addItem(withTitle: "Quit GeoLine", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q").target = NSApp
        let bottom = sender.isFlipped ? sender.bounds.maxY : sender.bounds.minY
        menu.popUp(positioning: nil, at: NSPoint(x: 0, y: bottom), in: sender)
    }

    private func makeMenu() {
        let bar = NSMenu()
        NSApp.mainMenu = bar
        func menu(_ name: String) -> NSMenu {
            let item = NSMenuItem()
            let menu = NSMenu(title: name)
            bar.addItem(item)
            item.submenu = menu
            return menu
        }
        let app = menu("GeoLine")
        app.addItem(withTitle: "About GeoLine", action: #selector(showInfo), keyEquivalent: "").target = self
        app.addItem(.separator())
        app.addItem(withTitle: "Settings…", action: #selector(showSettings), keyEquivalent: ",").target = self
        app.addItem(.separator())
        app.addItem(withTitle: "Hide GeoLine", action: #selector(NSApplication.hide(_:)), keyEquivalent: "h")
        app.addItem(withTitle: "Quit GeoLine", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
        let edit = menu("Edit")
        edit.addItem(withTitle: "Cut", action: #selector(NSText.cut(_:)), keyEquivalent: "x")
        edit.addItem(withTitle: "Copy", action: #selector(NSText.copy(_:)), keyEquivalent: "c")
        edit.addItem(withTitle: "Paste", action: #selector(NSText.paste(_:)), keyEquivalent: "v")
        edit.addItem(withTitle: "Select All", action: #selector(NSText.selectAll(_:)), keyEquivalent: "a")
        edit.addItem(.separator())
        edit.addItem(withTitle: "Find Location…", action: #selector(find), keyEquivalent: "f").target = self
        let view = menu("View")
        awakeItem.target = self
        view.addItem(awakeItem)
        view.addItem(withTitle: "Always on Top", action: #selector(toggleFront(_:)), keyEquivalent: "").target = self
        view.addItem(.separator())
        let full = view.addItem(withTitle: "Enter Full Screen", action: #selector(NSWindow.toggleFullScreen(_:)), keyEquivalent: "f")
        full.keyEquivalentModifierMask = [.command, .control]
        let win = menu("Window")
        win.addItem(withTitle: "Show GeoLine", action: #selector(showClock), keyEquivalent: "1").target = self
        win.addItem(withTitle: "Minimize", action: #selector(NSWindow.miniaturize(_:)), keyEquivalent: "m")
        win.addItem(withTitle: "Close", action: #selector(NSWindow.performClose(_:)), keyEquivalent: "w")
        NSApp.windowsMenu = win
    }

    @objc private func toggleAwake(_ sender: NSMenuItem) {
        sender.state = sender.state == .on ? .off : .on
        updateDisplayActivity()
    }

    private func updateDisplayActivity(closing: Bool = false) {
        let showing = !closing && window.isVisible && !window.isMiniaturized && !NSApp.isHidden
        if showing && awakeItem.state == .on {
            guard awake == nil else { return }
            awake = ProcessInfo.processInfo.beginActivity(options: [.idleDisplaySleepDisabled],
                                                          reason: "Show the world clock continuously")
        } else if let awake {
            ProcessInfo.processInfo.endActivity(awake)
            self.awake = nil
        }
    }

    @objc private func toggleFront(_ sender: NSMenuItem) {
        window.level = window.level == .normal ? .floating : .normal
        sender.state = window.level == .floating ? .on : .off
    }

    private func showPanel(_ button: String) {
        showClock()
        webView.evaluateJavaScript("document.getElementById('\(button)').click()")
    }
    @objc private func showSettings() { showPanel("settingsButton") }
    @objc private func showInfo() { showPanel("info") }
    @objc private func find() { showPanel("findButton") }

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        guard message.frameInfo.isMainFrame, message.body as? String == "fullscreen" else { return }
        window.toggleFullScreen(nil)
    }

    func windowDidEnterFullScreen(_ notification: Notification) { sendFullscreen(true) }
    func windowDidExitFullScreen(_ notification: Notification) { sendFullscreen(false) }
    private func sendFullscreen(_ on: Bool) {
        webView.evaluateJavaScript("window.dispatchEvent(new CustomEvent('native-fullscreen', {detail: \(on)}))")
    }

    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
                 decisionHandler: @escaping @MainActor (WKNavigationActionPolicy) -> Void) {
        if let url = action.request.url, url.isFileURL {
            decisionHandler(.allow)
        } else {
            if action.navigationType == .linkActivated, let url = action.request.url, url.scheme == "https" {
                NSWorkspace.shared.open(url)
            }
            decisionHandler(.cancel)
        }
    }

    func windowWillClose(_ notification: Notification) { updateDisplayActivity(closing: true) }
    func windowDidMiniaturize(_ notification: Notification) { updateDisplayActivity() }
    func windowDidDeminiaturize(_ notification: Notification) { updateDisplayActivity() }
    func windowDidBecomeKey(_ notification: Notification) { updateDisplayActivity() }
    func applicationDidHide(_ notification: Notification) { updateDisplayActivity() }
    func applicationDidUnhide(_ notification: Notification) { updateDisplayActivity() }

    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { false }
    func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows flag: Bool) -> Bool {
        showClock()
        return false
    }
}

let application = NSApplication.shared
let delegate = ClockApp()
application.setActivationPolicy(.regular)
application.delegate = delegate
application.run()
