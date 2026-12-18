# Whiteboard Native 多端版本更新与接入说明

2026 年 12 月 18 日

## 版本与获取方式

| 平台 | 本次版本 | 发布状态 |
| --- | --- | --- |
| Android | 2.16.142 | JitPack 已公开，POM 与 AAR 已验证 |
| iOS | 2.16.155 | Git tag 已公开，Swift Package Manager 构建及 Podspec 验证通过 |
| HarmonyOS | 0.2.20 | OHPM 已受理，审核中 |

三端均内嵌同一 Bridge `f39a948`，包含 White Web SDK 2.16.66、WindowManager 1.0.30、Appliance Plugin 1.1.52 与 app-slide 0.2.113。

## 主要更新

- [WB-489](https://jira.agoralab.co/browse/WB-489) 新增本端动态 PPT 渲染开始和成功完成回调，并在课件错误回调中增加对应课件窗口 ID，便于业务跟踪本地渲染状态并定位出错窗口。
- [WB-502](https://jira.agoralab.co/browse/WB-502) HarmonyOS 教具文字编辑配置支持自定义字体列表及字体加载超时时间。在启用教具预加载时，请在 SDK 初始化前设置字体配置。
- [WB-503](https://jira.agoralab.co/browse/WB-503) 改善旧版 Android WebView 与 iOS WKWebView 的字体请求取消兼容性，支持旧内核上的 AbortController、Fetch 和 Request 行为。

## 接入方式

### Android

```groovy
implementation 'com.github.netless-io:whiteboard-android:2.16.142'
```

[GitHub 版本](https://github.com/netless-io/whiteboard-android/tree/2.16.142) · [JitPack POM](https://jitpack.io/com/github/netless-io/whiteboard-android/2.16.142/whiteboard-android-2.16.142.pom)

### iOS

CocoaPods Trunk 自 2026 年 12 月 2 日起进入只读状态，新版本可通过 Git tag 接入。

```ruby
pod 'Whiteboard', :git => 'https://github.com/netless-io/Whiteboard-iOS.git', :tag => '2.16.155'
```

Swift Package Manager 选择以下仓库的精确版本 `2.16.155`。

```swift
.package(url: "https://github.com/netless-io/Whiteboard-iOS.git", exact: "2.16.155")
```

[GitHub 版本](https://github.com/netless-io/Whiteboard-iOS/tree/2.16.155) · [CocoaPods Trunk 只读计划](https://blog.cocoapods.org/CocoaPods-Specs-Repo/)

### HarmonyOS

OHPM 审核通过并且版本可公开获取后，可执行以下命令。

```bash
ohpm install @shengwang/whiteboard@0.2.20
```

[GitHub 版本](https://github.com/netless-io/whiteboard-harmony/tree/0.2.20) · [OHPM 包](https://ohpm.openharmony.cn/#/cn/detail/@shengwang%2Fwhiteboard)

## 接口说明

- Android 在 `SlideListener` 中使用 `onSlideRenderStart(String appId, int pageIndex)` 和 `onSlideRenderEnd(String appId, int pageIndex)`。新增的 `onSlideError` 重载携带 `appId`，旧回调继续兼容。
- iOS 在 `WhiteSlideDelegate` 中使用 `onSlideRenderStart:pageIndex:` 和 `onSlideRenderEnd:pageIndex:`。新版错误回调可接收课件窗口 ID。
- HarmonyOS 在 `WhiteboardCallbacks` 或 `SlideListener` 中使用 `onSlideRenderStart(appId, pageIndex)`、`onSlideRenderEnd(appId, pageIndex)` 和具有可选参数 `appId` 的 `onSlideError`。文字编辑选项 `appliancePluginOptions.textEditor` 新增可选的 `extendFontFaces`（每项包含 `fontFamily` 与 `src`）及毫秒单位的 `loadFontFacesTimeout`。

渲染开始与结束回调的 `pageIndex` 从 1 开始。错误回调移入业务处理时，继续保留对未知错误类型、无效页索引和缺失窗口 ID 的兼容。

## 发布前真机验收

| 平台 | 验收设备 | 普通入房 | 显式预加载 | 补充场景 |
| --- | --- | --- | --- | --- |
| Android | HONOR JMM-AL00，Android 7，WebView 62.0.3202.84 | 26/26 | 26/26 | 29/29 |
| iOS | iPhone 6，iOS 12.5.8 | 26/26 | 26/26 | 29/29 |
| HarmonyOS | DMG-W00，OpenHarmony 6.1.1.120 | 26/26 | 26/26 | 29/29 |

每端均验证真实房间中的双向绘制、撤销重做、课件打开和翻页、断线恢复、离房重入、页面重建、配置隔离及实际 Demo 两种入房入口。HarmonyOS 另通过实际课件媒体回调和资源失败恢复两个探针。Native 制品的 13 项 Bridge 资源与实际 Web 对端 HTTP 返回逐项核对一致。
