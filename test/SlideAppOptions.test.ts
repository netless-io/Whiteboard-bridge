import assert from "assert";
import { nativeSlideAppOptionKeys, resolveNativeSlideAppOptions } from "../src/bridge/SlideAppOptions";

assert.equal(nativeSlideAppOptionKeys.length, 34);
assert.equal(new Set(nativeSlideAppOptionKeys).size, 34);
const explicit = {
    resize: false, disableClickDebounce: false, enableTracking: false, enableAutoForward: false,
    transitionResolutionLevel: 0, antialias: false, localGifMaxCompressedBytes: Number.MAX_SAFE_INTEGER,
    localGifMaxWorkingSetBytes: 201326592, autoFPS: false, autoResolution: false,
    enableNvidiaDetect: false, enableWebAudio: false, useLocalCache: false, resourceTimeout: 15000,
    fixedFrameSize: { width: 1280.5, height: 720 }, skipActionWhenFrozen: false,
    justSildeReadonly: false, enableHotKey: false, setupReadyTimeout: 0,
};
const result = resolveNativeSlideAppOptions("ArkWeb/4.1.6", explicit);
for (const key of Object.keys(explicit)) assert.deepEqual(result[key], explicit[key], key);
assert.equal(result.minFPS, 15);
assert.equal(result.enableSharedMediaVolume, false);
assert.equal(resolveNativeSlideAppOptions("", { minFPS: 0, maxResolutionLevel: 0 }).maxResolutionLevel, 0);
assert.notStrictEqual(result.fixedFrameSize, explicit.fixedFrameSize);
assert.equal(resolveNativeSlideAppOptions("").resize, undefined);
for (const value of [
    { resize: 0 }, { resourceTimeout: 0 }, { resourceTimeout: Infinity }, { setupReadyTimeout: -1 },
    { transitionResolutionLevel: 5 }, { transitionResolutionLevel: 1.5 },
    { localGifMaxCompressedBytes: Number.MAX_SAFE_INTEGER + 1 }, { localGifMaxWorkingSetBytes: 0 },
    { fixedFrameSize: { width: 0, height: 720 } }, { fixedFrameSize: { width: 1, height: 1, x: 1 } },
    { logger: {} }, { onRenderError: "callback" }, { urlInterrupter: "callback" }, [],
]) assert.throws(() => resolveNativeSlideAppOptions("", value as any));
console.log("SlideAppOptions JSON contract passed");
