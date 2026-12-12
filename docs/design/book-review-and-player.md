# 设计：课本、七单位播放器、跟随与本地词典

## 1. 总体结构

单页静态 App，不引入构建工具。底部只有两个 tab：

- **单词**：现有单词学习、听写、错题、Gist 同步；检索改为本地词典。
- **课本**：课列表、语法表、纵向课页、七单位播放器、背诵、听写。

听音 tab 已删除；播放器由 `book.js` 注入并常驻课本课页。

| 文件 | 作用 |
|---|---|
| `import_book.py` | Excel/MP3 → `book_data.js`、`单词.csv`、`book_audio/` |
| `generate_missing_sections.py` | 给 3 个无音轨板块生成 TTS 并挂回数据 |
| `build.py` | 只输出 857 条首尔大词，延世只作补全源 |
| `build_krdict_index.py` | 11 个词典 JSON → `krdict_index.json` |
| `book.js` | 两 tab、课本、单词块、七单位、目录、跟随、文字模式 |
| `book.css` | 课本、播放器、目录、文字模式样式 |
| `krdict.js` | 本地词典检索与结果渲染 |
| `krdict_index.json` | 54,416 条精简索引，约 9.55MB |
| `sw.js` | 壳/教材音频/词典索引缓存 |

## 2. 数据

### 2.1 正文

`book_data.js` 结构：

```text
BOOK_TEXT = {
  lessons: [{ n, title, sections: [{ id, type, title, rows, trackSeq }], wordCount }],
  grammar: [{ no, lesson, point, patterns }],
  tracks: [{ lesson, seq, file, section, si, kind, label, original, bytes, dur }]
}
```

`type` 为 `grammar | speaking | listening | reading | extra`。  
第 1/2/4 课各有两个 grammar；第 5 课 `L05_03` 归 speaking 1。  
每课两个 extra 的标题为「发音 1 / 发音 2」。

### 2.2 缺音频

`generate_missing_sections.py` 读取 `book_data.js`：

- 找有正文、无 `trackSeq` 的 speaking/listening；
- 用 macOS `say` 的韩语 voice 生成 m4a；
- 写入 `book_audio/L{课:02d}_TTS{seq}.m4a`；
- 把 track 挂回 section。

当前补齐 3 段：第 4 课口语 1、第 11 课听力 2、第 12 课听力 1。

### 2.3 播放进度

`hangeul_player_v1` 保存：

```text
{ lesson, unit, item, time, rate, loop, follow, extra }
```

`unit` 0–6 对应七段；`extra` 记录发音单曲。旧 `seq` 记录不做精确恢复，按新单位从单词开始。

## 3. 两 tab

`book.js` 的 `showWords()` 只隐藏课本并显示现有 `home`；`showBookHome()` 显示课本首页。  
`setTab()` 只切换两个按钮；播放器离开课本课页时隐藏，`miniBar` 在其他页面显示。

## 4. 课页

课页是纵向板块，不再有顶部 chips：

```text
单词
语法和表达方式 1
口语 1
语法和表达方式 2
口语 2
听力 1
听力 2
读写
发音 1
发音 2
```

每个 `.bk-unit` 有 `data-si` 和 `id="bk-sec-<lesson>-<si>"`，供跟随播放定位。  
单词块有顺序、遍数、速度下拉；单词行可点播。

单词块自身另有韩文 / 中文 / 韩中三档：

- 状态 `state.wordTextMode`，存 `hangeul_book_word_text_v1`。
- `.bk-word-list` 加 `word-mode-ko|cn|both`；单模式用两列并隐藏另一列。
- 切换时只改列表 class 和按钮状态，不重渲染、不打断播放；与正文 `state.textMode` 独立。

## 5. 七单位与目录

`unitsFor(n)` 按 grammar/speaking/listening 顺序构造 7 个单位：

```text
单词 / 语法1 / 口语1 / 语法2 / 口语2 / 听力1 / 听力2
```

`unitItems()` 把单位展开为音轨或单词队列：

- 单词单位取 `BOOKS[0].words` 按课过滤，顺序/倒序/随机；
- 语法单位取 `section.trackSeq`，整段（若有）在前、语法点在后；
- 口语/听力取各自 track；
- 空音轨由 TTS 补齐，不空转。

目录 `directoryItems()` 是扁平 10 项：七单位 + 读写 + 发音 1/2。  
读写是 `kind:"reading"`，点击只滚动，不改变播放；发音是 `kind:"extra"`，单曲播放。

## 6. 播放器

- 一个 `<audio>`，`preload="metadata"`。
- `loadItem()` 设置当前 item 的 `srcs[0]`；单词失败时换 m4a；全部失败提示。
- `ended` → `nextItem()`：单词按 `wordRepeat` 重复；单位结束按 loop 处理。
- `nextUnit()` / `prevUnit()` 按七单位移动；上一首在 3 秒后先回开头。
- `loop` 三档：`lesson` / `unit` / `off`。
- `updatePlayerUI()` 更新标题、课次、单位、进度、倍速、循环、迷你条。
- `MediaSession` 注册 play/pause/prev/next/seek。

播放条按参考图：

```text
循环 | 倍速 | 上一首 | 播放 | 下一首 | 目录
```

倍速在循环旁，原倍速位置改为目录按钮。

## 7. 跟随播放

`P.follow` 默认 true。

- `scrollTarget()` 返回当前单词块、板块块或语法分组；
- 语法音轨的 `label` 与 `.bk-group` 文本归一化后匹配，滚到该组；
- 只在 `loadItem()` 后调用 `scrollToCurrent()`，不在 `timeupdate`；
- `userScrolled()` 监听 `touchmove` / `wheel`，把 `follow` 置 false；
- `toggleFollow()` 恢复并滚到当前；
- 目录打开时不滚；
- `visibilitychange` 回到前台时同步。

## 8. 文字模式

三档 `ko / cn / both`，存 `hangeul_book_text_v1`。

- `both`：`.ko` 在上、`.cn` 在下；中文 0.8rem、浅色。
- `ko` / `cn`：单模式同用 1.02rem/1.55 行高；隐藏另一种。
- `setTextMode()` 重新渲染后按当前段落滚动，不停止音频。
- 只作用课文正文；目录、语法表、单词列表、播放器不受影响。

### 8.1 日/夜层

`<html>` 用两个独立属性：

```text
data-theme="0..7"     8 套配色
data-mode="day|night" 日/夜
```

- `html[data-theme=N]` 是日间 token；`html[data-theme=N][data-mode="night"]` 是夜间 token。
- 共 8 套日间 + 8 套夜间；夜紫日间为浅紫 `#F7F3FF`，夜间保留深紫 `#070E18`。
- 不做 `prefers-color-scheme` 跟随；手动选择并保存。
- `hangeul_daynight_v1` 与 `hangeul_theme_v1` 分开；首屏 inline script 同时恢复两者，设置 `color-scheme`，避免先亮后暗。
- 🎨 弹层顶部是 `themeModes` 的日间/夜间按钮，下面 8 个 swatch；标题显示「夜紫 · 夜间」。
- `applyMode()` 只改 `data-mode`、`color-scheme`、localStorage 和主题弹层，不改变配色。
- 夜间 token 保留各主题强调色；正文、次级文字、按钮文字对比度全部 ≥4.5（实测最低 4.8）。

### 8.2 安装到桌面

- `manifest.webmanifest`：`display: standalone`、`display_override`、`id: "./"`、192/512 图标、`start_url: "./index.html"`。
- `index.html` 增加 `apple-touch-icon`、`apple-mobile-web-app-*` 元信息。
- 页面底部注册 `sw.js`；壳缓存升级 `app-shell-v3`。
- 首页 `installCard` 在非 standalone 时显示：
  - `beforeinstallprompt` 可用时按钮调用原生安装；
  - iOS 提示 Safari 分享 → 添加到主屏幕；
  - 其他浏览器提示菜单「安装应用 / 添加到主屏幕」。
- 内置浏览器（微信/小红书等）会被识别；安装按钮固定蓝色、永不 disabled，并显示「复制链接，用 Chrome 打开」。
- 安装后 `appinstalled` / `display-mode: standalone` 隐藏卡片。
- 安装不是 App Store 上架；以后要真原生壳再用 Capacitor 包装。

## 9. 语法表

保留在课本首页，增加搜索输入：

- 过滤 `BOOK.grammar` 的编号、point、patterns 的 type/content/usedFor/form/note；
- 与按课筛选组合；
- 编号前置 `1-1` 徽标。

## 10. 单词与本地词典

`build.py` 只把 `snu` 放进 `BOOKS`；`yonsei_words.json` 仅用于 `enrich_snu()`。  
`wrongbookBook` 只保留首尔大；旧延世错题在 `getWrongbookItems()` 过滤。

`build_krdict_index.py` 从 11 个 JSON 提取：

```text
word, pron, pos, zh[], def[], code
```

当前索引 54,416 条，中文覆盖 99.5%。  
`krdict.js`：

- 首次搜索 `fetch("krdict_index.json")`；
- 韩文匹配词/发音；中文匹配 `zh`；包含匹配；多条结果按 exact/prefix/contains 排序；
- 结果显示中文对译、韩文释义、词典链接、CC BY-SA 署名。

## 11. 缓存与下载

- `sw.js` 壳缓存 `app-shell-v2`；`krdict.js` 进入壳。
- `book-audio-v1` 保存教材音频、单词音频和 TTS。
- `krdict-v1` 缓存词典索引；先读缓存、后台更新。
- 下载按课 `audioUrlsForLesson()`：教材音轨 + 单词 mp3/m4a；删课删同一组。
- `navigator.storage.persist()` 失败不阻塞；界面提示系统可能回收。

## 12. 风险

- **索引体积**：9.55MB 首次加载；SW 缓存后离线可用。
- **中文覆盖**：3% 无中文对译。
- **TTS 补缺**：3 段是预生成语音，不是教材原音；界面仍按普通音轨播放。
- **旧进度**：拆分后旧 section 键不自动映射；旧键保留但不强行迁移。
- **后台**：安卓省电策略仍可能终止；提示添加到主屏幕并允许后台活动。
