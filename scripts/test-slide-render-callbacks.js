const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

function load(source, requireModule) {
    const mod = { exports: {} };
    const code = ts.transpileModule(source, {
        compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS },
    }).outputText;
    vm.runInThisContext(`(function(require, exports) {${code}\n})`)(requireModule, mod.exports);
    return mod.exports;
}

const src = name => fs.readFileSync(path.join(__dirname, '..', 'src', name), 'utf8');
const render = load(src('bridge/SlideRenderCallbacks.ts'), require);
const lifecycle = load(src('bridge/Lifecycle.ts'), require);
const sdk = ts.createSourceFile('SDK.ts', src('bridge/SDK.ts'), ts.ScriptTarget.ES2020, true);
const declaration = sdk.statements.find(node => ts.isFunctionDeclaration(node) && node.name.text === 'setupScopedSlide');
const sdkEvents = [];
const ordinaryMessages = [];
const send = (method, value) => sdkEvents.push({ method, value, scope: lifecycle.currentScope() });
const sdkCallbackHandler = {
    onSlideResourceMaxRetries: () => {},
    onPostMessage: value => ordinaryMessages.push(JSON.parse(value)),
};
const setupScopedSlide = vm.runInNewContext(ts.transpile(declaration.getText(sdk)) + '\nsetupScopedSlide', {
    ...render,
    ...load(src('bridge/SlideSetup.ts'), require),
    ...lifecycle,
    scopedCall: scope => (method, value) => lifecycle.inScope(scope, () => send(method, value)),
    sdkCallbackHandler,
    SlideApp: { setup(context) { return context.getAppOptions(); } },
});
const funs = load(src('utils/Funs.ts'), id => {
    if (id === '../bridge/SDK') return { sdkCallbackHandler };
    if (id === '../bridge/SlideRenderCallbacks') return render;
    return require(id);
});

const scope = { documentId: lifecycle.documentId, generation: 1 };
const task = lifecycle.lifecycle.begin('room', scope, () => {});
const displayer = { phase: 'connected' };
task.object = displayer;

function setUp(appId, slideId) {
    const app = { isDestroyed: false, waitForSetup: () => Promise.resolve() };
    const getAppOptions = () => ({ resourceMaxRetries: 2 });
    const context = { appId, getAppOptions, getDisplayer: () => displayer, getAppProxy: () => app };
    app.appContext = context;
    const options = setupScopedSlide(context);
    assert.equal(options.resourceMaxRetries, 2);
    const unregister = options.registerSlideInstance(slideId, appId);
    return { app, options, unregister };
}
const a = setUp('window-a', 'slide-a');
const b = setUp('window-b', 'slide-b');
a.options.onRenderStart(1, 'window-b');
b.options.onRenderStart(2, 'window-b');
b.options.onRenderEnd(2, 'window-b');
a.options.onRenderEnd(0, 'window-a');
a.options.onRenderStart(2147483648, 'window-a');
assert.deepEqual(sdkEvents.map(({ method, value, scope: owner }) => [method, value.appId, value.pageIndex, owner]), [
    ['sdk.slideRenderStart', 'window-a', 1, scope],
    ['sdk.slideRenderStart', 'window-b', 2, scope],
    ['sdk.slideRenderEnd', 'window-b', 2, scope],
]);
const error = { type: '@slide/_error_', customMessage: '@slide/_error_', errorType: 'RESOURCE_ERROR',
    slideId: 'slide-a', slideIndex: 1, appId: 'window-b' };
funs.postCustomMessage({ data: error });
assert.equal(sdkEvents.length, 4);
assert.equal(sdkEvents[3].method, 'sdk.postMessage');
assert.equal(sdkEvents[3].scope, scope);
assert.deepEqual(JSON.parse(sdkEvents[3].value), { ...error, appId: 'window-a' });
assert.equal(error.appId, 'window-b');
assert.deepEqual(ordinaryMessages, []);

a.app.isDestroyed = true;
a.options.onRenderEnd(1, 'window-a');
a.unregister();
funs.postCustomMessage({ data: error });
assert.equal(sdkEvents.length, 4);
assert.equal(ordinaryMessages.length, 1);
assert.equal(ordinaryMessages[0].appId, undefined);
assert.equal(ordinaryMessages[0].slideId, 'slide-a');
task.settle();
lifecycle.lifecycle.activate(task, '{}');
const replacement = setUp('window-c', 'slide-b');
b.unregister();
funs.postCustomMessage({ data: { ...error, slideId: 'slide-b' } });
assert.equal(JSON.parse(sdkEvents.at(-1).value).appId, 'window-c');
replacement.options.onRenderStart(3);
assert.equal(sdkEvents.at(-1).value.pageIndex, 3);
const eventCount = sdkEvents.length;
task.cancelled = true;
replacement.options.onRenderEnd(3);
assert.equal(sdkEvents.length, eventCount);
replacement.unregister();
console.log('Slide render callbacks and instance-owned error routing passed');
