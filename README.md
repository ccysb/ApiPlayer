# ApiPlayer

> 一个基于 Cloudflare Workers 的**单文件 CMS 聚合播放器**。零后端数据库，全部配置保存在浏览器本地；既能部署成在线站点，也能打包成浏览器扩展离线使用，还提供**油猴脚本**免部署即装即用。

<p align="center">
  <a href="https://github.com/ccysb/ApiPlayer"><img src="https://img.shields.io/badge/GitHub-ccysb%2FApiPlayer-181717?logo=github" alt="GitHub"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue.svg" alt="License"></a>
  <a href="https://github.com/ccysb/ApiPlayer/actions/workflows/ci.yml"><img src="https://github.com/ccysb/ApiPlayer/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <a href="https://github.com/ccysb/ApiPlayer/releases/latest"><img src="https://img.shields.io/github/v/release/ccysb/ApiPlayer" alt="Release"></a>
</p>

## 界面预览

![ApiPlayer 主界面](图片/0.webp)

| 设置 · 基础 | 设置 · 布局 |
| :---: | :---: |
| ![基础设置](图片/4.png) | ![布局设置](图片/1.png) |
| **设置 · API 源** | **设置 · 数据与同步** |
| ![API源管理](图片/3.png) | ![数据与 Gist 同步](图片/2.png) |

## 一键部署

| 平台 | 部署 |
| --- | --- |
| **Vercel** | [![Deploy with Vercel](https://vercel.com/button)](https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2Fccysb%2FApiPlayer) |
| **Koyeb** | [![Deploy to Koyeb](https://www.koyeb.com/static/images/deploy/button.svg)](https://app.koyeb.com/deploy?type=git&repository=github.com/ccysb/ApiPlayer&branch=main&build_type=dockerfile) |
| **Cloudflare Workers** | [![Deploy to Cloudflare Workers](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https%3A%2F%2Fgithub.com%2Fccysb%2FApiPlayer) |
| **Cloudflare Pages** | [![Deploy to Cloudflare Pages](https://deploy.workers.cloudflare.com/button)](https://dash.cloudflare.com/?to=/:account/pages/new/from-git) |

> 各平台的详细步骤与注意事项见 [DEPLOY.md](DEPLOY.md)。

## 功能特性

- **多源聚合**：可添加任意数量的 CMS API 视频源，自动解析分类与列表，支持切换、启停、删除。
- **双播放器内核**：原生 HLS.js 与 ArtPlayer 可随时切换；支持剧集选集、换源、记忆播放速度、自动播下一集。
- **片头片尾**：全局或单源设置跳过片头 / 片尾时长，一键取当前时间点。
- **灵活布局**：分页翻页 / 无限滚动两种加载模式；卡片墙瀑布流、海报 / 列表布局；卡片角标可自定义字段。
- **多主题**：浅色 / 深色 / 跟随系统，滚动条、播放器面板等均随主题切换。
- **收藏与历史**：收藏夹、观看历史、搜索历史，本地持久化。
- **数据同步**：一键导出 / 导入全部数据；可将设置、API 源、收藏、历史、搜索记录同步到自己的**私有 GitHub Gist**，并支持自动同步。
- **代理与直连**：同源 `/?u=` 代理、自定义代理地址、浏览器扩展直连三种请求方式，兼容不同部署环境。
- **多形态交付**：Cloudflare Workers / Pages、Vercel、Koyeb、Wasmer、Docker、Node、Bun、浏览器扩展、油猴脚本。

> 所有数据默认只保存在浏览器 `LocalStorage`，只有主动配置 Gist 同步后才会上传。

## 安装与使用

### 环境要求

- Node.js ≥ 20（推荐 22），或 Bun
- 包管理器：pnpm（推荐）

### 本地运行

```bash
git clone https://github.com/ccysb/ApiPlayer.git
cd ApiPlayer
pnpm install

# 方式一：Node 本地服务（带 /?u= 与 /parse/ 代理）
pnpm start                 # 或 node server.js / npx .

# 方式二：Cloudflare Workers 本地开发预览
pnpm dev                   # wrangler dev
```

打开终端提示的地址（Node 默认 `http://localhost:3000`，Wrangler 默认 `http://localhost:8787`），进入右上角**设置 → API源**添加你的 CMS 接口即可开始使用。

### 浏览器扩展（下载与安装）

浏览器扩展（Manifest V3）把播放器打包成独立应用，**无需部署服务器、无需配置代理**，安装后离线可用，所有数据保存在扩展自己的本地存储中。

#### 下载 / 获取扩展

| 方式 | 适用 | 做法 |
| --- | --- | --- |
| **A. 下载 Release 附件（推荐，免构建）** | 只想用、不想装 Node | 到 [Releases](https://github.com/ccysb/ApiPlayer/releases/latest) 下载 `apiplayer-store.zip`，解压得到 `extension/` 目录即可加载；需要 CRX / 更新清单 / 企业策略文件时下载对应附件（见下方 [CRX 打包](#crx-打包)） |
| **B. 下载仓库 ZIP** | 不想用 pnpm | 打开 [GitHub 仓库](https://github.com/ccysb/ApiPlayer) → `Code` → `Download ZIP`，解压后在 `extension/` 目录即可直接加载（仓库已包含构建好的扩展产物） |
| **C. 克隆后自行构建** | 想改代码 / 跟随最新提交 | `git clone https://github.com/ccysb/ApiPlayer.git` → `pnpm install` → `pnpm build:extension`，产物输出到 `extension/` |
| **D. 打包成 CRX / 商店 ZIP** | 需要离线分发包 | `pnpm build:crx`，在 `crx-output/` 生成 `ApiPlayer.crx` 与 `apiplayer-store.zip` |

```bash
# 方式 C：从源码构建扩展
pnpm install
pnpm build:extension       # 生成 extension/ 目录（静态页 + Tailwind + 扩展外置脚本）
```

> 发布新版本时（推送 `v*` 标签或手动触发 `Release` 工作流），GitHub Actions 会自动构建并上传 `ApiPlayer.crx`、`apiplayer-store.zip`、`update.xml`、`chrome-forcelist.reg`、`edge-forcelist.reg` 与 `apiplayer.user.js` 到 Release，详见 [GitHub Actions 自动打包与下载](#github-actions-自动打包与下载)。

#### 安装步骤（Chrome / Edge）

1. 打开扩展管理页：Chrome 输入 `chrome://extensions`，Edge 输入 `edge://extensions`；
2. 打开右上角的**开发者模式**开关；
3. 点击**加载已解压的扩展程序**（Edge 为「加载解压缩的扩展」）；
4. 选择上一步得到的 `extension/` 目录（需包含 `manifest.json`）；
5. 点击工具栏中的 **ApiPlayer** 图标，会在新标签页打开播放器；进入「设置 → API源」添加你的 CMS 接口即可使用。

#### 说明与注意事项

- **直连模式**：扩展没有同源服务端，会自动以直连方式请求 API（`manifest.json` 已声明 `<all_urls>` 主机权限），无需填写代理地址；
- **启动提示**：每次浏览器启动时可能提示「停用开发者模式扩展」，选择**保留**即可；
- **更新方式**：这种方式安装的扩展不会自动更新。更新代码后重新 `pnpm build:extension`，再到扩展管理页点击该扩展的「重新加载」按钮；
- **数据独立**：扩展与网页版属于不同来源，LocalStorage 互不相通；可通过「设置 → 数据」导出 / 导入全部数据，或配置 GitHub Gist 同步在两处之间迁移；
- **关于 CRX**：项目**未上架** Chrome / Edge 扩展商店，新版 Chrome / Edge 已禁止拖拽安装本地 `.crx`（会提示「此扩展不是来自任何已知来源」）。CRX 安装方式对比、企业策略强制安装与私钥说明见 [INSTALL.md](INSTALL.md) 与下方 [CRX 打包](#crx-打包)。

### 油猴脚本（Tampermonkey / Violentmonkey）

不想部署、也不想装扩展？安装油猴脚本即可：脚本内置完整 ApiPlayer 页面（依赖全部内联并压缩），在任意网页右下角出现紫色悬浮按钮，点击后在当前页全屏浮层中打开播放器，`Esc` 或右上角「关闭」即可返回原网页。

#### 安装

1. 浏览器先安装 [Tampermonkey](https://www.tampermonkey.net/)（或 Violentmonkey）；
2. 点击安装链接：[**apiplayer.user.js**](https://raw.githubusercontent.com/ccysb/ApiPlayer/main/apiplayer.user.js)（Tampermonkey 会弹出安装页，点「安装」即可；也可从 [Releases](https://github.com/ccysb/ApiPlayer/releases/latest) 下载附件后拖入扩展管理页导入）；
3. 打开任意网页，点击右下角紫色悬浮按钮 → 进入「设置 → API源」添加你的 CMS 接口即可使用。

> 脚本元数据中的主页、源码、问题反馈、更新地址全部指向本仓库（`@homepageURL` / `@supportURL` / `@source` / `@namespace` → GitHub 仓库，`@updateURL` / `@downloadURL` → `main` 分支的 `apiplayer.user.js`）。Tampermonkey 会按 `@version` 自动检查更新，发版时把新版本号写入 `package.json` 并重新生成脚本即可推送升级。
>
> 若 `raw.githubusercontent.com` 访问不畅，可改用 Release 附件 [apiplayer.user.js](https://github.com/ccysb/ApiPlayer/releases/latest/download/apiplayer.user.js) 或 jsDelivr 镜像 `https://cdn.jsdelivr.net/gh/ccysb/ApiPlayer@main/apiplayer.user.js` 安装。

#### 特点

- **零部署**：内嵌完整页面（Alpine / HLS.js / ArtPlayer / Tailwind 均已内联并 gzip 压缩，脚本约 390 KB），不依赖任何后端服务；
- **跨域免代理**：API 请求与 Gist 同步经 `GM_xmlhttpRequest` 发出，不受 CORS 限制，无需配置 `/?u=` 代理，也没有「API 代理未生效」问题；
- **数据全局共享**：设置、API 源、收藏、历史保存在油猴脚本存储（GM storage）中，从任意网站打开都是同一份数据；与网页版 / 扩展的数据相互独立，可用「设置 → 数据」导出导入或 Gist 同步迁移；
- **悬浮按钮可拖动**，位置与显隐状态会被记住；油猴菜单里提供「打开 ApiPlayer」「显示 / 隐藏悬浮按钮」「GitHub 仓库 / 问题反馈」三个命令。

#### 限制

- 在启用了严格 CSP（`script-src` 不允许内联脚本）的网站上，浏览器会拦截内嵌页面脚本导致浮层空白，换一个普通网页打开即可（这是宿主页 CSP 继承机制的限制，与脚本本身无关）；
- 视频播放由 hls.js 直接请求 m3u8 / 分片，源站需要允许跨域（与网页版直连播放一致）；API 元数据请求走 `GM_xmlhttpRequest`，不受此限制；
- 内嵌页是独立环境，`/parse/` 播放页嗅探不可用（与浏览器扩展一致，直接使用原始播放地址）；
- 需要浏览器支持 `DecompressionStream`（Chrome 80+ / Edge 80+ / Firefox 113+ / Safari 16.4+）。

#### 自行构建

```bash
pnpm build:extension   # 先更新扩展构建产物（extension/）
pnpm build:userscript  # 生成仓库根目录的 apiplayer.user.js
```

> `apiplayer.user.js` 是生成物（已提交到仓库），请勿手改；`pnpm check` 会校验它与构建脚本输出一致。

## 部署方式

项目只有一个源码入口 `worker.js`（Cloudflare Worker + 内嵌页面），各平台通过薄适配层复用同一份 `fetch` 逻辑：

| 目标 | 入口文件 | 说明 |
| --- | --- | --- |
| Cloudflare Workers | `worker.js` + `wrangler.toml` | `pnpm deploy` |
| Cloudflare Pages | `functions/[[path]].js` | Pages Functions |
| Vercel | `api/index.js` + `vercel.json` | Serverless Function |
| Koyeb / Wasmer / Docker | `Dockerfile` + `server.js` | Node 容器 |
| Node / Bun / npx | `server.js` | 纯内置模块，无第三方依赖 |
| 浏览器扩展 | `extension/` | MV3，无 `unsafe-eval` |

详细配置、代理地址设置与排错见 [DEPLOY.md](DEPLOY.md)，开发内部说明见 [DEV_DOC.md](DEV_DOC.md)。

## CRX 打包

`pnpm build:crx` 会在 `crx-output/` 生成：

- `ApiPlayer.crx`：CRX3 扩展包
- `apiplayer-store.zip`：可上传 Chrome / Edge 扩展商店的 ZIP（`manifest.json` 在根目录，不含 `update_url`）
- 追加 `--host` 时额外生成 `update.xml`（更新清单）与 `chrome-forcelist.reg` / `edge-forcelist.reg`（企业策略注册表）

### GitHub Actions 自动打包与下载

工作流 [`.github/workflows/release.yml`](.github/workflows/release.yml) 会在**推送 `v*` 标签**或**在 Actions 页面手动运行 `Release`** 时自动执行：校验 → 测试 → 构建扩展 → 生成油猴脚本 → 打包 CRX（`--host` 指向本仓库 Releases）→ 上传 Actions Artifacts → 发布到 GitHub Releases。

```bash
# 发版：版本号与 package.json / manifest / 关于页保持一致后打标签
git tag v1.0.6
git push origin v1.0.6
```

发布完成后，以下链接始终指向最新一次 Release（`latest`）：

| 文件 | 下载地址 | 说明 |
| --- | --- | --- |
| `ApiPlayer.crx` | [releases/latest/download/ApiPlayer.crx](https://github.com/ccysb/ApiPlayer/releases/latest/download/ApiPlayer.crx) | CRX3 扩展包（自签名，安装见 [INSTALL.md](INSTALL.md)） |
| `apiplayer-store.zip` | [releases/latest/download/apiplayer-store.zip](https://github.com/ccysb/ApiPlayer/releases/latest/download/apiplayer-store.zip) | 解压即得 `extension/` 目录，可直接开发者模式加载，也可上传商店 |
| `apiplayer.user.js` | [releases/latest/download/apiplayer.user.js](https://github.com/ccysb/ApiPlayer/releases/latest/download/apiplayer.user.js) | 油猴脚本（日常安装更推荐 `main` 分支 raw 链接，自动更新更及时） |
| `update.xml` | [releases/latest/download/update.xml](https://github.com/ccysb/ApiPlayer/releases/latest/download/update.xml) | 自托管 / 企业策略更新清单，`codebase` 指向本 Release 的 `ApiPlayer.crx` |
| `chrome-forcelist.reg` / `edge-forcelist.reg` | [Chrome](https://github.com/ccysb/ApiPlayer/releases/latest/download/chrome-forcelist.reg) / [Edge](https://github.com/ccysb/ApiPlayer/releases/latest/download/edge-forcelist.reg) | 企业策略强制安装注册表（仅组织管理设备有效） |

**固定扩展 ID（可选但推荐）**：工作流默认用临时私钥签名 CRX，因此每次发布扩展 ID 都会变化，`update.xml` 与 `.reg` 中的 ID 也随之变化。若要让扩展 ID 保持稳定（支持覆盖更新、企业策略长期有效）：

1. 在本地执行一次 `pnpm build:crx`，生成私钥 `crx-output/ApiPlayer.pem`（**不要提交到 Git**）；
2. 生成 Base64：`base64 -w0 crx-output/ApiPlayer.pem`（Windows PowerShell：`[Convert]::ToBase64String([IO.File]::ReadAllBytes('crx-output\ApiPlayer.pem'))`）；
3. 在仓库 `Settings → Secrets and variables → Actions` 新建 Secret，名称 `CRX_KEY`，值为上一步的 Base64；
4. 重新运行 `Release` 工作流，日志会显示「已使用仓库 Secret CRX_KEY 签名」，扩展 ID 固定不变。

### 是否需要私钥

| 生成方式 | 是否需要私钥 | 说明 |
| --- | --- | --- |
| 上传到 Chrome / Edge 扩展商店 | **不需要** | 上传 `apiplayer-store.zip`，由商店签名分发，扩展 ID 由商店分配 |
| 开发者模式加载 `extension/` 目录 | **不需要** | 调试用，无需签名 |
| 本地生成 `.crx` | **可选，建议提供** | 不提供私钥时每次打包会生成**新的扩展 ID**；提供 `--key` 可复用同一把私钥，保持扩展 ID 稳定 |

```bash
# 首次打包：自动生成私钥 crx-output/ApiPlayer.pem
pnpm build:crx

# 后续打包：复用私钥，保持扩展 ID 不变
node scripts/build-crx.mjs --key ./crx-output/ApiPlayer.pem

# 附带生成自托管更新资源（update.xml + Chrome/Edge 企业策略 .reg）
pnpm build:crx -- --host https://dl.example.com/apiplayer

# 查询当前私钥对应的扩展 ID
node scripts/ext-id.mjs
```

> **重要**：
> - 私钥 `*.pem` 已被 `.gitignore` 忽略，**绝不提交**。丢失私钥将无法保持原扩展 ID。
> - 新版 Chrome / Edge 在 Windows / macOS 上**禁止拖拽 / 双击安装本地 CRX**，会提示"此扩展不是来自任何已知来源"——这是浏览器安全策略，CRX 本身无问题。本项目未上架商店，该警告无法在不上架的前提下消除。
> - **普通用户**：用开发者模式加载 `extension/` 目录；**组织管理设备**：可用 `--host` 生成自托管 `update.xml` + 企业策略 `.reg` 强制安装（家庭版无效）。三种方式的完整步骤与限制见 [INSTALL.md](INSTALL.md)。

## 项目结构

```
.
├── worker.js              # 唯一源码：Worker 逻辑 + 内嵌页面模板
├── index.html             # 由 worker.js 生成的静态页
├── server.js              # Node/Bun 本地服务（复用 worker.fetch）
├── lib/                   # 请求/响应适配层
├── api/index.js           # Vercel 入口
├── functions/[[path]].js  # Cloudflare Pages 入口
├── src/input.css          # Tailwind 源样式（含主题滚动条）
├── scripts/               # 静态页 / Tailwind / 扩展 / 油猴脚本 / CRX 构建脚本
├── extension/             # 浏览器扩展产物（MV3）
├── apiplayer.user.js      # 油猴脚本产物（自包含页面，由构建脚本生成）
├── .github/workflows/     # CI 校验 + Release 自动打包（crx / zip / user.js）
├── DEPLOY.md              # 多平台部署文档
└── DEV_DOC.md             # 开发内部说明
```

## 构建脚本

```bash
pnpm build:static      # 从 worker.js 提取 index.html
pnpm build:tailwind    # 预编译 Tailwind CSS
pnpm build:extension   # 静态页 + Tailwind + 扩展
pnpm build:userscript  # 生成 apiplayer.user.js（内嵌 extension/ 产物）
pnpm build:crx         # 扩展 + CRX/ZIP 打包
```

> 修改页面逻辑请编辑 `worker.js` 内嵌的 `const HTML` 模板，然后重新运行对应构建脚本生成产物；不要直接改 `index.html` 或 `extension/`，它们都是生成物。

## License

[MIT](LICENSE)
