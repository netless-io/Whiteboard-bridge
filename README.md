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

### DSBridge 使用

`dsBridge.registerAsyn`方法中，不使用`Promise`，使用`.then()`写法。
`dsBridge`的注册方法：`dsBridge.register`，`dsBridge.registerAsyn`区分命名空间。
没有异步的 API，除遗留问题外，尽可能使用`dsBridge.register`注册。

## TODO

- [ ] 由于 promise then/catch 模式，出现内部错误时，没有进入 catch 回调的问题，需要更改为 await/async 写法，并通过测试。


### Native Slide AppOptions (unreleased source)

`src/bridge/SlideAppOptions.ts` owns the complete JSON-only contract (34 keys). SDK setup validates types, optional values, nested fixedFrameSize and the new numeric ranges before installing plugins. Native callback functions use the existing listener/RTC/PCM channels; function keys in slideAppOptions are rejected. RTC registrations live for the SDK and validate each scoped Room notification.

Run `yarn test:slide-app-options`, `yarn test:slide-performance-defaults` and `yarn test:session-lifecycle` for the relevant contracts. The installed/pinned app-slide is still 0.2.109: PR #83's eight added mappings need an upstream release that actually contains that PR, followed by a package/lock update and rebuilt Native assets. The npm 0.2.110 package released before the PR is insufficient. No new embedded assets or published versions are included in this source change.
