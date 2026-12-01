import { resolveSlidePerformanceOptions } from "./SlidePerformanceDefaults";

/** JSON-only Native contract. Callbacks stay on the existing Native channels. */
export interface NativeSlideAppOptions {
    debug?: boolean;
    showRenderError?: boolean;
    enableGlobalClick?: boolean;
    minFPS?: number;
    maxFPS?: number;
    resolution?: number;
    maxResolutionLevel?: number;
    bgColor?: string;
    forceCanvas?: boolean;
    invisibleBehavior?: "frozen" | "pause";
    resourceMaxRetries?: number;
    enableScale?: boolean;
    enableSharedMediaVolume?: boolean;
    syncEventQueuePolicy?: "fifo" | "latest-pending-render";
    navigationButtonMode?: "page" | "step";
    resize?: boolean;
    disableClickDebounce?: boolean;
    enableTracking?: boolean;
    enableAutoForward?: boolean;
    transitionResolutionLevel?: number;
    antialias?: boolean;
    localGifMaxCompressedBytes?: number;
    localGifMaxWorkingSetBytes?: number;
    autoFPS?: boolean;
    autoResolution?: boolean;
    /** @deprecated Retained for compatibility with Slide. */
    enableNvidiaDetect?: boolean;
    enableWebAudio?: boolean;
    useLocalCache?: boolean;
    resourceTimeout?: number;
    fixedFrameSize?: { width: number; height: number };
    skipActionWhenFrozen?: boolean;
    /** Keep the upstream spelling on the wire. */
    justSildeReadonly?: boolean;
    enableHotKey?: boolean;
    setupReadyTimeout?: number;
}

const booleanKeys = [
    "debug", "showRenderError", "enableGlobalClick", "forceCanvas", "enableScale",
    "enableSharedMediaVolume", "resize", "disableClickDebounce", "enableTracking",
    "enableAutoForward", "antialias", "autoFPS", "autoResolution", "enableNvidiaDetect",
    "enableWebAudio", "useLocalCache", "skipActionWhenFrozen", "justSildeReadonly", "enableHotKey",
] as const;
const numberKeys = [
    "minFPS", "maxFPS", "resolution", "maxResolutionLevel", "resourceMaxRetries",
    "transitionResolutionLevel", "localGifMaxCompressedBytes", "localGifMaxWorkingSetBytes",
    "resourceTimeout", "setupReadyTimeout",
] as const;
const stringKeys = ["bgColor", "invisibleBehavior", "syncEventQueuePolicy", "navigationButtonMode"] as const;

export const nativeSlideAppOptionKeys: readonly (keyof NativeSlideAppOptions)[] = [
    ...booleanKeys, ...numberKeys, ...stringKeys, "fixedFrameSize",
];

function invalid(key: string, expected: string): never {
    throw new TypeError(`slideAppOptions.${key} must be ${expected}`);
}

function integer(value: unknown, min: number, max: number, key: string): void {
    if (typeof value !== "number" || !Number.isSafeInteger(value) || value < min || value > max) {
        invalid(key, `an integer from ${min} to ${max}`);
    }
}

/** Validate JSON before injecting the Bridge-owned callbacks or applying UA defaults. */
export function resolveNativeSlideAppOptions(userAgent: string, input?: NativeSlideAppOptions | null): NativeSlideAppOptions {
    if (input != null && (typeof input !== "object" || Array.isArray(input))) {
        invalid("<root>", "an object");
    }
    const source = (input || {}) as Record<string, unknown>;
    const output: Record<string, unknown> = {};
    for (const key of Object.keys(source)) {
        if (!nativeSlideAppOptionKeys.includes(key as keyof NativeSlideAppOptions)) {
            throw new TypeError(`Unsupported slideAppOptions option: ${key}`);
        }
        // Native nullable properties historically mean "use the upstream default".
        if (source[key] != null) output[key] = source[key];
    }
    for (const key of booleanKeys) {
        if (output[key] !== undefined && typeof output[key] !== "boolean") invalid(key, "a boolean");
    }
    for (const key of numberKeys) {
        if (output[key] !== undefined && (typeof output[key] !== "number" || !Number.isFinite(output[key]))) {
            invalid(key, "a finite number");
        }
    }
    for (const key of stringKeys) {
        if (output[key] !== undefined && typeof output[key] !== "string") invalid(key, "a string");
    }
    if (output.invisibleBehavior !== undefined && output.invisibleBehavior !== "frozen" && output.invisibleBehavior !== "pause") {
        invalid("invisibleBehavior", "frozen or pause");
    }
    if (output.syncEventQueuePolicy !== undefined && output.syncEventQueuePolicy !== "fifo" && output.syncEventQueuePolicy !== "latest-pending-render") {
        invalid("syncEventQueuePolicy", "fifo or latest-pending-render");
    }
    if (output.navigationButtonMode !== undefined && output.navigationButtonMode !== "page" && output.navigationButtonMode !== "step") {
        invalid("navigationButtonMode", "page or step");
    }
    if (output.transitionResolutionLevel !== undefined) integer(output.transitionResolutionLevel, 0, 4, "transitionResolutionLevel");
    for (const key of ["localGifMaxCompressedBytes", "localGifMaxWorkingSetBytes"] as const) {
        if (output[key] !== undefined) integer(output[key], 1, Number.MAX_SAFE_INTEGER, key);
    }
    if (output.resourceTimeout !== undefined) integer(output.resourceTimeout, 1, 2147483647, "resourceTimeout");
    if (output.setupReadyTimeout !== undefined) integer(output.setupReadyTimeout, 0, 2147483647, "setupReadyTimeout");
    if (output.fixedFrameSize !== undefined) {
        const frame = output.fixedFrameSize as Record<string, unknown>;
        if (!frame || typeof frame !== "object" || Array.isArray(frame) ||
            Object.keys(frame).some(key => key !== "width" && key !== "height")) {
            invalid("fixedFrameSize", "an object containing width and height");
        }
        for (const key of ["width", "height"]) {
            if (typeof frame[key] !== "number" || !Number.isFinite(frame[key]) || (frame[key] as number) <= 0) {
                invalid(`fixedFrameSize.${key}`, "a positive finite number in CSS pixels");
            }
        }
        output.fixedFrameSize = { width: frame.width, height: frame.height };
    }
    const options = output as NativeSlideAppOptions;
    return {
        ...options,
        ...resolveSlidePerformanceOptions(userAgent, options),
        enableSharedMediaVolume: options.enableSharedMediaVolume ?? false,
    };
}
