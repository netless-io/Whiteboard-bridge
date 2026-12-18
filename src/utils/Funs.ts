import { useEffect, useRef } from 'react';
import {Displayer, Room, Player, SceneState} from "white-web-sdk";
import { sdkCallbackHandler } from "../bridge/SDK";
import { forwardSlideError } from "../bridge/SlideRenderCallbacks";

interface BridgeLogHookOptions {
    excludedFunNames?: string[];
}

// TODO: 考虑避免多次 hook
export function addBridgeLogHook(names: string[], logger: (funName: string, ...params: any[]) => void, options?: BridgeLogHookOptions) {
    function getBridgeObjectKeys(obj: any): any {
        return obj.keys && obj.keys() || Object.getOwnPropertyNames(obj);
    }
    function getBridgeObjectValue(obj: any, key: string): any {
        return obj.get && obj.get(key) || obj[key];
    }
    function shouldLog(funName: string): boolean {
        return !options || !options.excludedFunNames || options.excludedFunNames.indexOf(funName) === -1;
    }

    const isReactNative = window.ReactNativeWebView !== undefined;

    const async_obj = isReactNative ? window.bridge.asyncMethods : window.bridge.registerMap.async;
    for (const name of getBridgeObjectKeys(async_obj)) {
        if (names.includes(name)) {
            const namespace = getBridgeObjectValue(async_obj, name);
            for (const funName of Object.getOwnPropertyNames(namespace)) {
                const fun = namespace[funName];
                // 只 hook 函数
                if (typeof fun !== "function") {
                    continue;
                }
                namespace[funName] = (...args: any[]) => {
                    try {
                        return fun(...args);
                    } finally {
                        // async 下， dsbridge 在调用时，会添加一个回调 function
                        if (shouldLog(funName)) {
                            logger(funName, ...args.slice(0, -1));
                        }
                    }
                };
            }
        }
    }

    const syn_obj = isReactNative ? window.bridge.methods : window.bridge.registerMap.normal;
    for (const name of getBridgeObjectKeys(syn_obj)) {
        if (names.includes(name)) {
            const namespace = getBridgeObjectValue(syn_obj, name);
            for (const funName of Object.getOwnPropertyNames(namespace)) {
                const fun = namespace[funName];
                // 只 hook 函数
                if (typeof fun !== "function") {
                    continue;
                }
                namespace[funName] = (...args: any[]) => {
                    try {
                        return fun(...args);
                    } finally {
                        if (shouldLog(funName)) {
                            logger(funName, ...args);
                        }
                    }
                };
            }
        }
    }
}

export function isRoom(displayer: Displayer): displayer is Room {
    return (displayer as Player).roomUUID === undefined;
}

export function globalErrorEvent(e: ErrorEvent) {
    sdkCallbackHandler.onThrowError({message: e.message, error: e.error})
}

export function createPageState(sceneState: SceneState) {
    if (sceneState) {
        return { pageState: { index: sceneState.index, length: sceneState.scenes.length } };
    } else {
        return {};
    }
}

export function postCustomMessage(e: {data: any}) {
    const data = e.data;
    if (!data) return;
    if (data.type === "@slide/_error_" && data.customMessage) {
        forwardSlideError(data, sdkCallbackHandler.onPostMessage);
        return;
    }
    // 目前在 Android 端，默认所有的发送事件是 JSON 格式的，这里的字符串都需要能序列换成 JSONObject
    if (data.name === "pptImageLoadError") {
        sdkCallbackHandler.onPostMessage(JSON.stringify(data))
    }

    if (data.name === "iframe") {
        sdkCallbackHandler.onPostMessage(JSON.stringify(data))
    }

    if (data.shapeId && data.mediaType && data.action) {
        sdkCallbackHandler.onPostMessage(JSON.stringify(data))
    }

    // 自定义的口子，目前只有监听 image 的用了
    if (!!data.customMessage) {
        sdkCallbackHandler.onPostMessage(JSON.stringify(data))
    }
}

export function usePrevious<T>(value: T) {
    const ref = useRef<T>();
    useEffect(() => {
      ref.current = value;
    });
    return ref.current;
}
