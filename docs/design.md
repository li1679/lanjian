# 纸白 · 2.2

**让操作自己说明用途。** 页面只有一个主要层级。必要的字段有标签，图标按钮有无障碍名称，颜色和选中状态同时提供非颜色线索。操作结果、错误与不可逆的后果在对应动作发生时出现。不要用常驻引导段落填充留白。

## 纸面和字

- 在 `app/kit/palette.ts` 定义五组配色，`tokens.css` 负责对比度、控件、字体、间距与安全区。纯阅读模式将操作栏收起，控制层有独立的文字承托，打开时不重排正文。
- 参考 [iA Writer 的写作界面思路](https://ia.net/topics/writer-for-ipad)，把内容排版作为主界面。作者、进度和章节号来自真实书库，当前书不再在同一书架出现两次。
- 参考[德国书艺基金会的《鲁迅语录》装帧评述](https://www.stiftung-buchkunst.de/en/best-book-design-from-all-over-the-world/the-awardees/detail/the-words-of-lu-xun/)对黑白图版与留白的处理。墨迹限于书封、图标与短时交互，不把水墨风景铺在正文背后。
- `app/public/fonts/` 包含 @fontsource/noto-serif-sc 6.0.1 的 Noto Serif SC 500 简体子集，遵循 [SIL Open Font License 1.1](../app/public/fonts/LICENSE)，随安装包离线提供。正文仍可切换至系统字体。

## 图标、书封和动效

- `app/kit/icons.ts` 统一使用 24 格矢量路径，描边继承控件颜色。笔尖、书页、齿轮在底部导航选中时反转图地，按钮本身提供可访问名称和触摸范围。图标不发起网络请求。
- 封面题签以字素断行。超过十二字的书名移到封面下，标题和卷号各自占一行。列表和详情保留原名。
- `scripts/make-icon.mjs` 的一组曲线生成网页图标、单色墨燕、Android 自适应前景与主题图标。改动后用 `node scripts/make-icon.mjs` 刷新资源。
- `app/public/brand/folio.png` 和八张透明墨迹是为澜笺绘制的静态素材；纸色与字色独立于自选封面，不在阅读时绘制纹理。
- 底栏的液态选中效果、书页折叠、短时墨点、任务胶囊、主题镜面和按压反馈由 `app/kit/motion.ts` 与同目录样式管理。系统减少动态效果优先，透明度和动效可以分别关闭。
