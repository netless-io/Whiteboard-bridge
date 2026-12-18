// Run the production join handler and Lifecycle with stalled preparation I/O.
const assert = require('assert/strict'), fs = require('fs'), path = require('path'), vm = require('vm'), ts = require('typescript');
const root = path.join(__dirname, '../src/bridge');
const compile = source => ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2019 } }).outputText;
const source = ts.createSourceFile('SDK.ts', fs.readFileSync(path.join(root, 'SDK.ts'), 'utf8'), ts.ScriptTarget.Latest, true);
let joinSource;
(function visit(node) { if (ts.isPropertyDeclaration(node) && node.name.getText(source) === 'joinRoom') joinSource = node.initializer.getText(source); ts.forEachChild(node, visit); })(source);
const flush = async () => { for (let n = 0; n < 30; n++) await Promise.resolve(); };
function deferred() { let resolve, reject; const task = new Promise((yes, no) => { resolve = yes; reject = no; }); return { task, resolve, reject }; }
function environment(stage) {
    const timers = new Set(), mod = { exports: {} };
    vm.runInNewContext(compile(fs.readFileSync(path.join(root, 'Lifecycle.ts'), 'utf8')), { module: mod, exports: mod.exports,
        setTimeout(fn) { const timer = { fn }; timers.add(timer); return timer; }, clearTimeout(timer) { timers.delete(timer); } });
    const life = mod.exports, owner = new life.Lifecycle(), resources = deferred(), required = deferred();
    const events = [], replies = []; let transports = 0, probes = 0, resolves = 0, disconnects = 0, initialized = 0;
    const scope = generation => ({ documentId: life.documentId, generation });
    const room = { useMultiViews: true, state: {}, phase: 'connected', async disconnect() { disconnects++; this.phase = 'disconnected'; } };
    const preparation = { mark: e => events.push(e), prepare() { probes++; throw Error('optional preparation must never gate join'); },
        resolveForRoom() { resolves++; return stage === 'required' ? required.task : Promise.resolve({ cdn: { fullWorkerUrl: 'blob:full' } }); } };
    const sdk = { prepareRoomResources: () => resources.task, __nativePreparation: preparation, async joinRoom() { transports++; return stage === 'resources' ? resources.task : room; } };
    const handler = { exports: {} };
    vm.runInNewContext(compile('module.exports = ' + joinSource), { module: handler, sdk, lifecycle: owner, currentScope: () => scope(1),
        InitializationSdk: {},
        nativeConfig: { enableAppliancePlugin: true, useMultiViews: true }, cursorAdapter: undefined, room: undefined, window: {},
        splitNativeConfiguration: input => ({ defaults: {}, explicit: input }), resolveNativeConfiguration: input => input, withDynamicConfigDefaults: (a, b) => ({ ...a, ...b }),
        RoomCallbackHandler: class {}, SDKCallbackHandler: class {}, WindowManager: { supportAppliancePlugin: true },
        ApplianceMultiPlugin: { async getInstance(_manager, { options }) { assert.equal(options.cdn.fullWorkerUrl, 'blob:full'); initialized++; return { async destroy() {} }; } },
        mountWindowManager: async () => ({ destroy() {} }), createAppState: () => ({}), registerSlideSyncRecovery() {}, registerBridgeRoom() {}, convertBound: x => x,
        inScope: life.inScope, failure: life.failure });
    const joining = handler.exports({ uuid: 'fixture-room', roomToken: 'fixture-token', uid: 'fixture-user' }, value => replies.push(JSON.parse(value)));
    return { owner, scope, timers, resources, required, events, replies, joining, fakeRoom: room, stats: () => ({ transports, probes, resolves, disconnects, initialized }) };
}
async function slideRecoveryDuringJoin() {
    function load(text, globals) {
        const mod = { exports: {} };
        vm.runInNewContext(compile(text), { ...globals, module: mod, exports: mod.exports });
        return mod.exports;
    }
    const timers = { setTimeout: () => ({}), clearTimeout() {} };
    const life = load(fs.readFileSync(path.join(root, 'Lifecycle.ts'), 'utf8'), timers);
    const setupState = load(fs.readFileSync(path.join(root, 'SlideSetup.ts'), 'utf8'), {});
    const events = [];
    const win = { _dsbridge: { call(method, wire) { events.push({ method, data: JSON.parse(wire).data }); } } };
    const transportSource = fs.readFileSync(path.join(__dirname, '../node_modules/@netless/webview-bridge/src/bridge.ts'), 'utf8');
    const transport = load(transportSource, { ...timers, window: win, require: () => ({}) });
    const adapter = load(fs.readFileSync(path.join(root, 'index.ts'), 'utf8'), {
        window: win, require: name => name === './Lifecycle' ? life : transport,
    });
    const roomFile = ts.createSourceFile('Room.ts', fs.readFileSync(path.join(root, 'Room.ts'), 'utf8'), ts.ScriptTarget.Latest, true);
    const roomNames = ['recoverSlideSync', 'recoverSlideSyncRequest', 'registerSlideSyncRecovery', 'RoomAsyncBridge'];
    const roomSource = roomFile.statements.filter(node => roomNames.includes(node.name?.text)).map(node => node.getText(roomFile)).join('\n');
    const requestLogs = [];
    let logFailures = 0;
    const roomApi = load(roomSource, {
        ...adapter, ...life, ...setupState, roomNamespace: 'room', window: win,
        logger(...args) {
            if (typeof args[1] !== 'string') {
                logFailures++;
                throw new Error('request logging failed');
            }
            requestLogs.push(args);
        },
    });
    const setupSource = source.statements.find(node => ts.isFunctionDeclaration(node) && node.name?.text === 'setupScopedSlide').getText(source);
    let storeReady, restoreCalls = 0;
    const instance = {
        kind: 'Slide', isDestroyed: false,
        waitForSetup: () => Promise.resolve(instance.appResult),
        appResult: { slide: () => ({ slideId: 'slide' }), async recoverSlideSync() { restoreCalls++; } },
    };
    const sdk = load(`${setupSource}\nexports.setup = setupScopedSlide; exports.join = ${joinSource};`, {
        ...life, ...setupState, scopedCall: adapter.scopedCall, room: undefined, window: win, cursorAdapter: undefined, WindowManager: {},
        nativeConfig: { useMultiViews: true, enableSyncedStore: true },
        sdk: { async joinRoom() { return { useMultiViews: true, state: {}, phase: 'connected', async disconnect() { this.phase = 'disconnected'; } }; } },
        splitNativeConfiguration: input => ({ defaults: {}, explicit: input }), resolveNativeConfiguration: input => input,
        withDynamicConfigDefaults: (defaults, explicit) => ({ ...defaults, ...explicit }), convertBound: x => x,
        RoomCallbackHandler: class {}, SDKCallbackHandler: class {},
        sdkCallbackHandler: {
            onSlideResourceMaxRetries(url, error, info) {
                adapter.call('sdk.slideResourceMaxRetries', { url, message: error.message, ...info });
                const scope = life.currentScope();
                sendRecovery(`first-render-${scope.generation}`, scope, info.appId, info.slideId);
            },
        },
        SlideApp: { setup(context) { context.getAppOptions().onResourceMaxRetries('slide-1.json', Error('503'), { appId: 'app', slideId: 'slide', pageIndex: 1, isPreload: false }); } },
        async mountWindowManager(room) {
            const context = { getDisplayer: () => room, getAppProxy: () => instance, getAppOptions: () => ({}) };
            instance.appContext = context;
            sdk.setup(context);
            win.manager = { queryOne: id => id === 'app' ? instance : undefined, destroy() {} };
            return win.manager;
        },
        createAppState: () => ({}), initSyncedStore: () => storeReady.task,
        registerSlideSyncRecovery: roomApi.registerSlideSyncRecovery,
        registerBridgeRoom(room) { adapter.registerAsyn('room', new roomApi.RoomAsyncBridge(room)); },
    });
    function sendRecovery(callbackId, scope, appId, slideId) {
        win._handleMessageFromNative({ method: 'room.recoverSlideSync', callbackId, data: JSON.stringify([{ __whiteScope: scope }, appId, slideId]) });
    }
    function recoveryReply(callbackId, scope) {
        const responses = events.filter(event => event.method === '_dsb.returnValue' && event.data.id === callbackId);
        assert.equal(responses.length, 1, 'Native must receive exactly one recovery reply');
        const envelope = responses[0].data.data;
        assert.equal(envelope.scope.documentId, scope.documentId);
        assert.equal(envelope.scope.generation, scope.generation);
        return JSON.parse(envelope.value);
    }
    async function recover(scope, appId = 'app', slideId = 'slide') {
        const callbackId = `recover-${events.length}`;
        sendRecovery(callbackId, scope, appId, slideId);
        await flush();
        return recoveryReply(callbackId, scope);
    }
    for (const generation of [1, 2]) {
        const scope = { documentId: life.documentId, generation };
        const joins = [];
        storeReady = deferred();
        const joining = life.inScope(scope, () => sdk.join({ uuid: 'room', uid: 'reader', roomToken: 'fixture' }, value => joins.push(JSON.parse(value))));
        try {
            await flush();
            assert.equal(life.lifecycle.state, 'joining');
            const notification = events.filter(event => event.method === 'sdk.slideResourceMaxRetries').at(-1);
            assert.equal(notification.data.scope.generation, generation);
            assert.equal(recoveryReply(`first-render-${generation}`, scope).__error.code, 'SLIDE_SYNC_RECOVERY_NOT_READY');
            if (generation === 1) assert.equal(transport.bridge.registerMap.async.room, undefined);
            assert.equal((await recover(scope)).__error.code, 'SLIDE_SYNC_RECOVERY_NOT_READY');
            assert.equal((await recover(scope, '', 'slide')).__error.code, 'SLIDE_SYNC_RECOVERY_INVALID_ARGUMENT');
            if (generation === 2) {
                assert.equal((await recover({ ...scope, generation: 1 })).__error.code, 'StaleScope');
            }
            assert.equal(restoreCalls, generation - 1, 'recovery must wait for the current Room');
            storeReady.resolve({ destroy() {} });
            await joining;
            assert.equal(life.lifecycle.state, 'active');
            assert.equal(joins.length, 1);
            assert.equal(joins[0].__error, undefined);
            assert.deepEqual(await recover(scope), {});
            assert.equal(restoreCalls, generation);
            assert.deepEqual(requestLogs.at(-1), ['recoverSlideSync', 'app', 'slide']);
            assert.equal((await recover(scope, { hasOwnProperty: 0 })).__error.code, 'SLIDE_SYNC_RECOVERY_INVALID_ARGUMENT');
            assert.equal(logFailures, generation);
            assert.equal(restoreCalls, generation, 'malformed requests must not reach Slide');
        } finally {
            storeReady.resolve({ destroy() {} });
            await joining;
            await life.lifecycle.leave(scope);
        }
    }
    console.log('PASS first-render Slide recovery replies during join and rejoin, then recovers on the same scope');
}
async function main() {
    {
        const e = environment('resources');
        const closing = e.owner.leave(e.scope(1)); await flush();
        e.resources.resolve(e.fakeRoom); await e.joining; await closing;
        assert.equal(e.owner.state, 'idle'); assert.equal(e.timers.size, 0);
        assert.equal(e.stats().transports, 1); assert.equal(e.stats().probes, 0);
        assert.equal(e.stats().disconnects, 1);
        assert.equal(e.replies.length, 1); assert.equal(e.replies[0].__error.code, 'Cancelled');
        console.log('PASS cancellation during SDK join disconnects a late Room');
    }
    for (const failLate of [false, true]) {
        const e = environment('required'); e.resources.resolve({}); await flush();
        assert.equal(e.stats().transports, 1); assert.equal(e.stats().resolves, 1); assert.equal(e.stats().probes, 0);
        const closing = e.owner.leave(e.scope(1)); await flush();
        assert.equal(e.stats().disconnects, 1, 'already acquired room disconnects before stalled resource initialization finishes');
        if (failLate) e.required.reject(Error('real resource failed')); else e.required.resolve({});
        await e.joining; await closing;
        assert.equal(e.stats().initialized, 0); assert.equal(e.owner.state, 'idle'); assert.equal(e.replies.length, 1);
        console.log('PASS leave during real initialization disconnects immediately and ignores late ' + (failLate ? 'failure' : 'success'));
    }
    {
        const e = environment('normal'); e.resources.resolve({}); await e.joining;
        assert.equal(e.stats().transports, 1); assert.equal(e.stats().probes, 0); assert.equal(e.stats().initialized, 1);
        assert.equal(e.owner.state, 'active'); assert.equal(e.replies.length, 1); assert.equal(e.replies[0].__error, undefined);
        await e.owner.leave(e.scope(1));
        console.log('PASS optional failed/pending probe cannot block actual connection and normal plugin initialization');
    }
    await slideRecoveryDuringJoin();
}

let timeout;
const watchdog = new Promise((_, reject) => {
    timeout = setTimeout(() => reject(Error('Room preparation cancellation suite did not finish within 10 seconds')), 10000);
});
Promise.race([main(), watchdog])
    .catch(error => { console.error(error); process.exitCode = 1; })
    .finally(() => clearTimeout(timeout));
