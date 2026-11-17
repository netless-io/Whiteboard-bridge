const fs = require('fs'), os = require('os'), path = require('path');
const esbuild = require('esbuild');
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'bridge-slide-options-'));
try {
    const file = path.join(temp, 'test.cjs');
    esbuild.buildSync({ entryPoints: [path.join(__dirname, '../test/SlideAppOptions.test.ts')],
        outfile: file, bundle: true, platform: 'node', format: 'cjs', target: 'node14' });
    require(file);
} finally { fs.rmSync(temp, { recursive: true, force: true }); }
