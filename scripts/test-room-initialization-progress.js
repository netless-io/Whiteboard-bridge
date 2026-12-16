const fs=require("fs"),path=require("path"),vm=require("vm"),assert=require("assert/strict"),ts=require("typescript");
const delivered=[];
function load(name){const mod={exports:{}};const source=fs.readFileSync(path.join(__dirname,"../src/native",name+".ts"),"utf8");
 const js=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2019}}).outputText;
 vm.runInNewContext(js,{module:mod,exports:mod.exports,console,require(id){
  if(id==="./RoomInitializationTiming")return load("RoomInitializationTiming");
  if(id==="white-web-sdk")return {};
  if(id==="../bridge")return {call:(...x)=>delivered.push(x),scopedCall:scope=>(...x)=>delivered.push([scope,...x])};
  throw Error(id);
 }});return mod.exports;}
const {SDKCallbackHandler}=load("SDKCallbackHandler"),scope={documentId:"doc",generation:1};
const start={roomUUID:"room",stage:"joinRoom",status:"start",timestamp:1000.5,elapsedMs:0};
const handler=new SDKCallbackHandler(true,scope,985);
handler.onRoomInitializationProgress(start);
let event=delivered.at(-1)[2];assert.equal(event.nativeElapsedMs,15.5);assert.equal(event.elapsedMs,0);assert(!("nativeElapsedMs" in start));
handler.onRoomInitializationProgress({...start,stage:"appliancePluginInit",status:"success",timestamp:1320,elapsedMs:320.25});
event=delivered.at(-1)[2];assert.equal(event.nativeElapsedMs,335.75);
handler.onRoomInitializationProgress({...start,stage:"slideInit",status:"success",timestamp:900000,elapsedMs:400.5});
assert.equal(delivered.at(-1)[2].nativeElapsedMs,416,"later wall-clock changes do not move the T0 offset");
const next=new SDKCallbackHandler(true,{...scope,generation:2},2000);
next.onRoomInitializationProgress({...start,timestamp:2004});assert.equal(delivered.at(-1)[2].nativeElapsedMs,4);
const web=new SDKCallbackHandler();web.onRoomInitializationProgress(start);assert(!("nativeElapsedMs" in delivered.at(-1)[1]));
const adjusted=new SDKCallbackHandler(true,scope,1100);adjusted.onRoomInitializationProgress(start);
assert.equal(delivered.at(-1)[2].nativeElapsedMs,0,"backward clock adjustment is bounded and warned");
assert.deepEqual(Object.keys(event).sort(),["roomUUID","stage","status","timestamp","elapsedMs","nativeElapsedMs"].sort());

const unixMs = 1796120000000;
const epochStart = {...start, timestamp: unixMs + 37.5};
for (const nativeStart of [unixMs, String(unixMs)]) {
    new SDKCallbackHandler(true, scope, nativeStart).onRoomInitializationProgress(epochStart);
    assert.equal(delivered.at(-1)[2].nativeElapsedMs, 37.5);
}

const invalidStarts = [
    undefined, null, true, false, 0, -1, 1.5, Infinity, NaN, Number.MAX_SAFE_INTEGER + 1,
    "", " ", "0", "-1", "1.5", "1e3", "0x10", "12ms", "9007199254740993", [], {},
];
for (const nativeStart of invalidStarts) {
    const invalid = new SDKCallbackHandler(true, scope, nativeStart);
    invalid.onRoomInitializationProgress(epochStart);
    assert.deepEqual(delivered.at(-1).slice(0, 2), [scope, "sdk.roomInitializationProgress"]);
    assert.deepEqual({...delivered.at(-1)[2]}, epochStart, `Invalid Native T0 ${JSON.stringify(nativeStart)}`);
}

const retryError = new Error("HTTP 503");
handler.onSlideResourceMaxRetries("slide-4.json", retryError);
assert.deepEqual(JSON.parse(JSON.stringify(delivered.at(-1))), ["sdk.slideResourceMaxRetries", {
    url: "slide-4.json", message: retryError.message, jsStack: retryError.stack,
}]);
for (const info of [
    { appId: "Slide-window", slideId: "instance", pageIndex: 4, isPreload: false },
    { appId: "Slide-window", slideId: "instance", pageIndex: null, isPreload: true },
]) {
    handler.onSlideResourceMaxRetries("slide-4.json", retryError, info);
    assert.deepEqual(JSON.parse(JSON.stringify(delivered.at(-1))), ["sdk.slideResourceMaxRetries", {
        url: "slide-4.json", message: retryError.message, jsStack: retryError.stack, ...info,
    }]);
}
console.log("PASS Slide resource retry callback context and legacy payload");

console.log("PASS actual SDK callback: source endpoint, valid Native wire formats, invalid T0 omission, fractional durations, clock adjustments, new join isolation and Web omission");
