// Called by ViewController.swift. state is "ios", "mac" (not known yet), "mac-on" or "mac-off".
function show(state) {
    document.body.dataset.state = state;
}

document.querySelector("button").addEventListener("click", () => {
    webkit.messageHandlers.controller.postMessage("open-settings");
});
