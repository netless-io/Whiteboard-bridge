// Verify the CJS constructor consumed by appliance-plugin under both WebView builds.
const assert = require('assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const vm = require('vm');
const webpack = require('webpack');

async function verify(mode) {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'bridge-rbush-'));
    try {
        const entry = path.join(directory, 'entry.js');
        fs.writeFileSync(entry, 'var RBush = require("rbush"); var tree = new RBush(); tree.insert({minX: 1, minY: 2, maxX: 3, maxY: 4}); self.rbushResult = tree.search({minX: 0, minY: 0, maxX: 5, maxY: 5}).length;');
        delete require.cache[require.resolve('../webpack.config')];
        const actual = require('../webpack.config')({}, {mode});
        const config = {
            mode, entry, target: actual.target, resolve: actual.resolve,
            module: actual.module, plugins: [], cache: false, devtool: false,
            optimization: {minimize: false},
            output: {path: path.join(directory, 'build'), filename: 'probe.js'},
        };
        await new Promise((resolve, reject) => webpack(config, (error, stats) => {
            if (error) reject(error);
            else if (stats.hasErrors()) reject(Error(stats.toString({all: false, errors: true})));
            else resolve();
        }));
        const context = {console}; context.self = context;
        vm.runInNewContext(fs.readFileSync(path.join(config.output.path, 'probe.js'), 'utf8'), context);
        assert.equal(context.rbushResult, 1);
        console.log(`PASS ${mode}: rbush CJS constructor and spatial search`);
    } finally { fs.rmSync(directory, {recursive: true, force: true}); }
}
(async () => { for (const mode of ['development', 'production']) await verify(mode); })()
    .catch(error => { console.error(error); process.exitCode = 1; });
