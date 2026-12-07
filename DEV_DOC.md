# ApiPlayer 内部技术文档

## 概述

ApiPlayer 是一个基于 Web 标准的 CMS 聚合播放器，适配苹果 CMS 等接口规范，提供多源切换、播放器选择、收藏历史与 Gist 同步等功能。项目以 `worker.js` 为唯一源码，服务端逻辑与内嵌页面同源复用，部署形态见 [DEPLOY.md](./DEPLOY.md)。

## 技术栈

| 类别   | 技术                          |
| ---- | --------------------------- |
| 后端   | Cloudflare Workers          |
| 前端框架 | Alpine.js                   |
| 样式   | Tailwind CSS                |
| 视频库  | hls.js, ArtPlayer        |
| 协议   | m3u8/HLS 流媒体                |

## 项目结构

```
worker.js
├── Cloudflare Worker 入口
│   ├── proxy() - API 代理
│   └── handleM3u8Proxy() - m3u8 流媒体代理
│
├── HTML 模板
│   ├── Header - 搜索、主题、收藏、历史、设置
│   ├── Main - 视频网格、分页
│   ├── 侧边栏 - 收藏、历史记录
│   ├── 设置面板 - 基础/API源/解析/高级
│   └── 播放器弹窗 - 电脑端右侧面板 / 手机端底部布局
│
└── Alpine.js 应用
    └── app() - 主应用状态和方法
```

## Cloudflare Worker 接口

### `GET /?u=<url>`

API 代理接口，用于跨域请求 CMS 数据。

**参数：**

- `u` (required) - 目标 API 地址（URL 编码）

**响应：**

```json
{
  "code": 1,
  "class": [...],
  "list": [...],
  "pagecount": 10
}
```

### `GET /?m3u8=<url>`

m3u8 流媒体代理，供外部播放器直接使用（页面内播放为直连，不走此路由）。

**参数：**

- `m3u8` (required) - m3u8 地址（URL 编码）

**功能：**

1. 自动检测 master playlist (`#EXT-X-STREAM-INF`) 并解析子流
2. 补全相对路径的 TS 文件地址
3. `#EXT-X-KEY` / `#EXT-X-MAP` 的 URI 改写为同源 `/?u=` 代理（绕过密钥服务器的跨域与防盗链限制）
4. 添加 CORS 头支持跨域播放

**错误响应：**

```json
{ "error": "HTTP_404_https://..." }
```

## 数据结构

### 视频项 (VideoItem)

```typescript
interface VideoItem {
  vod_id: string;           // 视频 ID
  vod_name: string;         // 视频名称
  vod_pic: string;          // 封面图
  type_name: string;        // 分类名称
  vod_remarks: string;      // 备注（如 "更新至第12集"）
  vod_play_from: string;    // 播放源（多源用 $$$$ 分隔）
  vod_play_url: string;     // 播放地址（多源用 $$$$ 分隔，单集用 # 分隔）
}
```

### 播放组 (PlayGroup)

```typescript
interface PlayGroup {
  sn: string;               // 线路名称
  ep: Episode[];            // 集数列表
}

interface Episode {
  n: string;                // 集数名称（如 "第1集"）
  u: string;                // 播放地址
}
```

### API 源 (Source)

```typescript
interface Source {
  id: string;               // 源唯一 ID
  name: string;             // 源名称
  url: string;              // 苹果CMS API 地址（到 /api.php/provide/vod/ 这一层）
  enabled: boolean;         // 是否为当前启用源（全局仅一个为 true）
  skipIntro?: boolean;      // 本源跳过片头
  introTime?: number;       // 片头时长（秒），从 0 直接起播到该位置
  skipOutro?: boolean;      // 本源跳过片尾
  outroTime?: number;       // 片尾倒计时（秒）
  blacklist?: string;       // 分类黑名单（type_id 逗号分隔）
  cardTags?: object;        // 本源卡片角标字段映射
}
```

**跳过设置的单一数据源**：播放器设置面板里的「跳过片头/片尾」开关与秒数，改动后会经 `saveSkipCfg()` 写回当前启用源的 `skipIntro/introTime/skipOutro/outroTime`（同时写全局 `cfg` 兜底）；切换源时由 `applySkipFromSource()` 把该源的配置读回 `cfg`，保证面板显示与实际生效值一致。源未定义这些字段（旧数据）时才回退全局 `cfg`。

### 配置项 (Config)

```typescript
interface Config {
  theme: 'auto' | 'light' | 'dark';     // 主题模式
  autoNext: boolean;                    // 自动下一集
  rememberSpeed: boolean;               // 记忆播放倍速
  playerType: 'native' | 'art' | 'potplayer' | 'vlc'; // 播放器内核；potplayer/vlc 走外部协议跳转
  loadMode: 'page' | 'waterfall';      // 加载模式：翻页 / 无限滚动
  hiddenTypes: string;                 // 黑名单分类
  autoLoadMore: boolean;               // 自动加载更多
  skipIntro: boolean;                  // 跳过片头
  skipOutro: boolean;                  // 跳过片尾
  introTime: number;                   // 片头时间（秒）
  outroTime: number;                   // 片尾时间（秒）
  listLayout: string;                  // 列表布局（poster 等）
  cardWall: boolean;                   // 卡片墙瀑布流开关
  apiProxy: string;                    // 自定义代理地址（留空走同源）
  cardTags: Record<string, string>;    // 卡片角标字段映射
}
```

## 状态管理

### 全局状态 (Alpine.js data)

```javascript
sources: []            // API 源列表
cfg: {}                // 配置对象
fav: []                // 收藏列表
his: []                // 播放历史
searchHistory: []      // 搜索历史
classes: []            // 当前显示的分类
allClassesList: []     // 所有分类（含黑名单过滤前）
visibleClasses: []     // 可见分类（适应容器宽度）
hiddenClasses: []      // 隐藏分类（更多菜单）
videos: []             // 视频列表
page: 1                // 当前页码
totalPages: 1          // 总页数
currentType: '0'       // 当前分类 ID
searchWd: ''           // 搜索关键词
// UI 状态
showFav: false         // 显示收藏面板
showHist: false        // 显示历史面板
showSettings: false    // 显示设置面板
showPlayer: false      // 显示播放器
showPlayerSettings: false  // 显示播放器设置
showEpSort: false      // 显示选集排序
epSortAsc: true        // 选集排序顺序
isWebPlayer: false    // 是否为网页嵌入播放器
// 播放状态
playGroups: []         // 播放组列表
playSrc: 0             // 当前线路索引
playEp: 0              // 当前集数索引
playSpeed: '1'         // 播放倍速
playerTitle: ''        // 播放器标题
currentItem: null      // 当前视频项
// 播放器实例
_art: null             // ArtPlayer 实例
_hls: null             // Hls.js 实例
_observer: null        // IntersectionObserver 实例
```

## 核心方法

### 分类导航

| 方法                      | 说明                        |
| ----------------------- | ------------------------- |
| `loadClasses()`         | 加载分类列表，支持 localStorage 缓存 |
| `filterClasses()`       | 根据黑名单过滤分类                 |
| `calcClasses()`         | 计算可见/隐藏分类，支持自适应宽度         |
| `toggleBlacklistType()` | 切换分类黑名单状态                 |

### 数据加载

| 方法                   | 说明              |
| -------------------- | --------------- |
| `loadData(loadMore)` | 加载视频列表，支持分页/瀑布流 |
| `loadMore()`         | 瀑布流加载更多         |

### 播放器

| 方法                     | 说明                   |
| ---------------------- | -------------------- |
| `openPlayer(item)`     | 打开播放器，检测网页播放器        |
| `renderPlayer()`       | 渲染播放器（根据配置选择内核）      |
| `renderNativePlayer()` | 原生 video 标签 + hls.js |
| `renderArtPlayer()`    | ArtPlayer 播放器        |
| `sniffMediaUrl()`      | 嗅探网页/接口中的真实播放地址     |
| `isWebPlayerUrl()`     | 检测是否为网页嵌入地址          |
| `prevEp() / nextEp()`  | 上一集/下一集              |
| `sortedEps()`          | 获取排序后的集数列表           |
| `toggleEpSort()`       | 切换集数排序               |
| `closePlayer()`        | 关闭播放器                |
| `destroyPlayers()`     | 销毁所有播放器实例            |

### 播放器设置

| 方法                | 说明          |
| ----------------- | ----------- |
| `getPlayerTime()` | 获取当前播放时间（秒） |
| `setIntroTime()`  | 设置片头跳过时间    |
| `setOutroTime()`  | 设置片尾跳过时间    |

### 历史与收藏

| 方法                  | 说明      |
| ------------------- | ------- |
| `toggleFav(item)`   | 切换收藏状态  |
| `isFav(id)`         | 检查是否已收藏 |
| `saveHistory(time)` | 保存播放历史  |
| `clearHist()`       | 清空历史记录  |
| `formatTime(ts)`    | 格式化时间戳  |

### 搜索

| 方法                     | 说明     |
| ---------------------- | ------ |
| `doSearch()`           | 执行搜索   |
| `clearSearchHistory()` | 清空搜索历史 |

### API 源管理

| 方法                   | 说明       |
| -------------------- | -------- |
| `addSource()`        | 添加 API 源 |
| `editSource(i)`      | 编辑 API 源 |
| `saveSource()`       | 保存 API 源 |
| `deleteSource(i)`    | 删除 API 源 |
| `setActiveSource(i)` | 激活 API 源；已是当前源时直接返回，不刷新、不重复加载 |
| `applySkipFromSource()` | 读取当前源的跳过片头/片尾配置到 `cfg` |
| `syncSkipToSource()` | 把播放器里的跳过设置写回当前源 |
| `saveSkipCfg()` | 保存跳过设置：写全局 `cfg` 并同步到当前源 |
| `exportSources()`    | 导出源列表    |
| `importSources(e)`   | 导入源列表    |

### 工具

| 方法                         | 说明                 |
| -------------------------- | ------------------ |
| `makeApiUrl(base, params)` | 构造 API URL         |
| `pageRange()`              | 生成分页范围             |
| `fallbackCopy(text)`       | 降级复制方法             |
| `shareCurrent()`           | 分享当前视频             |
| `downloadCurrent()`        | 下载当前视频             |
| `toggleThemeMode()`        | 切换主题模式             |
| `saveCfg()`                | 保存配置到 localStorage |

## 播放器检测规则

`isWebPlayerUrl()` 检测以下模式：

```javascript
// 包含这些关键词的 URL 视为网页播放器
'.html'
'.htm'
'/play/'
'/player/'
'iframe'
```

检测到后使用 `<iframe>` 嵌入播放。

## 自适应布局

### 主视图容器与卡片

- 顶栏、分类导航、主内容三段共用 `max-w-[1600px] mx-auto` + 左右对称内边距（`px-4 sm:px-6`），宽屏下整块居中、左右留白相等。
- 网格布局（默认）为 `repeat(auto-fill, minmax(224px|280px, 1fr))`，间距 `1rem`；≤640px 固定两列。
- 卡片墙（`cardWall`）由 `renderWall()` 绝对定位：`gap=16` 与网格一致，列数按 `floor((容器宽+gap)/(最小列宽+gap))` 计算（窄屏固定两列），列宽为 `(容器宽-gap*(列数-1))/列数`，因此两种布局列数、卡片宽度、间距与左右留白完全相同，右侧不再多出半个 gap。

### 滚动条

- 原生滚动条全部隐藏（`::-webkit-scrollbar{width:0}` + `scrollbar-width:none`），不再占用 8px 布局宽度，宽屏下左右留白严格对称。
- 由 `#ovBar` 浮层指示条替代：`position:fixed`，不参与布局；指针移入可滚动区域（文档或 `overflow-y-auto` 容器）时淡入，移出窗口时淡出，触屏滑动时短暂显示。
- 指示条可拖拽滚动，位于窗口/容器右边缘内侧 2px；弹层打开时 body 为 `overflow-hidden`，此时不再回退显示页面滚动条。

### 电脑端 (≥sm)

```
┌─────────────────────────────────────────────────────────┐
│  Header                                                 │
├───────────────────────────────────┬─────────────────────┤
│                                   │ 标题 + 关闭按钮      │
│                                   ├─────────────────────┤
│         播放器区域                  │ 选源 Tab 按钮       │
│         (aspect-video)            ├─────────────────────┤
│                                   │ 上一集 / 下一集      │
│                                   ├─────────────────────┤
│                                   │ 排序 + 集数统计      │
│                                   ├─────────────────────┤
│                                   │ 选集网格 (4列)       │
│                                   ├─────────────────────┤
│                                   │ 收藏 / 下载 / 分享   │
│                                   │ 设置按钮             │
│                                   ├─────────────────────┤
│                                   │ 播放器设置面板       │
│                                   │ (进度跳过/自动连播   │
│                                   │  进度跳过/自动连播)  │
└───────────────────────────────────┴─────────────────────┘
```

### 手机端 (\<sm)

```
┌───────────────────────────┐
│  Header                  │
├───────────────────────────┤
│ 标题 + 关闭按钮           │
├───────────────────────────┤
│                           │
│      播放器区域            │
│    (aspect-video)         │
│                           │
├───────────────────────────┤
│ 选源 Tab (横向滚动)        │
├───────────────────────────┤
│ 选集列表 (横向滚动)        │
└───────────────────────────┘
```

## localStorage 键名

| 键名                | 内容                  |
| ----------------- | ------------------- |
| `cms_src`         | API 源列表 (JSON)      |
| `cms_cfg`         | 用户配置 (JSON)         |
| `cms_fav`         | 收藏列表 (JSON)         |
| `cms_his`         | 播放历史 (JSON)         |
| `cms_search_hist` | 搜索历史 (JSON)         |
| `cms_spd`         | 播放倍速                |
| `cms_gist`        | Gist 同步配置（Token / Gist ID / 自动同步） |
| `cms_cls_<url>`   | 分类缓存 (按 API URL 隔离) |

## CDN 依赖

```html
<!-- Tailwind CSS -->
<script src="https://cdn.tailwindcss.com"></script>

<!-- Alpine.js -->
<script src="//unpkg.com/alpinejs" defer></script>

<!-- HLS.js -->
<script src="https://unpkg.com/hls.js@latest"></script>

<!-- ArtPlayer -->
<script src="https://unpkg.com/artplayer/dist/artplayer.js"></script>
```

> 以上是**静态页**（index.html）的 CDN 依赖。浏览器扩展构建时（`pnpm build:extension`）会把它们替换为本地 `extension/vendor/` 下的 CSP 兼容版本（Alpine 用 `@alpinejs/csp`，无 `unsafe-eval`），Tailwind 改为预编译静态 CSS。

## 部署

版本历史与变更记录见 [CHANGELOG.md](./CHANGELOG.md)。

完整的多平台部署说明见 [DEPLOY.md](./DEPLOY.md)，项目概览与一键部署见 [README.md](./README.md)。下面仅保留 Cloudflare Workers 的快速部署命令。

### 快速部署（Cloudflare Workers）

```powershell
# 安装依赖
pnpm install

# 部署主 Worker
pnpm deploy

# 开发模式预览
pnpm dev
```

或使用 PowerShell 脚本：

```powershell
.\deploy.ps1        # 部署
.\deploy.ps1 -Dev   # 本地预览
```

### Worker 说明

本项目只有一个 Worker：`worker.js`（API 代理 + m3u8 改写 + 播放地址嗅探 + 播放器前端），部署到默认域名即可，无需额外 Worker。

| 文件 | 说明 | 路由 |
| --- | --- | --- |
| `worker.js` | API 代理 + 播放器主逻辑 | 默认域名 |

### `/parse/` 接口

```
GET /parse/https://example.com/page.html
```

**返回格式：**

```json
{
  "type": "direct|webpage|webpage_with_m3u8|iframe|aliyun|tencent|unknown",
  "url": "原始地址",
  "m3u8": "解析出的m3u8地址(如果有)",
  "origin": "源站域名",
  "resolved": true|false
}
```

m3u8 改写代理（`/?m3u8=<url>`）会补全相对路径，并把 AES 密钥 / fMP4 初始化段 URI 改写为同源 `/?u=` 代理转发。页面内播放采用直连地址，不经过该代理。
