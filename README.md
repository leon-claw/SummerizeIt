# SummarizeIt

把线性、难以扫读的视频，变成一本**可快速浏览、可检索、可 AI 精读与双语对照的纸感电子书**。

> **在线体验（只读 Demo）**：[https://web.jianghong.site/app/summarize/](https://web.jianghong.site/app/summarize/)（内置 3 条带双语字幕、章节目录与 AI 精读总结的精选视频）

受[阮一峰科技爱好者周刊第 166 期《视频学习胜过读书吗？》](https://github.com/ruanyf/weekly/blob/master/docs/issue-166.md#%E6%9C%AC%E5%91%A8%E8%AF%9D%E9%A2%98%E8%A7%86%E9%A2%91%E5%AD%A6%E4%B9%A0%E8%83%9C%E8%BF%87%E8%AF%BB%E4%B9%A6%E5%90%97)启发，SummarizeIt 是一个**本地优先（Local-First）、单服务自部署**的视频精读 Web 应用：

- **左视频、右精读文稿**：播放时右侧段落与左侧章节自动跟随；自由滚动浏览不打断播放，**点击任意右侧字幕或章节目录精准跳转**；支持拖拽分栏、字号调节、关键词检索与快捷键（`Space`、`←`/`→`、`/`）。
- **AI 精读总结与 AI 自动分章**：接入任意 OpenAI 兼容大模型，基于带编号时间戳的逐字稿生成**一句话导读、精读概要、关键词、带精确时间戳的核心要点、逐章脉络与关键结论**；点击任意要点即可同步播放或一键跳回对应原话。对无原生章节的 B 站与本地视频自动生成连贯中文章节目录（已有原生章节默认保留，也可一键由 AI 重新分章并随时恢复原生章节）；超长视频自动走分段 Map-Reduce 汇总。
- **碎字幕智能成段**：按章节边界、停顿与句末标点将 2–3 秒碎句整理为完整阅读段落，同时保留原始时间戳。
- **多源视频提取**：
  - **YouTube**：内置 `@steipete/summarize` 提取字幕、章节与高清封面；无字幕视频自动抽音轨走本地离线识别。
  - **B 站（Bilibili）**：免登录直连缓存 720p MP4 与封面、保留 UP 主与分 P（`?p=N`）去重，无 CC 字幕时自动走本地离线语音识别，原生播放器毫秒级跳转。
  - **纯本地视频 / 音频**：拖入 `.mp4` / `.mov` / `.mkv` / `.mp3` / `.m4a` 等任意文件（支持随附 `.srt`/`.vtt`、内嵌字幕轨或**完全无字幕的纯视频离线转写**）。
- **100% 本地免费离线语音识别（whisper.cpp）**：内置串行排队防 OOM，应用「设置」内支持实时依赖检查与**一键下载离线模型**（支持国内镜像 `hf-mirror.com` 或代理），Apple Silicon Mac 自动启用 Metal GPU 加速。
- **按需中英双语翻译与多格式导出**：支持 DeepSeek / OpenAI / OpenRouter / 本地 Ollama 等兼容接口，支持 `原文 / 双语 / 中文` 切换与渐进流式显示，译文与精读报告均本地缓存；一键复制纯精读总结，或导出整合 AI 精读与完整逐字稿的 `Markdown (.md)` / `SRT (.srt)` / `纯文本 (.txt)`。
- **开放本地文件存储**：全部历史记录以纯 JSON 与媒体文件保存在 `./data/library/<id>/`，无黑盒数据库，随时可备份迁移。

---

## 快速开始（本机原生运行 · 推荐）

> Apple Silicon Mac 本机原生运行可自动启用 **Metal GPU 加速**，10 分钟视频离线语音转写仅需约 30–60 秒。

### 1. 安装依赖与环境自检

需要 **Node.js 20+** 与 **pnpm 10+**：

```bash
git clone https://github.com/leon-claw/SummerizeIt.git
cd SummerizeIt
pnpm install
pnpm check-env   # 检查 ffmpeg / yt-dlp / whisper-cli / 离线模型状态
```

### 2. 安装音视频工具（按需）

如果仅看**有字幕的 YouTube** 或**自带字幕的本地视频**，直接跳到第 3 步即可。  
如需启用 **B 站链接** 与 **无字幕纯视频离线语音识别**，按系统准备 `ffmpeg`、`yt-dlp` 与 `whisper-cli`：

- **macOS (Apple Silicon 推荐开启 Metal 加速)**：
  ```bash
  brew install ffmpeg yt-dlp

  # 编译带 Metal 加速的静态 whisper-cli（约 30 秒）
  git clone --depth 1 https://github.com/ggml-org/whisper.cpp.git /tmp/whisper-cpp
  cmake -S /tmp/whisper-cpp -B /tmp/whisper-cpp/build \
    -DCMAKE_BUILD_TYPE=Release -DBUILD_SHARED_LIBS=OFF \
    -DGGML_METAL=ON -DGGML_METAL_EMBED_LIBRARY=ON
  cmake --build /tmp/whisper-cpp/build --target whisper-cli -j
  mkdir -p ~/.local/bin
  cp /tmp/whisper-cpp/build/bin/whisper-cli ~/.local/bin/whisper-cli
  rm -rf /tmp/whisper-cpp
  ```
- **Windows**：
  - `winget install Gyan.FFmpeg yt-dlp.yt-dlp`
  - 从 [whisper.cpp Releases](https://github.com/ggml-org/whisper.cpp/releases) 下载 `whisper-cli.exe` 并加入 `PATH`（或通过环境变量 `SUMMARIZE_WHISPER_CPP_BINARY` 指定路径）。
- **Linux**：直接用下方 **Docker Compose** 最省心（镜像已预装全部二进制）。

### 3. 启动并一键下载离线模型

```bash
pnpm dev
```

打开 [http://localhost:3000](http://localhost:3000)：
1. 空库状态下可直接点 **「加载内置示例视频体验」** 先体验精读界面；
2. 点击右上角 **「设置」**：
   - 在 **本地语音识别** 区域点击 **「下载模型」**，推荐下载 `Large v3 Turbo Q5 (~547 MB)`（可勾选 `hf-mirror.com` 国内镜像免代理下载）；
   - 如需访问 YouTube，填写本机 HTTP 代理（如 `http://127.0.0.1:7890`）并点「测试代理」；
   - 如需英文翻中文、AI 精读总结或 AI 自动分章，配置 DeepSeek / OpenAI / OpenRouter / 本地 Ollama。

---

## Docker Compose 一键自部署（适合 Linux / NAS）

镜像内已预装 `ffmpeg`、`yt-dlp` 与 `whisper-cli`（CPU 版）：

```bash
git clone https://github.com/leon-claw/SummerizeIt.git
cd SummerizeIt
cp .env.example .env
docker compose up -d --build
```

打开 [http://localhost:3000](http://localhost:3000)，首次在「设置」里一键下载离线模型即可。视频库持久化在 `./data`，离线模型持久化在 `./models`，重建镜像不丢数据。

> **说明**：macOS 上的 Docker Desktop 无法直通 Apple Silicon Metal GPU，Mac 用户强烈建议直接用上方本机原生方式运行。

---

## 零成本部署公开只读 Demo 站（Vercel）

本项目内置了 **3 条已完成提取、完整中英双语翻译与 AI 精读总结的精选 YouTube 演讲**（含真实章节目录），通过设置环境变量 `DEMO_MODE=true` 即可启动**只读演示模式**：

- 零磁盘写入、兼容 Vercel 只读文件系统，所有写操作与网络探测接口自动返回 `403`；
- YouTube 视频直连官方播放器，服务器 **0 视频带宽消耗、0 版权媒体存储**；
- 每位访客的阅读进度独立保存在各自的浏览器 `localStorage` 中，可完整体验 AI 精读导读、章节目录、点击同步、原文/双语/中文切换、全文检索与 Markdown/SRT 导出。

**部署到 Vercel 步骤**：
1. 在 Vercel 导入本仓库，将 **Root Directory** 设为 `apps/web`（Next.js 框架会被自动识别，无需手动填写构建命令）；
2. 在 Environment Variables 添加：
   - `DEMO_MODE=true`
3. 点击 Deploy 即可获得可公开分享的在线精读 Demo 站。

本地也可以直接预览 Demo 模式：

```bash
DEMO_MODE=true pnpm dev
```

---

## 常用命令与目录结构

```bash
pnpm check-env      # 本机环境依赖自检
pnpm dev            # 启动开发服务 (http://localhost:3000)
pnpm build          # 依次构建 packages/shared 与 apps/web
pnpm start          # 启动生产服务
pnpm typecheck      # 全量 TypeScript 类型检查
pnpm test           # 运行全部单元测试与服务端逻辑测试
```

```text
SummerizeIt/
├── apps/web/               # Next.js 15 全栈应用（页面 + /api/* 路由 + 本地 ASR/B站服务）
│   └── src/server/demo/    # 内置只读 Demo 示例静态数据包
├── packages/shared/        # 共享类型契约、段落合并、字幕解析与导出工具
├── scripts/setup.mjs       # 跨平台本地环境自检脚本
├── Dockerfile              # 多阶段 standalone 生产镜像
├── docker-compose.yml      # 一键自部署编排
└── data/                   # 运行时本地数据（已 gitignore）
    ├── config.json         # 代理、本地模型与大模型配置
    └── library/<id>/       # meta.json / transcript.json / summary.json / media.* / poster.jpg
```

---

## 常见问题

- **访问 YouTube 提示连接重置或超时？**  
  在右上角「设置」填写本机代理的 **HTTP 端口**（例如 `http://127.0.0.1:7890`，Node.js `fetch` 原生支持 HTTP 代理而非 SOCKS5），点「测试代理」确认返回 HTTP 204 即可。
- **抖音 / 小红书 / 番剧 / 付费课程链接无法直接提取？**  
  导入失败时页面会自动弹出引导卡片：将视频下载到本地后，直接点卡片内的「选择本地视频并语音提取」即可离线转出完整台词。
- **如何更换更大的离线 Whisper 模型？**  
  在「设置 → 本地语音识别 → 下载模型」中选择 `Large v3 Turbo (~1.6 GB)` 下载，或将任意 `ggml-*.bin` 放入 `~/.summarize/cache/whisper-cpp/models/` 后在下拉框切换。

## License

[MIT](./LICENSE)
