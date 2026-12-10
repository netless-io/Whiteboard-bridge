// Execute the actual RoomAsyncBridge and Slide recovery handler with a controlled WindowManager.
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert').strict;
const ts = require('typescript');
const setupState = { exports: {} };
vm.runInNewContext(ts.transpileModule(fs.readFileSync(path.join(__dirname, '../src/bridge/SlideSetup.ts'), 'utf8'), {
  compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS },
}).outputText, { module: setupState, exports: setupState.exports });
const source = fs.readFileSync(path.join(__dirname, '../src/bridge/Room.ts'), 'utf8');
const ast = ts.createSourceFile('Room.ts', source, ts.ScriptTarget.Latest, true);
const declarations = ast.statements.filter(n => n.name && ['recoverSlideSync', 'recoverSlideSyncRequest', 'RoomAsyncBridge'].includes(n.name.text));
assert.equal(declarations.length, 3);
const code = ts.transpileModule(declarations.map(n => n.getText(ast)).join('\n') + '\nexports.recoverSlideSync = recoverSlideSyncRequest;', { compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS } }).outputText;
function environment(manager) {
  const context = {
    ...setupState.exports,
    exports: {}, window: { manager }, lifecycle: { state: 'active' }, scopedCall: () => () => {}, logger() {},
    failure: (code, message) => JSON.stringify({ __error: { code, message } }),
  };
  vm.runInNewContext(code, context);
  return Object.assign(new context.exports.RoomAsyncBridge({}), { recoverSlideSync: context.exports.recoverSlideSync });
}
async function response(bridge, api, args = []) {
  let count = 0, value;
  let timer;
  try {
    await new Promise((resolve, reject) => {
      timer = setTimeout(() => reject(new Error(api + ' did not reply')), 500);
      bridge[api](...args, result => { count++; value = result; resolve(); });
    });
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(count, 1, api + ' must reply exactly once');
    return value;
  } finally { clearTimeout(timer); }
}
let checks = 0;
async function main() {
  const absent = environment(undefined);
  for (const api of ['queryApp', 'queryAllApps', 'closeApp']) {
    const value = await response(absent, api, api === 'queryAllApps' ? [] : ['id']);
    assert.equal(JSON.parse(value).__error.message, 'window manager not existed'); checks++;
  }
  for (const apps of [undefined, {}, { id: { kind: 'Slide' } }]) {
    const value = await response(environment({ apps }), 'queryAllApps');
    assert.equal(typeof value, 'string'); assert.deepEqual(JSON.parse(value), apps || {}); checks++;
  }
  const normal = environment({ apps: { id: { kind: 'Slide' } }, closeApp: async () => {}, nextPage: async () => true, prevPage: async () => false });
  assert.deepEqual(JSON.parse(await response(normal, 'queryApp', ['id'])), { kind: 'Slide' }); checks++;
  assert.equal(await response(normal, 'closeApp', ['id']), undefined); checks++;
  assert.equal(await response(normal, 'nextPage'), true); checks++;
  assert.equal(await response(normal, 'prevPage'), false); checks++;
  const unhandled = []; const listener = error => unhandled.push(error);
  process.on('unhandledRejection', listener);
  try {
    for (const api of ['closeApp', 'nextPage', 'prevPage']) for (const reason of [new Error('synthetic failure'), 'string rejection', null]) {
      const bridge = environment({ [api]: () => Promise.reject(reason) });
      const value = await response(bridge, api, api === 'closeApp' ? ['id'] : []);
      const error = JSON.parse(value).__error;
      assert.equal(error.message, reason instanceof Error ? reason.message : String(reason));
      if (reason instanceof Error) assert.equal(error.jsStack, reason.stack);
      checks++;
    }
    assert.deepEqual(unhandled, []);
  } finally { process.removeListener('unhandledRejection', listener); }
  const appId = 'Slide-original', slideId = 'instance-original';
  const recoveryCode = (manager, args = [appId, slideId]) =>
    response(environment(manager), 'recoverSlideSync', args).then(value => JSON.parse(value).__error?.code);
  const initialized = appResult => ({ queryOne: id => id === appId ? { kind: 'Slide', appResult } : undefined });
  const recoverable = overwritten => ({ slide: () => ({ slideId }), recoverSlideSync: async () => {}, ...overwritten });
  for (const args of [[], [appId], ['', slideId], [appId, ' '], [appId, 1]]) {
    assert.equal(await recoveryCode(undefined, args), 'SLIDE_SYNC_RECOVERY_INVALID_ARGUMENT'); checks++;
  }
  for (const manager of [undefined, { queryOne: () => undefined, apps: { [appId]: { kind: 'Slide' } } }, initialized(undefined), initialized(recoverable({ slide: () => undefined }))]) {
    assert.equal(await recoveryCode(manager), 'SLIDE_SYNC_RECOVERY_NOT_READY'); checks++;
  }
  for (const manager of [
    { queryOne: () => undefined, focused: 'Slide-other' },
    { queryOne: () => ({ kind: 'DocsViewer', appResult: recoverable() }) },
    { queryOne: () => ({ kind: 'Slide', isDestroyed: true }) },
    { queryOne: () => ({ kind: 'Slide', isDestroyed: true, appResult: recoverable() }) },
    initialized(recoverable({ slide: () => ({ slideId: 'replaced' }) })),
  ]) {
    assert.equal(await recoveryCode(manager), 'SLIDE_SYNC_RECOVERY_INSTANCE_INVALIDATED'); checks++;
  }
  assert.equal(await recoveryCode(initialized({ slide: () => ({}) })), 'SLIDE_SYNC_RECOVERY_UNSUPPORTED'); checks++;
  let settle;
  let replies = 0;
  const lookups = [];
  const appResult = recoverable({
    recoverSlideSync() {
      assert.equal(this, appResult, 'invoke the method on its original AppResult');
      return new Promise(resolve => { settle = resolve; });
    },
  });
  const manager = { focused: 'Slide-other', queryOne(id) { lookups.push(id); return { kind: 'Slide', appResult }; } };
  const pending = environment(manager).recoverSlideSync(appId, slideId, value => {
    replies++;
    assert.deepEqual(JSON.parse(value), {});
  });
  await Promise.resolve();
  assert.equal(replies, 0, 'reply after the recovery Promise settles');
  assert.deepEqual(lookups, [appId]);
  settle();
  let retryTimer;
  try {
    const timeout = new Promise((_, reject) => {
      retryTimer = setTimeout(() => reject(new Error('recoverSlideSync did not reply after recovery settled')), 500);
    });
    await Promise.race([pending, timeout]);
    assert.equal(replies, 1); checks++;
  } finally {
    clearTimeout(retryTimer);
  }
  for (const [reason, code] of [
    [{ code: 'SLIDE_SYNC_RECOVERY_UNAVAILABLE', message: 'state missing', stack: 'foreign realm stack' }, 'SLIDE_SYNC_RECOVERY_UNAVAILABLE'],
    [{ code: 'SLIDE_SYNC_RECOVERY_CANCELLED', message: 'cancelled' }, 'SLIDE_SYNC_RECOVERY_CANCELLED'],
    [{ errorType: 'RESOURCE_ERROR', message: 'HTTP 503' }, 'RESOURCE_ERROR'],
    ['failure', 'SLIDE_SYNC_RECOVERY_FAILED'],
  ]) {
    const bridge = environment(initialized(recoverable({ recoverSlideSync: () => Promise.reject(reason) })));
    const error = JSON.parse(await response(bridge, 'recoverSlideSync', [appId, slideId])).__error;
    assert.equal(error.code, code);
    assert.equal(error.message, reason.message || String(reason));
    assert.equal(error.jsStack, reason.stack); checks++;
  }
  const synchronous = environment(initialized(recoverable({ recoverSlideSync() { throw new Error('synchronous failure'); } })));
  assert.equal(JSON.parse(await response(synchronous, 'recoverSlideSync', [appId, slideId])).__error.message, 'synchronous failure'); checks++;
  console.log(checks + ' Room API return contract checks passed');
}
main().catch(error => { console.error(error); process.exitCode = 1; });
