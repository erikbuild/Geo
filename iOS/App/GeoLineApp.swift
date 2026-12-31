import SwiftUI
import WebKit

@main
struct GeoLineApp: App {
    @State private var fullScreen = false

    var body: some Scene {
        WindowGroup {
            ClockView(fullScreen: $fullScreen)
                .background(Color(red: 9 / 255, green: 15 / 255, blue: 24 / 255).ignoresSafeArea())
                .preferredColorScheme(.dark)
                .statusBarHidden(fullScreen)
                .persistentSystemOverlays(fullScreen ? .hidden : .automatic)
        }
    }
}

private struct ClockView: UIViewRepresentable {
    @Binding var fullScreen: Bool

    func makeCoordinator() -> Coordinator {
        Coordinator(fullScreen: $fullScreen)
    }

    func makeUIView(context: Context) -> WKWebView {
        let configuration = WKWebViewConfiguration()
        configuration.userContentController.add(context.coordinator, name: "geoline")
        configuration.userContentController.addScriptMessageHandler(HamsFeed(), contentWorld: .page, name: "hamsat")
        let view = WKWebView(frame: .zero, configuration: configuration)
        view.navigationDelegate = context.coordinator
        view.isOpaque = false
        view.scrollView.contentInsetAdjustmentBehavior = .never
        view.scrollView.bounces = false
        context.coordinator.loadClock(in: view)
        return view
    }

    func updateUIView(_ view: WKWebView, context: Context) {}

    @MainActor
    final class Coordinator: NSObject, WKScriptMessageHandler, WKNavigationDelegate {
        @Binding private var fullScreen: Bool

        init(fullScreen: Binding<Bool>) {
            _fullScreen = fullScreen
        }

        func loadClock(in view: WKWebView) {
            guard let page = Bundle.main.url(forResource: "index", withExtension: "html") else {
                preconditionFailure("Missing bundled clock")
            }
            fullScreen = false
            view.loadFileURL(page, allowingReadAccessTo: page.deletingLastPathComponent())
        }

        func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
            loadClock(in: webView)
        }

        func webView(
            _ webView: WKWebView, decidePolicyFor action: WKNavigationAction
        ) async -> WKNavigationActionPolicy {
            guard let url = action.request.url else { return .cancel }
            if url.isFileURL { return .allow }
            if action.navigationType == .linkActivated && url.scheme == "https" {
                await UIApplication.shared.open(url)
            }
            return .cancel
        }

        func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
            guard message.frameInfo.isMainFrame, message.body as? String == "fullscreen" else { return }
            fullScreen.toggle()
            message.webView?.evaluateJavaScript(
                "window.dispatchEvent(new CustomEvent('native-fullscreen', {detail: \(fullScreen)}))")
        }
    }
}
