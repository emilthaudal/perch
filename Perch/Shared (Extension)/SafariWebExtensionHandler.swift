// Safari requires a principal class for the extension. Perch never sends native
// messages, so this only completes the request.

import SafariServices

class SafariWebExtensionHandler: NSObject, NSExtensionRequestHandling {

    func beginRequest(with context: NSExtensionContext) {
        context.completeRequest(returningItems: nil)
    }

}
