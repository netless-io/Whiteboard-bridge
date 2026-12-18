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
    const options = Object.create(init || null);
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
        return init && init.signal !== undefined ? init.signal :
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
    window.fetch = (input, init) => {
        const signal = signalFor(input, init);
        if (signal && signal.aborted) return Promise.reject(abortError());

        if (xhrFetch) {
            try {
                return nativeFetch.call(window, new window.Request(input, init));
            } catch (error) {
                return Promise.reject(error);
            }
        }
        // Native legacy fetch cannot consume a ponyfill signal. Cancel the
        // caller's wait and remove the listener on either outcome.
        return new Promise<Response>((resolve, reject) => {
            const onAbort = () => {
                signal?.removeEventListener("abort", onAbort);
                reject(abortError());
            };
            signal?.addEventListener("abort", onAbort);
            try {
                nativeFetch.call(window, input, requestOptions(init, nativeSignal)).then(response => {
                    signal?.removeEventListener("abort", onAbort);
                    resolve(response);
                }, error => {
                    signal?.removeEventListener("abort", onAbort);
                    reject(error);
                });
            } catch (error) {
                signal?.removeEventListener("abort", onAbort);
                reject(error);
            }
        });
    };
}

installLegacyAbortFetch();
