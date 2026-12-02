let preparation: Promise<void> | undefined;

/** Register both renderers before any restored diagram reaches the SVG layer. */
export function prepareDiagramRuntime(): Promise<void> {
    if (!preparation) {
        preparation = Promise.all([
            import(/* webpackChunkName: "appliance-markmap" */ "@netless/appliance-plugin/markmap"),
            import(/* webpackChunkName: "appliance-markmap-layouts" */ "@netless/appliance-plugin/markmap-layouts"),
        ]).then(() => undefined).catch(error => {
            preparation = undefined;
            throw error;
        });
    }
    return preparation;
}
