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
  await checkRequestSemantics();
  // Simulate a partial host which still has a genuine native Request.
  const partial = webview({ fetch, Request });
  const partialController = new partial.AbortController();
  const partialRequest = new partial.Request('data:text/plain,ok', { signal: partialController.signal });
  assert.ok(partialRequest instanceof Request);
  assert.equal(partialRequest.signal, partialController.signal);
  assert.equal(await (await partial.fetch(partialRequest)).text(), 'ok');
  partialController.abort();
  await assert.rejects(partial.fetch(partialRequest), { name: 'AbortError' });
  assert.equal(await (await partial.fetch(partialRequest, { signal: null })).text(), 'ok');
  const values = new WeakMap();
  class Options {
    constructor() { values.set(this, 'GET'); }
    get method() { return values.get(this).toLowerCase(); }
    get signal() { return null; }
  }
  const opts = Object.freeze(new Options());
  assert.equal(new partial.Request('data:text/plain,ok', opts).method, 'GET');
  assert.equal(await (await partial.fetch('data:text/plain,ok', opts)).text(), 'ok');
  const error = new Error('signal getter');
  const broken = { get signal() { throw error; } };
  const rejected = partial.fetch('data:text/plain,ok', broken);
  await assert.rejects(rejected, err => err === error);
  await checkXhrCleanup();
  console.log('PASS WebView fetch cancellation, missing fetch, partial WebKit, native implementations and RequestInit semantics');
}

async function checkXhrCleanup() {
  let abortCount = 0;
  let failSend = true;
  const pending = [];
  class XHR {
    open() {}
    setRequestHeader() {}
    getAllResponseHeaders() { return ''; }
    send() {
      if (failSend) throw new Error('send failed');
      pending.push(this);
    }
    abort() { abortCount++; this.onabort(); }
  }
  const host = webview({ XMLHttpRequest: XHR });
  const ctrl = new host.AbortController();
  for (let i = 0; i < 3; i++) {
    await assert.rejects(host.fetch('/fail', { signal: ctrl.signal }), /send failed/);
    assert.equal(ctrl.signal.listeners.abort.length, 0);
  }
  failSend = false;
  const first = host.fetch('/slow', { signal: ctrl.signal });
  const second = host.fetch('/slow', { signal: ctrl.signal });
  assert.equal(pending.length, 2);
  ctrl.abort();
  await Promise.all([first, second].map(p => assert.rejects(p, { name: 'AbortError' })));
  assert.equal(abortCount, 2);
  assert.equal(ctrl.signal.listeners.abort.length, 0);
}

async function checkRequestSemantics() {
  class OldRequest {
    constructor(input, init = {}) {
      this.url = input instanceof OldRequest ? input.url : input;
      this.method = init.method || 'GET';
    }
    clone() { return new OldRequest(this, { method: this.method }); }
  }
  const requests = [];
  const host = webview({
    Request: OldRequest,
    fetch(input, init) {
      assert.equal(init.signal, undefined);
      return new Promise((resolve, reject) => requests.push({ input, init, resolve, reject }));
    },
  });
  const first = new host.AbortController();
  const override = new host.AbortController();
  const init = Object.freeze({ signal: first.signal, method: 'POST' });
  const request = new host.Request('/req', init);
  assert.equal(request.signal, first.signal);
  assert.equal(request.method, 'POST');
  assert.equal(request.clone().signal, first.signal);
  assert.equal(new host.Request(request).signal, first.signal);
  assert.equal(new host.Request(request, { signal: override.signal }).signal, override.signal);
  const pending = [
    host.fetch('/first', init),
    host.fetch('/second', init),
    host.fetch(request),
    host.fetch(request.clone()),
  ];
  const overriding = host.fetch(request, Object.freeze({ signal: override.signal }));
  const fromPlainRequest = host.fetch(new host.Request('/plain'), { signal: override.signal });
  const cleared = host.fetch(request, { signal: null });
  const checks = pending.map(promise => assert.rejects(promise, { name: 'AbortError' }));
  first.abort();
  await Promise.all(checks);
  assert.equal(override.signal.aborted, false);
  const overrideChecks = [overriding, fromPlainRequest].map(promise => assert.rejects(promise, { name: 'AbortError' }));
  override.abort();
  await Promise.all(overrideChecks);
  requests[6].resolve('explicit null completes');
  assert.equal(await cleared, 'explicit null completes');
  assert.equal(init.signal, first.signal);
  assert.equal(init.method, 'POST');
  assert.equal(requests[0].init.method, 'POST');
  const completed = new host.AbortController();
  const signal = completed.signal;
  const success = host.fetch('/success', { signal });
  requests[7].resolve('success');
  assert.equal(await success, 'success');
  assert.equal(signal.listeners.abort.length, 0);
  const failure = host.fetch('/failure', { signal });
  requests[8].reject(new Error('network'));
  await assert.rejects(failure, /network/);
  assert.equal(signal.listeners.abort.length, 0);
  await assert.rejects(host.fetch('/cancelled', init), { name: 'AbortError' });
  assert.equal(requests.length, 9);
}

// A broken cancellation wrapper can otherwise leave an unresolved Promise at exit.
const deadline = setTimeout(() => { throw Error('fetch did not reject on abort'); }, 3000);
run().finally(() => clearTimeout(deadline)).catch(error => {
  console.error(error);
  process.exitCode = 1;
});
