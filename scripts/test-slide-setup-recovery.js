// Exercise the real WindowManager timeout, Bridge callback, and recovery handler.
const assert = require('assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const ts = require('typescript');
const root = path.join(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const compile = source => ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
}).outputText;
function load(source, globals = {}) {
    const mod = { exports: {} };
    vm.runInNewContext(compile(source), { ...globals, module: mod, exports: mod.exports });
    return mod.exports;
}
const parse = file => ts.createSourceFile(file, read(file), ts.ScriptTarget.Latest, true);
const sdk = parse('src/bridge/SDK.ts');
const sdkSetup = sdk.statements.find(node => node.name?.text === 'setupScopedSlide').getText(sdk);
const room = parse('src/bridge/Room.ts');
const roomSource = room.statements.filter(node =>
    ['recoverSlideSync', 'recoverSlideSyncRequest'].includes(node.name?.text)
).map(node => node.getText(room)).join('\n');
const proxy = parse('node_modules/@netless/window-manager/src/App/AppProxy.ts');
const proxyClass = proxy.statements.find(node => node.name?.text === 'AppProxy');
const methods = proxyClass.members.filter(node => [
    'runAppSetup', 'finishAppSetup', 'waitForSetup', 'resetSetupCompletion', 'settleSetup',
].includes(node.name?.getText(proxy))).map(node => node.getText(proxy));
assert.equal(methods.length, 5);
const errorClasses = proxy.statements.filter(node => [
    'AppSetupTimeoutError', 'AppSetupAbortedError', 'AppTeardownFailure',
].includes(node.name?.text)).map(node => node.getText(proxy));
const constants = load(read('node_modules/@netless/window-manager/src/Utils/appSetupRetry.ts'));
const flush = async () => { for (let n = 0; n < 30; n++) await Promise.resolve(); };
function deferred() {
    let resolve, reject;
    const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
    return { promise, resolve, reject };
}
function environment() {
    let now = 0, nextTimer = 0;
    const timers = new Map();
    const clock = {
        Date: { now: () => now }, performance: { now: () => now },
        setTimeout(fn, delay) {
            const id = ++nextTimer;
            timers.set(id, { fn, at: now + delay });
            return id;
        },
        clearTimeout(id) { timers.delete(id); },
    };
    async function advance(ms) {
        const end = now + ms;
        await flush();
        for (;;) {
            const next = [...timers.entries()].filter(([, t]) => t.at <= end)
                .sort(([, a], [, b]) => a.at - b.at)[0];
            if (!next) break;
            timers.delete(next[0]); now = next[1].at; next[1].fn(); await flush();
        }
        now = end;
        await flush();
    }
    const { ProxyHarness } = load([
        ...errorClasses, 'class ProxyHarness {', ...methods, '}', 'exports.ProxyHarness = ProxyHarness;',
    ].join('\n'), {
        ...clock, ...constants, Error,
        appRegister: { notifyApp: async () => {} }, callbacks: { emit: async () => {} },
    });
    const app = new ProxyHarness();
    let teardowns = 0, restores = 0;
    Object.assign(app, {
        kind: 'Slide', id: 'Slide-original', status: 'created', isDestroyed: false,
        setupRunGeneration: 1, initializationGeneration: 1,
        manager: { lazySetupEnabled: true, windowManger: {}, isPreparingLazyFocus: () => true },
        Logger: { info() {}, warn() {}, error() {} }, clearSetupWatchdog() {},
        invokeAppTeardown: async () => { teardowns++; }, emitAppActivityEvent: async () => {},
        scheduleBoxSizeSync() {}, fixMobileSize() {},
    });
    const notifications = [];
    const setupState = load(read('src/bridge/SlideSetup.ts'));
    const displayer = {};
    const scope = {};
    const lifecycle = { state: 'active', task: { scope, object: displayer }, accepts: s => s === scope };
    let currentSetup;
    const handlers = load(`${sdkSetup}\n${roomSource}\nexports.setup = setupScopedSlide; exports.recover = recoverSlideSyncRequest;`, {
        ...setupState, lifecycle, scopedCall: () => method => notifications.push(method),
        isSlideRenderPage: pageIndex => pageIndex > 0, window: { manager: { queryOne: id => id === app.id ? app : undefined } },
        inScope: (_scope, callback) => callback(), logger() {},
        failure: (code, message) => JSON.stringify({ __error: { code, message } }),
        SlideApp: { setup: () => currentSetup.promise },
        sdkCallbackHandler: { onSlideResourceMaxRetries: (...args) => notifications.push(args) },
    });
    function start(context) {
        context ||= { getAppOptions: () => ({}) };
        Object.assign(context, { getDisplayer: () => displayer, getAppProxy: () => app });
        app.appContext = context;
        app.appResult = undefined;
        app.resetSetupCompletion();
        currentSetup = deferred();
        const setup = currentSetup;
        const finished = app.finishAppSetup(app.id, { setup: handlers.setup, teardown() {} }, context);
        const callback = context.getAppOptions().onResourceMaxRetries;
        const notify = () => callback('slide-1.json', Error('resource unavailable'), {
            appId: app.id, slideId: 'instance', pageIndex: 1, isPreload: false,
        });
        const { onRenderEnd } = context.getAppOptions();
        return { context, setup, finished, notify, onRenderEnd };
    }
    const appResult = () => ({ slide: () => ({ slideId: 'instance' }), recoverSlideSync: async () => { restores++; } });
    const recover = () => new Promise(resolve => handlers.recover(app.id, 'instance', result => resolve(JSON.parse(result))));
    return { app, start, recover, advance, notifications, appResult, setupState,
        counts: () => ({ teardowns, restores, timers: timers.size }) };
}
async function main() {
    {
        const e = environment(), attempt = e.start();
        attempt.notify();
        assert.equal(e.notifications.length, 1, 'pending setup must still report resource failures');
        assert.equal((await e.recover()).__error.code, 'SLIDE_SYNC_RECOVERY_NOT_READY');
        await e.advance(149999);
        assert.equal(e.setupState.hasFailedSlideSetup(e.app), false);
        await e.advance(1);
        await attempt.finished;
        assert.equal(await e.app.waitForSetup().then(() => null, error => error.name), 'AppSetupTimeoutError');
        assert.equal(e.app.isDestroyed, false, 'WindowManager retains the window after timeout');
        assert.equal((await e.recover()).__error.code, 'SLIDE_SYNC_RECOVERY_INSTANCE_INVALIDATED', 'an earlier dialog must get a terminal result');
        attempt.onRenderEnd(1);
        attempt.notify();
        assert.equal(e.notifications.length, 1, 'late retry exhaustion must not offer recovery for an abandoned setup');
        attempt.setup.resolve(e.appResult());
        await flush();
        assert.equal(e.app.appResult, undefined);
        assert.equal(e.counts().teardowns, 1, 'WindowManager still disposes its late AppResult');
        assert.equal((await e.recover()).__error.code, 'SLIDE_SYNC_RECOVERY_INSTANCE_INVALIDATED');

        const replacement = e.start(attempt.context);
        attempt.onRenderEnd(1);
        attempt.notify();
        assert.equal(e.notifications.length, 1, 'a replaced attempt cannot use the new setup even when AppContext is reused');
        replacement.notify();
        assert.equal(e.notifications.length, 2);
        replacement.setup.resolve(e.appResult());
        await replacement.finished;
        assert.equal(e.setupState.hasFailedSlideSetup(e.app), false);
        assert.equal(JSON.stringify(await e.recover()), '{}');
        assert.equal(e.counts().restores, 1);
        assert.equal(e.counts().timers, 0);
        console.log('PASS actual 150s lazy timeout: terminal recovery, late callback rejection, late teardown, and reinitialized recovery');
    }
    {
        const e = environment(), attempt = e.start();
        await e.advance(1000);
        attempt.setup.resolve(e.appResult());
        await attempt.finished;
        attempt.notify();
        assert.equal(e.notifications.length, 1, 'successful setup continues reporting later resource failures');
        attempt.onRenderEnd(1);
        assert.equal(e.notifications[1], 'sdk.slideRenderEnd');
        assert.equal(JSON.stringify(await e.recover()), '{}');
        assert.equal(e.counts().restores, 1);
        assert.equal(e.counts().timers, 0);
        console.log('PASS setup success preserves resource failure callbacks and normal synchronized recovery');
    }
    {
        const e = environment(), first = deferred(), second = deferred(), context = {};
        e.app.appContext = context;
        e.app.waitForSetup = () => first.promise;
        const firstCurrent = e.setupState.observeSlideSetup(e.app, context);
        e.app.waitForSetup = () => second.promise;
        const secondCurrent = e.setupState.observeSlideSetup(e.app, context);
        first.reject(Error('old attempt failed'));
        await flush();
        assert.equal(firstCurrent(), false);
        assert.equal(secondCurrent(), true);
        assert.equal(e.setupState.hasFailedSlideSetup(e.app), false, 'late rejection must not poison a replacement setup');
        second.resolve();
        await flush();
        assert.equal(secondCurrent(), true);
        console.log('PASS late failure from a replaced initialization cannot invalidate the new attempt');
    }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
