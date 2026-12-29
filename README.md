# 澜笺 · Lanjian

澜笺是一款离线的 Android 小说阅读与写作应用。导入 TXT 就能连续阅读，也可以新建书稿，按章写作。书库保存在设备上，无需账号。

**[下载澜笺 2.2.0 APK](https://github.com/li1679/lanjian/releases/download/v2.2.0/lanjian-2.2.0-release.apk)** · [版本记录](https://github.com/li1679/lanjian/releases) · Android 9 及以上

已有澜笺 2.1.0 可直接覆盖安装。原「墨页」与澜笺可共存，书库彼此独立。要带回旧作品，请先在墨页导出完整备份，再到澜笺的 **设置 → 备份与恢复** 中导入。**恢复会替换澜笺当前书库。**

![澜笺的书稿、书籍操作与阅读界面](docs/preview.png)

## 接着上次写

从写作首页点 **续写** 回到上次编辑的章节。在阅读页打开其他书不会改变续写位置。长按章节可批量管理，“移到第 N 章之后”指移动前列表里的第 N 章。长书名在封面视图保留结尾，切换到列表视图可看全名。

阅读时点屏幕中部显示目录、进度、日夜模式和排版选项。设置中可切换纸色、动效和透明效果。

单章的撤销和重做在本次运行内保留，重新启动不会恢复撤销记录。全书排版或替换使用书籍菜单里的独立撤销入口，离开本书前有效。

## 把作品带走

- **导出整本书**：写作 → 选书 → 右上角菜单 → 导出书籍。默认保留章节标题和原文间隔，输出 UTF-8。若不想额外插入书名和作者，请保持相应选项关闭。
- **只导出一章**：在该章的编辑器打开更多工具 → 导出文档。可选择是否包含标题。
- **保存整个书库**：设置 → 备份与恢复。备份是未加密的本地 JSON，包含书籍、正文、封面、设置和阅读/编辑位置。恢复会替换整个当前书库，并保留一个可切回的恢复点。备份格式 v2，兼容读取 v1；文件上限为 256 MiB。

## 源码运行

Web 端需要 Node.js 22.12+、Rust stable 及 WebAssembly 目标。安装后在仓库根目录运行：

```sh
rustup target add wasm32-unknown-unknown
npm ci
npm run dev -- --host 127.0.0.1 --port 5173
```

`npm run build` 自动编译 Rust 文本内核、做严格类型检查，在 `dist/` 生成网页。浏览器预览使用自己的 IndexedDB，不读取手机数据。

## 构建 Android

需要 JDK 21、Android SDK 36、NDK r28 或更新版，配置 `JAVA_HOME`、`ANDROID_HOME` 与 `ANDROID_NDK_HOME`。本次使用 NDK 28.2.13676358。另需 cargo-ndk 和四个编译目标：

```sh
rustup target add aarch64-linux-android armv7-linux-androideabi x86_64-linux-android i686-linux-android
cargo install cargo-ndk --locked
npm run android:sync
cd android
./gradlew :app:assembleDebug
```

Windows PowerShell 使用 `.\gradlew.bat`。正式版包名为 `com.lanjian.reader`，调试版另加 `.debug` 后缀。制作用于安装的正式包时，改为 `:app:assembleRelease`。默认输出在 `android/app/build/outputs/apk/release/`。如需重新构建包含原生代码的包，必须先从项目根目录运行 `npm run android:sync`，不要只更新网页。

签名文件路径由 `android/keystore.properties` 中的 `storeFile` 指定，相对于 `android/`；同文件另含 `storePassword`、`keyAlias`、`keyPassword`。没有本地签名配置时，Release 为未签名包。**后续更新需要使用同一份私钥**。请将签名文件和配置保存在私有备份中，不要随源码分享。

## 实现与验证

- [视觉设计与素材来源](docs/design.md)
- [数据与渲染结构](docs/architecture.md)
- [Android 真机检查](docs/device-checklist.md)
- [更新记录](CHANGELOG.md)

运行 `npx playwright install chromium` 后，`npm test -- tests/txt-stream.spec.ts tests/scale.spec.ts` 检查大文件流式输出和书库工作量；`cargo test --locked --manifest-path store/Cargo.toml` 在主机上验证实际 SQLite 读写与回滚。完整 Web 用例可通过 `npm test` 运行。
