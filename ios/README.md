# LifeScribe iPhone 工程（恢复版）

恢复日期：2026-11-11。

## 打开和运行

1. 用 Xcode 打开 `App/App.xcodeproj`。
2. 连接并解锁 iPhone，在 Xcode 顶部选择手机。
3. 在 App target 的 Signing & Capabilities 中选择自己的 Team；工程保留原 Bundle ID `com.jdingaiy.lifescribe`。
4. 点击 Run。首次连接按 iPhone 和 Xcode 提示信任设备并开启开发者模式。

工程使用 SwiftUI/UIKit，最低 iOS 18.0，无需安装 Node、Capacitor 或 CocoaPods 即可编译 iPhone App。内置 5 套 A–Z 示例素材，共 130 张图片。

## 恢复范围

- 从原开发记录逐次恢复 5 个核心 Swift 文件，匹配并应用 105 次文件变更。包括字母素材采集与管理、照片裁剪/抠图、手动编辑、拼贴排版、预览与导出、深浅色界面。
- 从本地 iCloud 归档中的 App 资源恢复 130 张原示范图片。
- 采用此前确认的黄色星形 Logo。SVG 母版位于 `../design/Lifescribe-logo.svg`。
- 重建 Xcode 项目、共享 Scheme、AppDelegate/SceneDelegate、Info.plist 和启动 storyboard。隐私声明从原开发记录恢复；启动背景根据原生成逻辑重新输出。
- 原开发记录中没有的本地未保存修改无法保证恢复。此包不包含个人照片、主题数据、签名证书、API Key 或编译缓存。

## AI 短诗

恢复版保留原代码中的接口 `https://lifescribe-beta.vercel.app/api/generate-poem`，请求体为 `{"prompt":"..."}`，预期返回 `{"poem":"..."}`。没有新增 API Key，未验证线上服务或付费模型调用。原文拼贴模式可独立使用；不要将保留的调用入口视为 AI 服务已部署完成。

## 验证记录

- Xcode 27.2：核心 Swift 源码 typecheck 通过。
- Xcode 27.2 / iPhoneOS 27.2 SDK：完整 Debug 真机构建通过（`CODE_SIGNING_ALLOWED=NO`）。
- 130 张 A–Z 示例素材与 PNG 文件签名、图标尺寸、项目引用和隐私 plist 检查通过。
- 无签名构建不能直接安装到手机；需要 Xcode 用你的账号进行开发签名。
- 未执行手机端交互验收。当前 Mac 的模拟器服务与 Xcode 版本不匹配，未使用模拟器做运行验收。

从包根目录验证构建：

```sh
xcodebuild -project ios/App/App.xcodeproj -scheme App -configuration Debug \
  -destination 'generic/platform=iOS' -derivedDataPath build/DerivedData \
  CODE_SIGNING_ALLOWED=NO build
```

从包根目录重新生成启动图片（通常不需要）：

```sh
xcrun swift scripts/generate_launch_backgrounds.swift ios/App/App/Assets.xcassets/Splash.imageset
```
