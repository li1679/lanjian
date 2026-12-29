<h1 align="center">澜笺 · Lanjian</h1>

<p align="center">在 Android 上读 TXT，也写自己的长篇小说。离线可用，无需注册。</p>

<p align="center">
  <strong><a href="https://github.com/li1679/lanjian/releases/download/v2.2.0/lanjian-2.2.0-release.apk">下载澜笺 2.2.0 APK</a></strong>
  · Android 9 及以上 · <a href="https://github.com/li1679/lanjian/issues">反馈问题</a>
</p>

![澜笺的书稿、书籍菜单和阅读界面](docs/preview.png)

## 写到第五章，翻回第一章

写《潮汐来信》时，想确认开篇那座灯塔的颜色？在「阅读」里打开书稿，搜“灯塔”，点一下结果就能回到那段描写。

**阅读进度和写作位置分开保存。** 切回「写作」点 **续写**，光标还在第五章。下次点 **继续阅读**，又能从第一章那座灯塔旁接着读。

## 把 TXT 放上书架

可以直接在书架上导入 TXT，也可以从手机的文件管理器分享给澜笺。澜笺会识别常见的卷名、章名、序章和番外，自动生成目录。

- **连续阅读**：向下滚动就能读到下一章。喜欢一页页读，也可以打开「点击翻页」。
- **调整版面**：内置宋体，字号、行距和页边距都能单独调节。阅读时的段落整理只改变显示，不改原文。
- **切换纸色**：素白、纯白、银灰、青瓷、夜墨五种主题，也可以自己搭配纸色和字色。

## 写作与改稿

可以新建书稿，也能导入已有的 TXT 接着写。页顶显示本章字数和保存状态，正文自动保存在本机。

- **调整章序**：长按选中章节，拖动排序，或把几章一起移到指定位置。
- **全书替换**：给角色改名时，先看看会改动多少章、多少处，对照第一处修改前后的文字，再决定是否替换。
- **分章撤销**：切换章节后再回来，仍能撤销和重做这一章的修改。记录在应用重启后清空。

## 导出与备份

**交稿或分享**：可以把单章或整本书导出为 UTF-8 编码的 TXT，自选是否包含章节标题、书名和作者。大文件分块写入，默认保留原文的章节间隔。

**换手机或重装前**：在 **设置 → 备份与恢复** 中导出完整书库，把文件保存到手机以外的地方。备份包含正文、封面、设置、阅读进度和编辑位置。

> **恢复备份会替换当前书库。** 备份是未加密的 JSON 文件，请妥善保管。恢复文件上限为 256 MiB。

<details>
<summary><strong>从源码运行与构建</strong></summary>

澜笺使用 TypeScript 和 Capacitor 构建界面，Rust 负责文本处理与 Android 端的 SQLite 存储。

### 在浏览器中预览

安装 Node.js 22.12+ 和 Rust stable，在仓库根目录运行：

```sh
rustup target add wasm32-unknown-unknown
npm ci
npm run dev -- --host 127.0.0.1 --port 5173
```

打开 `http://127.0.0.1:5173`。浏览器使用独立的 IndexedDB 书库。`npm run build` 会编译 Rust 文本内核、检查类型，并将网页输出到 `dist/`。

### 构建 Android 安装包

完成上面的依赖安装后，准备 JDK 21、Android SDK 36 和 NDK r28 或更新版，配置 `JAVA_HOME`、`ANDROID_HOME` 与 `ANDROID_NDK_HOME`。本项目使用 NDK 28.2.13676358 构建。

```sh
rustup target add aarch64-linux-android armv7-linux-androideabi x86_64-linux-android i686-linux-android
cargo install cargo-ndk --locked
npm run android:sync
cd android
./gradlew :app:assembleDebug
```

Windows PowerShell 使用 `.\gradlew.bat`。每次更新原生代码或网页资源后，先从仓库根目录运行 `npm run android:sync`。

正式版包名为 `com.lanjian.reader`，调试版另加 `.debug` 后缀。构建正式版请使用 `:app:assembleRelease`，产物位于 `android/app/build/outputs/apk/release/`。

正式签名从 `android/keystore.properties` 读取。文件包含 `storeFile`（相对 `android/` 的路径）、`storePassword`、`keyAlias` 和 `keyPassword`。未配置时生成未签名包。请妥善保管私钥和配置，后续覆盖升级需要同一份私钥。

### 验证

在仓库根目录运行：

```sh
npx playwright install chromium
npm test -- tests/txt-stream.spec.ts tests/scale.spec.ts
cargo test --locked --manifest-path store/Cargo.toml
```

这些用例检查大文件流式导出、大书库加载以及 SQLite 读写与回滚。运行 `npm test` 可执行全部 Web 用例。

[架构说明](docs/architecture.md) · [视觉设计与素材来源](docs/design.md) · [Android 真机检查](docs/device-checklist.md) · [更新记录](CHANGELOG.md)

</details>
