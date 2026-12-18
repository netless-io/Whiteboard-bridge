// Run the real Polyfill entry and its dependencies in isolated WebView-like globals.
const assert = require('node:assert/strict');
const vm = require('node:vm');
const { buildSync } = require('esbuild');

const source = buildSync({
  entryPoints: ['src/Polyfill.ts'],
  bundle: true,
  write: false,
  format: 'iife',
  external: ['@netless/canvas-polyfill', '@juggle/resize-observer'],
}).outputFiles[0].text;

function webview(features = {}) {
  const host = {
    console, setTimeout, clearTimeout, Promise, DOMException,
    Element: class {}, Document: class {}, DocumentFragment: class {},
    require(name) {
      assert.ok(['@netless/canvas-polyfill', '@juggle/resize-observer'].includes(name));
      return {};
    },
    ...features,
  };
  host.window = host.self = host;
  vm.runInNewContext(source, host, { timeout: 2000 });
  return host;
}

async function checkLegacy(features) {
  let calls = 0;
  const host = webview({
    Request: class {},
    fetch(url, init) {
      calls++;
      assert.equal(init.signal, undefined);
      if (url === '/font.woff2') return Promise.resolve('font bytes');
      return new Promise(() => {});
    },
    ...features,
  });
  const ctrl = new host.AbortController();
  assert.ok(ctrl.signal instanceof host.AbortSignal);
  assert.equal(await host.fetch('/font.woff2', { signal: ctrl.signal }), 'font bytes');
  const pending = host.fetch('/slow', { signal: ctrl.signal });
  ctrl.abort();
  assert.equal(ctrl.signal.aborted, true);
  await assert.rejects(pending, { name: 'AbortError' });
  await assert.rejects(host.fetch('/cancelled', { signal: ctrl.signal }), { name: 'AbortError' });
  assert.equal(calls, 2);
}

async function run() {
  await checkLegacy({});
  // Some older WebKit releases expose a controller but no Request.signal.
  await checkLegacy({ AbortController: class {}, AbortSignal: class {} });
  const fallback = webview();
  assert.equal(typeof fallback.fetch, 'function');
  const ctrl = new fallback.AbortController();
  ctrl.abort();
  await assert.rejects(fallback.fetch('/cancelled', { signal: ctrl.signal }), { name: 'AbortError' });

  const native = { fetch, Request, AbortController, AbortSignal };
  const modern = webview(native);
  for (const key of Object.keys(native)) assert.equal(modern[key], native[key], key);
  console.log('PASS WebView fetch cancellation, missing fetch, partial WebKit and native implementations');
}

// A broken cancellation wrapper can otherwise leave an unresolved Promise at exit.
const deadline = setTimeout(() => { throw Error('fetch did not reject on abort'); }, 3000);
run().finally(() => clearTimeout(deadline)).catch(error => {
  console.error(error);
  process.exitCode = 1;
});
