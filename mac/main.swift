import AppKit
import WebKit

@MainActor
final class ClockApp: NSObject, NSApplicationDelegate, NSWindowDelegate, WKScriptMessageHandler, WKNavigationDelegate {
    private var window: NSWindow!
    private var webView: WKWebView!
    private var awake: NSObjectProtocol?

    func applicationDidFinishLaunching(_ notification: Notification) {
        makeMenu()
        let config = WKWebViewConfiguration()
        config.userContentController.add(self, name: "geo")
        webView = WKWebView(frame: .zero, configuration: config)
        webView.navigationDelegate = self
        webView.underPageBackgroundColor = NSColor(calibratedRed: 0.035, green: 0.06, blue: 0.094, alpha: 1)

        let visible = NSScreen.main?.visibleFrame ?? NSRect(x: 0, y: 0, width: 1440, height: 900)
        let width = min(1480, visible.width * 0.94, (visible.height - 62) * 1.65)
        let rect = NSRect(x: 0, y: 0, width: width, height: width / 1.65)
        window = NSWindow(contentRect: rect, styleMask: [.titled, .closable, .miniaturizable, .resizable],
                          backing: .buffered, defer: false)
        window.title = "Geo"
        window.appearance = NSAppearance(named: .darkAqua)
        window.backgroundColor = webView.underPageBackgroundColor
        window.titlebarAppearsTransparent = true
        window.titlebarSeparatorStyle = .none
        window.contentMinSize = NSSize(width: 700, height: 430)
        window.contentView = webView
        window.delegate = self
        window.isReleasedWhenClosed = false
        window.center()
        window.setFrameAutosaveName("GeoClock")
        window.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps: true)
        guard let file = Bundle.main.url(forResource: "index", withExtension: "html", subdirectory: "Web") else {
            NSApplication.shared.terminate(nil)
            return
        }
        webView.loadFileURL(file, allowingReadAccessTo: file.deletingLastPathComponent())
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
        let app = menu("Geo")
        app.addItem(withTitle: "About Geo", action: #selector(showInfo), keyEquivalent: "").target = self
        app.addItem(.separator())
        app.addItem(withTitle: "Settings…", action: #selector(showSettings), keyEquivalent: ",").target = self
        app.addItem(.separator())
        app.addItem(withTitle: "Hide Geo", action: #selector(NSApplication.hide(_:)), keyEquivalent: "h")
        app.addItem(withTitle: "Quit Geo", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
        let edit = menu("Edit")
        edit.addItem(withTitle: "Cut", action: #selector(NSText.cut(_:)), keyEquivalent: "x")
        edit.addItem(withTitle: "Copy", action: #selector(NSText.copy(_:)), keyEquivalent: "c")
        edit.addItem(withTitle: "Paste", action: #selector(NSText.paste(_:)), keyEquivalent: "v")
        edit.addItem(withTitle: "Select All", action: #selector(NSText.selectAll(_:)), keyEquivalent: "a")
        edit.addItem(.separator())
        edit.addItem(withTitle: "Find Location…", action: #selector(find), keyEquivalent: "f").target = self
        let view = menu("View")
        view.addItem(withTitle: "Keep Display Awake", action: #selector(toggleAwake(_:)), keyEquivalent: "").target = self
        view.addItem(withTitle: "Always on Top", action: #selector(toggleFront(_:)), keyEquivalent: "").target = self
        view.addItem(.separator())
        let full = view.addItem(withTitle: "Enter Full Screen", action: #selector(NSWindow.toggleFullScreen(_:)), keyEquivalent: "f")
        full.keyEquivalentModifierMask = [.command, .control]
        let win = menu("Window")
        win.addItem(withTitle: "Minimize", action: #selector(NSWindow.miniaturize(_:)), keyEquivalent: "m")
        win.addItem(withTitle: "Close", action: #selector(NSWindow.performClose(_:)), keyEquivalent: "w")
        NSApp.windowsMenu = win
    }

    @objc private func toggleAwake(_ sender: NSMenuItem) {
        if let awake {
            ProcessInfo.processInfo.endActivity(awake)
            self.awake = nil
        } else {
            awake = ProcessInfo.processInfo.beginActivity(options: [.idleDisplaySleepDisabled],
                                                          reason: "Show the world clock continuously")
        }
        sender.state = awake == nil ? .off : .on
    }

    @objc private func toggleFront(_ sender: NSMenuItem) {
        window.level = window.level == .normal ? .floating : .normal
        sender.state = window.level == .floating ? .on : .off
    }

    @objc private func showSettings() { webView.evaluateJavaScript("document.getElementById('settingsButton').click()") }
    @objc private func showInfo() { webView.evaluateJavaScript("document.getElementById('info').click()") }
    @objc private func find() { webView.evaluateJavaScript("document.getElementById('findButton').click()") }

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

    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { true }
}

let application = NSApplication.shared
let delegate = ClockApp()
application.setActivationPolicy(.regular)
application.delegate = delegate
application.run()
