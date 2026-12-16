type SlideSetupOwner = {
    readonly appContext?: object;
    waitForSetup(): Promise<unknown>;
};

type SlideSetupAttempt = { context: object; failed: boolean };
const attempts = new WeakMap<object, SlideSetupAttempt>();

/** Follow WindowManager's current attempt without delaying first-render callbacks. */
export function observeSlideSetup(app: SlideSetupOwner, context: object): () => boolean {
    const attempt = { context, failed: false };
    attempts.set(app, attempt);
    void app.waitForSetup().catch(() => { attempt.failed = true; });
    return () => attempts.get(app) === attempt && !attempt.failed;
}

export function hasFailedSlideSetup(app: { readonly appContext?: object }): boolean {
    const attempt = attempts.get(app);
    return !!attempt?.failed && attempt.context === app.appContext;
}
