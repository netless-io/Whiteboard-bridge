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
- HarmonyOS 在 `WhiteboardCallbacks` 或 `SlideListener` 中使用 `onSlideRenderStart(appId, pageIndex)`、`onSlideRenderEnd(appId, pageIndex)` 和具有可选参数 `appId` 的 `onSlideError`。

渲染开始与结束回调的 `pageIndex` 从 1 开始。错误回调移入业务处理时，继续保留对未知错误类型、无效页索引和缺失窗口 ID 的兼容。

### HarmonyOS 自定义字体配置（WB-502）

HarmonyOS 0.2.20 公开了 `ApplianceFontFaceOptions` 和 `ApplianceTextEditorOptions` 两个类型。开启多窗口及教具功能后，通过 `WhiteboardSdkOptions` 或 `WhiteboardRoomOptions` 的 `appliancePluginOptions.extras.textEditor` 配置字体。

```ts
export interface ApplianceFontFaceOptions {
  fontFamily: string;
  src: string;
}

export interface ApplianceTextEditorOptions {
  showFloatBar?: boolean;
  canSelectorSwitch?: boolean;
  rightBoundBreak?: boolean;
  extendFontFaces?: ApplianceFontFaceOptions[];
  loadFontFacesTimeout?: number;
}
```

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `extendFontFaces` | `ApplianceFontFaceOptions[]`，可选 | 要注册的字体列表，默认空数组。字体将注册到 WebView 及启用的渲染 Worker。 |
| `fontFamily` | `string`，必填 | 字体族名称，与 CSS `font-family` 中使用的名称一致。 |
| `src` | `string`，必填 | 字体文件 URL，例如 HTTPS 上的 WOFF2 或 TTF 文件。地址须允许 WebView 读取及跨域访问。 |
| `loadFontFacesTimeout` | `number`，可选 | 字体加载超时时间，单位毫秒，省略时由 Appliance Plugin 使用默认值 `20000`。 |

现有的 `showFloatBar`、`canSelectorSwitch`、`rightBoundBreak` 均可省略，仅注册字体时可以继续采用插件默认值及动态配置。

以下 ArkTS 示例适用于新建 `WhiteboardOptions` 配置。在初始化 SDK 前调用 `configureFonts`，使用实际字体文件 URL 替换示例地址。已有业务配置时，将字体字段和 CSS 合入现有选项。

```ts
import {
  ApplianceTextEditorOptions,
  WhiteboardOptions,
  WindowParams
} from '@shengwang/whiteboard';

function configureFonts(options: WhiteboardOptions): void {
  const textEditor: ApplianceTextEditorOptions = {
    extendFontFaces: [
      {
        fontFamily: 'Noto Sans SC',
        src: 'https://example.com/fonts/sc.woff2'
      },
      {
        fontFamily: 'Noto Emoji',
        src: 'https://example.com/fonts/emoji.woff2'
      }
    ],
    loadFontFacesTimeout: 12000
  };

  options.useMultiViews = true;
  options.enableAppliancePlugin = true;
  options.appliancePluginOptions = { extras: { textEditor } };
  options.windowParams = new WindowParams().setOverwriteStyles(
    'html { font-family: "Noto Sans SC", "Noto Emoji", sans-serif; }'
  );
}
```

字体注册与默认字体选择分别由 `extendFontFaces` 和 `windowParams.overwriteStyles` 完成。多端应使用相同的字体名称、文件及回退顺序。

- 默认关闭教具预加载，Room 配置可以按字段覆盖 SDK 配置。
- 显式开启 `enablePreLoadAppliancePlugin` 并取得首次配置快照后，本次 WebView 文档沿用该快照。需在初始化 SDK 前设置字体列表和超时时间，后续 Room 配置不会覆盖已取得的快照。
- 如果预准备未取得配置快照并回退到正常入房流程，按 Room 配置合并规则处理。

[HarmonyOS 0.2.20 API 定义](https://github.com/netless-io/whiteboard-harmony/blob/0.2.20/library/src/main/ets/WhiteboardOptions.ets) · [WB-502 实现与接入说明](https://github.com/netless-io/whiteboard-harmony/pull/21)

## 发布前真机验收

| 平台 | 验收设备 | 普通入房 | 显式预加载 | 补充场景 |
| --- | --- | --- | --- | --- |
| Android | HONOR JMM-AL00，Android 7，WebView 62.0.3202.84 | 26/26 | 26/26 | 29/29 |
| iOS | iPhone 6，iOS 12.5.8 | 26/26 | 26/26 | 29/29 |
| HarmonyOS | DMG-W00，OpenHarmony 6.1.1.120 | 26/26 | 26/26 | 29/29 |

每端均验证真实房间中的双向绘制、撤销重做、课件打开和翻页、断线恢复、离房重入、页面重建、配置隔离及实际 Demo 两种入房入口。HarmonyOS 另通过实际课件媒体回调和资源失败恢复两个探针。Native 制品的 13 项 Bridge 资源与实际 Web 对端 HTTP 返回逐项核对一致。
