import Foundation

// A fixed, public endpoint. No browser cookies, API key or station data.
enum Hams {
    static func alerts() async throws -> String {
        let url = URL(string: "https://hams.at/api/alerts")!
        var request = URLRequest(url: url, timeoutInterval: 15)
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        request.httpShouldHandleCookies = false
        let (data, response) = try await URLSession.shared.data(for: request)
        guard (response as? HTTPURLResponse)?.statusCode == 200, data.count <= 1_000_000,
            let json = String(data: data, encoding: .utf8)
        else { throw URLError(.badServerResponse) }
        return json
    }
}

#if !os(tvOS)
import WebKit

@MainActor
final class HamsFeed: NSObject, WKScriptMessageHandlerWithReply {
    func userContentController(
        _ controller: WKUserContentController, didReceive message: WKScriptMessage,
        replyHandler: @escaping @MainActor @Sendable (Any?, String?) -> Void
    ) {
        guard message.frameInfo.isMainFrame, message.webView?.url?.isFileURL == true,
            message.body as? String == "alerts"
        else { return replyHandler(nil, "Unsupported request") }
        Task {
            do { replyHandler(try await Hams.alerts(), nil) }
            catch { replyHandler(nil, "Hams.at is unavailable") }
        }
    }
}
#endif
