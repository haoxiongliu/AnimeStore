# AnimeStore

一个把 **本地番剧库（MKV / MP4 / HEVC / 内封与外挂字幕）** 与 **B 站在线片源** 整合在同一个本地 Web 界面中的个人追番播放器。

![AnimeStore 首页](docs/home.jpg)

![AnimeStore 播放页（支持本地 / B 站双源切换、弹幕与进度同步）](docs/player.jpg)

## 核心特性

- **本地 + B 站统一书架**：自动扫描上级 `../anime` 目录中的本地视频，与 B 站在线索引按季度与标题自动配对合并；支持在播放页一键切换「本地 / B 站」来源。
- **本地视频按需转码与固定字幕**：
  - 兼容浏览器直播的 H.264/AAC MP4 走 Range 直传；MKV / HEVC 10-bit / 多音轨通过 FFmpeg 按 6 秒分片按需生成 HLS（优先 `h264_nvenc` GPU 硬件加速，自动回退 `libx264`）。
  - 自动提取内封 / 外挂 ASS/SRT/VTT 字幕，使用固定定位字幕层（全屏下通过 Popover API 置顶），控制栏弹出时字幕位置不抖动。
- **B 站站内高清 / 普通双模式 + MV3 扩展无缝联动**：
  - 「站内高清」模式通过桌面布局精确裁剪复用 B 站原页播放器，保留画质切换与弹幕；异常时可一键切回「普通」外链播放器。
  - 配套极简 Manifest V3 扩展 `edge-progress/`（无额外权限、零 Cookie/存储/网络请求，仅在 `ancestorOrigins[0] === http://127.0.0.1:12772` 内嵌 iframe 生效）：实现秒级观看进度回传，以及 **B 站原生网页全屏 / 宽屏 / 真全屏切回 / Esc 退出** 的双向同步。
- **追番管理、季度新番与自动巡检**：
  - 支持「在追 / 搁置 / 已弃番 / 已看完」状态管理与归档，支持服务端跨设备同步观看进度（`POST /progress`），集成 Bangumi 实时评分与未开播新番视觉图。
  - 结合日本 TV 播出时间表识别完结状态，定期增量检查新分集，并对全部在追作品（含已完结未看完作品）进行限速旧链接健康轮查，优先检测多 P 投稿首集并在失效时标红提示。
- **跨设备安全访问**：服务严格绑定 `127.0.0.1:12772` 并校验 `Host` / `Origin` / `Sec-Fetch-Site`；Mac 等设备可通过 SSH 本地端口转发（`-L 127.0.0.1:12772:12772`）安全复用同一套书架，且 B 站在线视频流直连本地浏览器不消耗中转流量。

## 系统架构

```mermaid
flowchart LR
  subgraph Browser["浏览器（Edge / Chrome）"]
    UI["SPA 前端\npublic/app.js · shelf.js · style.css"]
    HLS["hls.js / 原生 video\n+ 固定字幕层"]
    EXT["edge-progress MV3 扩展\n仅在 127.0.0.1:12772 iframe 内生效"]
    BILI["内嵌 B 站播放器 iframe\nwww.bilibili.com / player.bilibili.com"]
    UI --> HLS
    UI <-->|"postMessage (progress / screen / set-screen)"| EXT
    EXT --- BILI
  end

  subgraph Server["本地服务（127.0.0.1:12772）"]
    NODE["server/server.mjs\n静态资源 · Range 直播 · HLS 分片 · Bangumi 代理"]
    SUB["server/subscriptions.mjs\n书架合并 · 追番状态 · 跨端进度 · 刷新触发"]
    FF["FFmpeg / FFprobe\n封面抽帧 · 字幕转 WebVTT · HLS 切片"]
    NODE --> SUB
    NODE --> FF
  end

  subgraph Scripts["Python 数据与维护脚本（scripts/）"]
    REF["refresh.py\n增量更新 · 完结判定"]
    FEED["season_feed.py · tv_schedule.py\n季度新番与 TV 播出表"]
    HLTH["link_health.py + server/check-links.mjs\n旧链接限速轮查（优先多 P 首集）"]
    ADD["add_sources.py · build_catalog.py\n片源核验导入与失效替换"]
    REF --> FEED
    REF --> HLTH
  end

  UI <-->|"HTTP (仅 127.0.0.1)"| NODE
  SUB -->|"POST /sync"| REF
  FF --> LOCAL[("../anime 本地视频库")]
```

## 目录结构

```text
.
├── server/                # Node 本地服务与工具
│   ├── server.mjs         # HTTP 服务、媒体扫描、Range 直播、HLS 转码、Bangumi 评分缓存
│   ├── subscriptions.mjs  # 在线目录聚合、追番状态、跨设备观看进度持久化
│   ├── launch.mjs         # 后台拉起服务并打开浏览器
│   └── check-links.mjs    # Playwright 隔离环境实播探活
├── public/                # 前端静态资源（零构建、原生 ES/CSS）
│   ├── index.html
│   ├── app.js             # 路由、本地播放器、固定字幕、搜索与收藏
│   ├── shelf.js           # 书架分组、双源配对、B 站播放器与网页全屏协调
│   ├── style.css
│   └── logo.svg
├── edge-progress/         # 可选 Edge/Chrome MV3 扩展（进度回传 + B 站原生网页全屏/宽屏同步）
├── scripts/               # 数据维护脚本与发布打包工具
│   ├── refresh.py         # 追番刷新主入口（季度表、TV 进度、新投稿、旧链接巡检）
│   ├── link_health.py     # 限速旧链接轮查策略（优先检测多 P 首集）
│   ├── add_sources.py     # 人工核验片源导入与失效替换（保留原播放 ID 与进度）
│   ├── season_feed.py     # 新番季度表整理
│   ├── tv_schedule.py     # 日本电视播出时间表同步与完结判定
│   ├── bangumi_index.py   # Bangumi 条目映射索引
│   ├── build_catalog.py   # 在线书架快照构建
│   ├── tikhub_sync.py     # 可选的分 P 补查工具（凭据仅存于系统凭据管理器）
│   └── pack-release.mjs   # 白名单 Release 打包脚本（输出 dist/ 与 SHA256SUMS.txt）
├── config/                # 静态映射与规则配置（collections.json / tv-map.json / bangumi-overrides.json）
├── tests/
│   ├── unit/              # Python 离线单元测试
│   └── e2e/               # Playwright 端到端测试
├── docs/                  # 界面展示截图
├── .github/workflows/     # CI 检查与 tag 自动 Release 工作流
├── package.json
├── requirements.txt
└── LICENSE
```

## 下载与快速开始

### 方式一：直接从 GitHub Releases 下载
在 [Releases](https://github.com/haoxiongliu/AnimeStore/releases) 页面可直接获取：
- `animestore-extension-vX.Y.Z.zip`：解压后即可在 Edge / Chrome 加载的 MV3 扩展包（根目录直接包含 `manifest.json`）。
- `animestore-vX.Y.Z.zip`：不含测试与个人数据的源码运行包（需本地预装 Node.js 20+；可选 Python 3.11+ 与 FFmpeg）。
- `SHA256SUMS.txt`：发布包校验值。

### 方式二：克隆仓库运行
1. **环境要求**：
   - **Node.js 20+**（服务端纯标准库运行；播放本地 HLS 与 E2E 测试需 `npm install`）
   - **FFmpeg / FFprobe**（仅播放本地非 MP4 视频或抽封面时需要，放于 `bin/ffmpeg.exe` 与 `bin/ffprobe.exe`）
   - **Python 3.11+**（仅运行 `scripts/` 追番巡检时需要，`pip install -r requirements.txt`）
2. **启动本地服务**：
   ```bash
   npm install
   npm start
   ```
   访问 `http://127.0.0.1:12772/`（可通过环境变量 `ANIMESTORE_PORT` 覆盖端口）。将本地番剧目录放到同级 `../anime/` 下，点右上角刷新即可扫描。

3. **安装浏览器扩展（可选，推荐）**：
   1. Edge 打开 `edge://extensions/`（Chrome 打开 `chrome://extensions/`）。
   2. 开启 **开发人员模式** → 点击 **加载解压缩的扩展**。
   3. 选择 `edge-progress/` 目录（或解压后的 `animestore-extension-*.zip` 目录），刷新 AnimeStore 即可。

### 搭配本地下载（推荐 qBittorrent + CLI / WebUI API）
本地片库与 B 站在线源互补使用时，推荐搭配 **qBittorrent** 的本地 WebUI 与 CLI 工具（例如 [qbittorrent-cli (`qbt`)](https://github.com/fedarovich/qbittorrent-cli) 或直接调用 qBittorrent 本地 WebUI API）：
- **目录约定**：将每部番剧下载到 `../anime/<番剧名>/` 下，AnimeStore 会自动按文件夹归组、识别话数、提取内封/外挂字幕并和同标题的 B 站在线条目合并成「本地 / B 站」双源卡片。
- **避免未下完文件入库**：在 qBittorrent 中开启「为不完整文件添加 `.!qB` 扩展名」或配置临时下载目录、完成后自动移动到 `../anime/<番剧名>/`，避免半成品被提前扫描。
- **自动化追番**：通过 `qbt` CLI（或 qBittorrent 内置 RSS 规则 / 本地 Agent 调用 `qbt`）添加磁链或种子并指定 `--save-path`，下载完成后刷新 AnimeStore 即可直接播（支持 MKV、HEVC 10-bit 与双语字幕）。

## 安全设计

- **仅限环回访问**：`server/server.mjs` 硬绑定 `127.0.0.1`，并强制校核 `Host`、`Origin` 与 `Sec-Fetch-Site`。
- **最小权限扩展**：`edge-progress` 零 `permissions`、零 `host_permissions`、零后台常驻脚本，仅在嵌入到 `http://127.0.0.1:12772` 的 B 站 iframe 内执行，双向 `postMessage` 均严格校验 `event.source` 与精确 `origin`。
- **零硬编码密钥**：公开仓库通过 `.gitignore` 排除个人追番/进度文件、运行期片单缓存、二进制与测试截图，且 Release 打包采用白名单机制。

## 开发、测试与打包

```bash
# 静态语法检查 + Python 单元测试
npm test

# 仅跑 Playwright 端到端测试（需本地服务运行中）
npm run test:e2e

# 生成发布包（输出到 dist/）
npm run pack
```
