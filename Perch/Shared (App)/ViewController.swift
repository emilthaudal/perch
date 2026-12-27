// The app's only window: says whether the Safari extension is on and opens the
// setting. The page itself is Resources/Base.lproj/Main.html.

import WebKit

#if os(iOS)
import UIKit
typealias PlatformViewController = UIViewController
#elseif os(macOS)
import Cocoa
import SafariServices
typealias PlatformViewController = NSViewController

private let extensionBundleIdentifier = "dev.emilthaudal.perch.Extension"
#endif

class ViewController: PlatformViewController, WKNavigationDelegate, WKScriptMessageHandler {

    @IBOutlet var webView: WKWebView!

    override func viewDidLoad() {
        super.viewDidLoad()

        webView.navigationDelegate = self
        webView.configuration.userContentController.add(self, name: "controller")

#if os(iOS)
        webView.scrollView.isScrollEnabled = false
#elseif os(macOS)
        // Coming back from Safari Settings is when the state is likely to have changed.
        NotificationCenter.default.addObserver(
            self, selector: #selector(refreshState), name: NSApplication.didBecomeActiveNotification, object: nil)
#endif

        guard let page = Bundle.main.url(forResource: "Main", withExtension: "html"),
              let resources = Bundle.main.resourceURL else { return }
        webView.loadFileURL(page, allowingReadAccessTo: resources)
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
#if os(iOS)
        show("ios")
#elseif os(macOS)
        show("mac")
        refreshState()
#endif
    }

    private func show(_ state: String) {
        webView.evaluateJavaScript("show('\(state)')")
    }

#if os(macOS)
    @objc private func refreshState() {
        SFSafariExtensionManager.getStateOfSafariExtension(withIdentifier: extensionBundleIdentifier) { state, _ in
            // No state means Safari hasn't seen the extension yet; the page keeps its neutral text.
            guard let isEnabled = state?.isEnabled else { return }
            DispatchQueue.main.async {
                self.show(isEnabled ? "mac-on" : "mac-off")
            }
        }
    }
#endif

    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
#if os(macOS)
        guard message.body as? String == "open-settings" else { return }
        SFSafariApplication.showPreferencesForExtension(withIdentifier: extensionBundleIdentifier)
#endif
    }

}
