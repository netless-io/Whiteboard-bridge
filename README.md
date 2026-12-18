# white-sdk-bridge![build](https://github.com/netless-io/whiteboard-bridge/actions/workflows/tsc.yml/badge.svg)


## 介绍

基于 dsbridge 将 [white-web-sdk](https://www.npmjs.com/package/white-web-sdk) 封装成 Android iOS 可用，且 API 一致的 web 页面。

1. iOS 端使用[DSBridge-iOS](https://github.com/wendux/DSBridge-IOS)。
1. Android 端使用[DSBridge-Android](https://github.com/wendux/DSBridge-Android)。

>white-web-sdk 使用见[文档](https://developer.netless.link/)
## 使用

本项目编译出的文件，会被整体打包进 white-sdk 对应的 native 端中，作为 native sdk 需要的桥接。一般情况下，并不会被直接使用。
## 使用约定

### 1. 时间单位

在本项目中，时间单位都与 js 习惯保持一致，使用毫秒为单位；iOS 习惯为秒，在 iOS 侧进行转换。

Native 入房计时从公开 Native `joinRoom()` 入口开始，调用后发生的资源准备计入耗时。内部字段 `__nativeTags.initializationStartMs` 使用 Unix 毫秒。Bridge 接受正的安全整数或由十进制数字组成的等值字符串，兼容 iOS 的数字和 Android、Harmony 的字符串。字段缺失或无效时，初始化事件保留 `timestamp` 和 `elapsedMs`，省略 `nativeElapsedMs`。

### DSBridge 使用

`dsBridge.registerAsyn`方法中，不使用`Promise`，使用`.then()`写法。
`dsBridge`的注册方法：`dsBridge.register`，`dsBridge.registerAsyn`区分命名空间。
没有异步的 API，除遗留问题外，尽可能使用`dsBridge.register`注册。

## TODO

- [ ] 由于 promise then/catch 模式，出现内部错误时，没有进入 catch 回调的问题，需要更改为 await/async 写法，并通过测试。


### Native Slide AppOptions

`src/bridge/SlideAppOptions.ts` owns the complete JSON-only contract (34 keys). SDK setup validates types, optional values, nested fixedFrameSize and the new numeric ranges before installing plugins. Native callback functions use the existing listener/RTC/PCM channels. SDK setup rejects function keys in `slideAppOptions`. RTC handlers live for the SDK. The iOS, Android and Harmony transports add `__whiteScope` on Native-to-Bridge Room notifications, and Bridge validates the document and Room generation of each scoped notification.

Bridge pins `@netless/app-slide` to `0.2.113`. The Native Slide options accepted at runtime are defined in `src/bridge/SlideAppOptions.ts`. The published `@netless/whiteboard-bridge-types@0.1.13` declares `debug` and `showRenderError`. An unknown key or invalid value fails SDK initialization and is returned through the scoped setup callback.

Run `yarn test:slide-app-options`, `yarn test:slide-performance-defaults` and `yarn test:session-lifecycle` to check these contracts.

### Local Slide rendering

Bridge forwards `sdk.slideRenderStart` and `sdk.slideRenderEnd` during room join and while active. The scoped value is `{ appId, pageIndex }`. `appId` identifies the Slide window and `pageIndex` starts at 1. Register the native listener before joining to see the first render. A failed render may produce an error without an end event.

The existing `@slide/_error_` message includes `appId` when its `slideId` is registered to a current window. Keep handling messages without a window ID. Run `yarn test:slide-render-callbacks` and `yarn test:slide-setup-recovery` to check routing and setup lifetime.

### Native Slide recovery

`sdk.slideResourceMaxRetries` sends `url`, `message` and `jsStack`. App-slide builds with resource-retry context also supply `appId`, `slideId`, `pageIndex` and `isPreload`. `pageIndex` starts at 1 and can be `null` for a resource without an associated page. Use a foreground failure to offer recovery and save the `appId` and `slideId` from that notification together.

Call `room.recoverSlideSync` asynchronously with `[appId, slideId]`. Bridge looks up the original window, verifies its current Slide instance and waits for `AppResult.recoverSlideSync()`. The reply carries `{}` as a JSON string on success. Failures use the existing JSON `__error` envelope within the Room scope. Read `__error.code` to handle the result.

| Code | Meaning |
| --- | --- |
| `SLIDE_SYNC_RECOVERY_INVALID_ARGUMENT` | Both IDs are required. |
| `SLIDE_SYNC_RECOVERY_NOT_READY` | The Room, manager, window or Slide instance is initializing. A first-render resource failure can arrive while the Room is still joining. |
| `SLIDE_SYNC_RECOVERY_INSTANCE_INVALIDATED` | The window closed, its Slide instance changed, or WindowManager abandoned its initialization. End recovery for that instance. |
| `SLIDE_SYNC_RECOVERY_UNSUPPORTED` | The active app-slide build lacks the recovery method. |
| `SLIDE_SYNC_RECOVERY_UNAVAILABLE` | Slide has no usable synchronization state. |
| `SLIDE_SYNC_RECOVERY_CANCELLED` | Slide cancelled the recovery. |
| `RESOURCE_ERROR` | A resource failed again during recovery. |
| `SLIDE_SYNC_RECOVERY_FAILED` | The failure supplied neither a string code nor a Slide error type. |

`NOT_READY` applies while initialization is still pending. Bridge observes WindowManager's setup result: after a setup failure or timeout, it drops resource-retry notifications from that attempt and returns `INSTANCE_INVALIDATED` to any recovery request from an earlier dialog. A new initialization attempt is tracked separately.
