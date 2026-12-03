import type { Scope } from "../bridge/Lifecycle";
import { RoomInitializationTiming } from "./RoomInitializationTiming";
import type { RoomInitializationProgressEvent } from "white-web-sdk";
import { MediaType } from "white-web-sdk";
import { call, syncCall, asyncCall, scopedCall} from "../bridge"

export interface SlideResourceRetryInfo {
    appId?: string;
    slideId?: string;
    pageIndex?: number | null;
    isPreload?: boolean;
}

export class SDKCallbackHandler {
    private mediaCall = call;
    private initializationCall = call;
    private initializationTiming: RoomInitializationTiming;
    constructor(taskScoped = false, scope?: Scope, nativeStartMs?: unknown) {
        this.initializationTiming = new RoomInitializationTiming(nativeStartMs);
        if (taskScoped) { this.mediaCall = scopedCall(); this.initializationCall = scopedCall(scope); }
    }
    onRoomInitializationProgress = (event: RoomInitializationProgressEvent) => {
        this.initializationCall("sdk.roomInitializationProgress", { ...this.initializationTiming.event(event) });
    }

    onPostMessage = (message: string) => {
        call("sdk.postMessage", message);
    }

    onThrowError = (message: any)=> {
        call("sdk.throwError", message);
    }

    onLogger = (args: any) => {
        call("sdk.logger", args);
    }

    onLocalLogStateChange = (state: any) => {
        call("sdk.localLogStateChange", state);
    }

    onUrlInterrupter = (url: string): string => {
        return syncCall("sdk.urlInterrupter", url) as string;
    }

    slideUrlInterrupter = (url: string) => {
        return asyncCall("sdk.slideUrlInterrupter", url) as Promise<string>;
    }

    slideOpenUrl = (url: string) => {
        return call("sdk.slideOpenUrl", url);
    }
    
    onSetupFail = (e: Error) => {
        call("sdk.setupFail", {message: e.message, jsStack: e.stack});
    }

    onSlideResourceMaxRetries = (url: string, error: Error, info?: SlideResourceRetryInfo) => {
        call("sdk.slideResourceMaxRetries", {
            url,
            message: error.message,
            jsStack: error.stack,
            ...(info && {
                appId: info.appId,
                slideId: info.slideId,
                pageIndex: info.pageIndex,
                isPreload: info.isPreload,
            }),
        });
    }

    onPPTLoadProgress = (uuid: string, progress: number) => {
        // 不推荐用户使用这种预加载，native 端使用 zip 包的形式
    }

    onPPTMediaPlay = (shapeId: string, type: MediaType) => {
        console.log('onPPTMediaPlay');
        this.mediaCall("sdk.onPPTMediaPlay", {shapeId, type});
    }
    
    onPPTMediaPause = (shapeId: string, type: MediaType) => {
        this.mediaCall("sdk.onPPTMediaPause", {shapeId, type});
    }
}
