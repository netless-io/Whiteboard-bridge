import "@netless/canvas-polyfill";
import "whatwg-fetch";
// Install after fetch and before SDK startup. Legacy WebViews can lack
// AbortController or Request.signal, both needed by cancellable font loads.
import "abortcontroller-polyfill/dist/polyfill-patch-fetch";
import { ResizeObserver  } from "@juggle/resize-observer";

// Android vendors may report a newer WebView package while embedding an older
// engine (e.g. T801: package 64, runtime Chrome 53). core-js does not implement
// ParentNode.append, which WindowManager's TeleBox collector uses during mount.
for (const prototype of [Element.prototype, Document.prototype, DocumentFragment.prototype]) {
    if (!prototype.append) {
        Object.defineProperty(prototype, "append", {
            configurable: true,
            writable: true,
            value: function (...values: Array<Node | string>) {
                const owner = this.ownerDocument || this;
                const fragment = owner.createDocumentFragment();
                for (const value of values) {
                    fragment.appendChild(value instanceof Node ? value : owner.createTextNode(String(value)));
                }
                this.appendChild(fragment);
            },
        });
    }
}

// workaround for iOS below 13.3
if (!window.ResizeObserver) {
    window.ResizeObserver = ResizeObserver;
}

if (!window.globalThis) {
    (window as any).globalThis = window;
}

if (!(window as any).global) {
    (window as any).global = window;
}

if (!(window as any).process) {
    (window as any).process = { env: {} };
} else if (!(window as any).process.env) {
    (window as any).process.env = {};
}
