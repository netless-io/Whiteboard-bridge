import { Transformer as MarkmapTransformer } from "markmap-lib";
import highlightStyles from "highlight.js/styles/default.min.css?raw";

export class Transformer extends MarkmapTransformer {
    getAssets(keys = this.plugins.map(plugin => plugin.name)): ReturnType<MarkmapTransformer["getAssets"]> {
        // Appliance renders TeX as plain text. Keep code highlighting local so
        // SVG snapshots do not depend on fetching styles from jsDelivr.
        const assets = super.getAssets(keys.filter(key => key !== "katex" && key !== "hljs"));
        if (keys.includes("hljs")) {
            assets.styles = [...(assets.styles || []), { type: "style", data: highlightStyles }];
        }
        return assets;
    }
}
