let preparation: Promise<void> | undefined;

async function prepareMarkmapLayouts(): Promise<void> {
    // Load the exact core-js modules so the broad Babel entry cannot omit them.
    if (!("at" in Array.prototype) || !("at" in String.prototype) || !("hasOwn" in Object)) {
        await Promise.all([
            import(/* webpackChunkName: "appliance-markmap-polyfills" */ "core-js/modules/es.array.at.js"),
            import(/* webpackChunkName: "appliance-markmap-polyfills" */ "core-js/modules/es.string.at-alternative.js"),
            import(/* webpackChunkName: "appliance-markmap-polyfills" */ "core-js/modules/es.object.has-own.js"),
        ]);
    }
    if (!("Segmenter" in Intl)) {
        await import(/* webpackChunkName: "appliance-intl-segmenter" */ "@formatjs/intl-segmenter/polyfill-force.js");
    }
    await import(/* webpackChunkName: "appliance-markmap-layouts" */ "@netless/appliance-plugin/markmap-layouts");
}

/** Register both renderers before any restored diagram reaches the SVG layer. */
export function prepareDiagramRuntime(): Promise<void> {
    if (!preparation) {
        preparation = Promise.all([
            import(/* webpackChunkName: "appliance-markmap" */ "@netless/appliance-plugin/markmap"),
            prepareMarkmapLayouts(),
        ]).then(() => undefined).catch(error => {
            preparation = undefined;
            throw error;
        });
    }
    return preparation;
}
