import { AbortController as LegacyController, AbortSignal as LegacySignal } from "abortcontroller-polyfill/dist/cjs-ponyfill";

function abortError(): Error {
    try {
        return new DOMException("Aborted", "AbortError");
    } catch {
        const error = new Error("Aborted");
        error.name = "AbortError";
        return error;
    }
}

// Preserve dictionary properties (including inherited properties) while hiding
// a ponyfill signal from a native implementation that cannot consume it.
function requestOptions(init: RequestInit | undefined, signal: AbortSignal | null | undefined): RequestInit {
    const options = Object.create(null);
    // Forward dictionary reads to the original receiver. Inherited getters
    // can depend on private instance state (e.g. a WeakMap keyed by init).
    if (init) {
        for (let current = init; current; current = Object.getPrototypeOf(current)) {
            for (const key of Object.getOwnPropertyNames(current)) {
                if (key === "signal" || Object.prototype.hasOwnProperty.call(options, key)) continue;
                Object.defineProperty(options, key, {
                    enumerable: Object.prototype.propertyIsEnumerable.call(current, key),
                    get: () => init[key],
                });
            }
        }
    }
    Object.defineProperty(options, "signal", { value: signal, enumerable: true });
    return options;
}

function installLegacyAbortFetch(): void {
    const NativeRequest = window.Request;
    const nativeFetch = window.fetch;
    const supportsRequestSignal = typeof NativeRequest === "function" && "signal" in NativeRequest.prototype;
    if (typeof window.AbortController === "function" &&
        typeof window.AbortSignal === "function" && supportsRequestSignal) {
        return;
    }

    // whatwg-fetch is loaded before this module. Its XHR implementation can
    // consume the ponyfill signal directly and abort the underlying request.
    const xhrFetch = (nativeFetch as typeof fetch & { polyfill?: boolean }).polyfill === true;
    const nativeSignal = supportsRequestSignal ? null : undefined;
    function signalFor(input: RequestInfo, init?: RequestInit): AbortSignal | null | undefined {
        const explicit = init?.signal;
        return explicit !== undefined ? explicit :
            typeof NativeRequest === "function" && input instanceof NativeRequest ? input.signal : undefined;
    }

    function withSignal(request: Request, signal: AbortSignal): Request {
        Object.defineProperty(request, "signal", { value: signal, configurable: true });
        const clone = request.clone;
        if (typeof clone === "function") {
            Object.defineProperty(request, "clone", {
                configurable: true,
                writable: true,
                value: function (this: Request): Request {
                    return withSignal(clone.call(this), this.signal);
                },
            });
        }
        return request;
    }

    function LegacyRequest(input: RequestInfo, init?: RequestInit): Request {
        const signal = signalFor(input, init) || new LegacyController().signal;
        return withSignal(new NativeRequest(input, requestOptions(init, nativeSignal)), signal);
    }
    window.AbortController = LegacyController;
    window.AbortSignal = LegacySignal;
    if (typeof NativeRequest === "function") {
        LegacyRequest.prototype = NativeRequest.prototype;
        window.Request = LegacyRequest as unknown as typeof Request;
    }
    window.fetch = (input, init) => new Promise<Response>((resolve, reject) => {
        // A throwing RequestInit getter must reject fetch's Promise.
        const signal = signalFor(input, init);
        if (signal?.aborted) {
            reject(abortError());
            return;
        }
        // Isolate XHR's cancellation listeners from the caller's signal.
        // In particular, whatwg-fetch may leave a listener when send throws.
        const xhrController = xhrFetch ? new LegacyController() : undefined;
        // Native legacy fetch cannot consume a ponyfill signal. Cancel the
        // caller's wait and remove the listener on either outcome.
        const onAbort = () => {
            cleanup();
            reject(abortError());
            xhrController?.abort();
        };
        const cleanup = () => signal?.removeEventListener("abort", onAbort);
        try {
            signal?.addEventListener("abort", onAbort);
            const result = xhrController
                ? nativeFetch.call(window, new window.Request(input, requestOptions(init, xhrController.signal)))
                : nativeFetch.call(window, input, requestOptions(init, nativeSignal));
            result.then(response => {
                cleanup();
                resolve(response);
            }, error => {
                cleanup();
                reject(error);
            });
        } catch (error) {
            cleanup();
            reject(error);
        }
    });
}

installLegacyAbortFetch();
