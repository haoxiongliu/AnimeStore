# AnimeStore

一个把 **本地番剧库（MKV / MP4 / HEVC / 内封与外挂字幕）** 与 **B 站在线片源** 整合在同一个本地 Web 界面中的个人追番播放器。

![AnimeStore 首页](docs/home.jpg)

![AnimeStore 播放页（支持本地 / B 站双源切换与内联选集）](docs/player.jpg)

## 核心特性

- **本地 + B 站统一书架**：自动扫描上级 `../anime` 目录中的本地视频，与 B 站在线索引按季度与标题自动配对合并；支持在播放页一键切换「本地 / B 站」来源。
- **本地视频按需转码与固定字幕**：
  - 兼容浏览器直播的 H.264/AAC MP4 走 Range 直传；MKV / HEVC 10-bit / 多音轨通过 FFmpeg 按 6 秒分片按需生成 HLS（优先 `h264_nvenc` GPU 硬件加速，自动回退 `libx264`）。
  - 自动提取内封 / 外挂 ASS/SRT/VTT 字幕，使用固定定位字幕层（全屏下通过 Popover API 置顶），控制栏弹出时字幕位置不抖动。
- **B 站站内高清 / 普通双模式 + 扩展无缝联动**：
  - 「站内高清」模式通过桌面布局精确裁剪复用 B 站原页播放器，保留画质切换与弹幕；异常时可一键切回「普通」外链播放器。
  - 配套极简 Manifest V3 扩展 `edge-progress/`（无额外权限、零 Cookie/存储/网络请求，仅在 `ancestorOrigins[0] === http://127.0.0.1:12772` 内嵌 iframe 生效）：实现秒级观看进度回传，以及 **B 站原生网页全屏 / 宽屏 / 真全屏切回 / Esc 退出** 的双向同步。
- **追番管理、季度新番与自动巡检**：
  - 支持「在追 / 搁置 / 已弃番 / 已看完」状态管理与归档，集成 Bangumi 实时评分与未开播新番视觉图。
  - 结合电视播出时间表识别完结状态，定期增量检查新分集，并对在追作品（含已完结未看完作品）进行限速旧链接健康轮查，优先检查多 P 投稿首集并在失效时标红提示。
- **跨设备安全访问**：服务严格绑定 `127.0.0.1:12772` 并校验 `Host` / `Origin` / `Sec-Fetch-Site`；Mac 等其他设备可通过 SSH 本地端口转发（`-L 127.0.0.1:12772:127.0.0.1:12772`）安全复用同一套书架，且 B 站在线视频流直连本地浏览器不消耗中转流量。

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
    NODE["server.mjs\n静态资源 · Range 直播 · HLS 分片 · Bangumi 代理"]
    SUB["subscriptions.mjs\n书架合并 · 追番状态 · 刷新触发"]
    FF["FFmpeg / FFprobe\n封面抽帧 · 字幕转 WebVTT · HLS 切片"]
    NODE --> SUB
    NODE --> FF
  end

  subgraph Jobs["Python 数据维护脚本"]
    REF["refresh.py\n增量更新 · 完结判定"]
    FEED["season_feed.py · tv_schedule.py\n季度新番与 TV 播出表"]
    HLTH["link_health.py + check-links.mjs\n旧链接限速轮查（优先多 P 首集）"]
    ADD["add_sources.py · build_catalog.py\n片源核验导入与替换"]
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
├── server.mjs             # 本地 HTTP 服务、媒体扫描、Range 直播、HLS 转码、Bangumi 评分缓存
├── subscriptions.mjs      # 在线目录聚合、追番状态持久化、更新触发
├── launch.mjs             # 后台拉起服务并打开浏览器
├── public/                # 前端静态资源（零构建、原生 ES/CSS）
│   ├── index.html
│   ├── app.js             # 路由、本地播放器、固定字幕、搜索与收藏
│   ├── shelf.js           # 书架分组、双源配对、B 站播放器与网页全屏协调
│   ├── style.css
│   └── logo.svg
├── edge-progress/         # 可选 Edge/Chrome MV3 扩展（进度回传 + B 站原生网页全屏/宽屏同步）
├── refresh.py             # 追番刷新主入口（季度表、TV 进度、新投稿、旧链接巡检）
├── link_health.py         # 限速旧链接轮查策略（优先检测多 P 首集）
├── check-links.mjs        # Playwright 隔离环境实播探活
├── add_sources.py         # 人工核验片源导入与失效替换（保留原播放 ID 与进度）
├── season_feed.py         # 新番季度表整理
├── tv_schedule.py         # 日本电视播出时间表同步与完结判定
├── bangumi_index.py       # Bangumi 条目映射索引
├── build_catalog.py       # 在线书架快照构建
├── tikhub_sync.py         # 可选的分 P 补查工具（凭据仅存于系统凭据管理器，不入库）
├── collections.json       # 季度归类、别名与分类配置
├── tv-map.json            # 作品与 TV 时间表 ID 映射
├── bangumi-overrides.json # Bangumi 条目人工修正
└── test*.mjs / test_*.py  # Playwright 端到端测试与 Python 单测
```

> 说明：公开仓库仅包含架构、前后端源码、扩展源码、映射配置与测试；个人追番记录（`subscriptions.json`、`watch-archive.json`）、运行期生成的在线片单与抓取缓存（`research/`、`public/kaygez.json` 等）以及 FFmpeg 二进制（`bin/`）均已通过 `.gitignore` 排除。

## 快速开始

### 1. 环境准备
- **Node.js** 20+（纯标准库即可运行服务端；安装 `hls.js` 与 `playwright` 见下方）
- **FFmpeg / FFprobe**（仅播放本地非 MP4 视频或生成封面时需要，放置于 `bin/ffmpeg.exe` 与 `bin/ffprobe.exe`）
- **Python 3.11+**（仅运行新番与链接巡检脚本时需要，`pip install requests`）

### 2. 启动本地服务
```bash
npm install
node server.mjs
```
访问 `http://127.0.0.1:12772/`。将本地番剧文件夹放到同级目录 `../anime/` 下，点击右上角刷新按钮即可自动扫描。

### 3. 安装浏览器扩展（可选，推荐）
用于支持 B 站内嵌播放器的 **秒级进度同步** 与 **原生网页全屏 / 宽屏无缝切换**：
1. 在 Edge 打开 `edge://extensions/`（Chrome 打开 `chrome://extensions/`）。
2. 开启 **开发人员模式** → 点击 **加载解压缩的扩展**。
3. 选择仓库内的 `edge-progress/` 目录，刷新 AnimeStore 页面即可。

## 安全设计说明

- **仅限环回访问**：`server.mjs` 硬绑定 `127.0.0.1:12772`，并强制校核 `Host`、`Origin` 与 `Sec-Fetch-Site`。
- **最小权限扩展**：`edge-progress` 无 `permissions`、无 `host_permissions`、无后台常驻脚本，仅在嵌入到 `http://127.0.0.1:12772` 的 B 站 iframe 内工作，且所有 `postMessage` 均校验 `event.source` 与精确 `origin`。
- **零硬编码密钥**：不保存任何账号 Cookie 或 API 密钥到仓库或本地 JSON。

## 测试

```bash
# Python 单测（更新合并、完结判定、旧链接轮查策略）
python -m unittest test_refresh.py

# Playwright 端到端测试（需本地服务运行中）
node test-inline.mjs
node test-webfull.mjs
node test-keyboard.mjs
node test-caption.mjs
```
