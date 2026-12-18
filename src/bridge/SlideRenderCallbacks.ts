type SendError = (message: string) => void;

type SlideWindow = {
    appId: string;
    isCurrent: () => boolean;
    sendError: SendError;
};

const slideWindows = new Map<string, SlideWindow>();

export function registerSlideWindow(slideId: string, window: SlideWindow): () => void {
    if (typeof slideId !== "string" || !slideId) return () => {};
    slideWindows.set(slideId, window);
    return () => {
        if (slideWindows.get(slideId) === window) slideWindows.delete(slideId);
    };
}

export function forwardSlideError(data: Record<string, unknown>, fallback: SendError): void {
    const { appId: _appId, ...error } = data;
    const window = typeof error.slideId === "string" ? slideWindows.get(error.slideId) : undefined;
    if (window?.isCurrent()) {
        window.sendError(JSON.stringify({ ...error, appId: window.appId }));
    } else {
        fallback(JSON.stringify(error));
    }
}

export function isSlideRenderPage(pageIndex: number): boolean {
    return Number.isInteger(pageIndex) && pageIndex > 0 && pageIndex <= 0x7fffffff;
}
