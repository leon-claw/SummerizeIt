# AGENTS.md

## 项目概览与目录边界

SummarizeIt 是一个本地运行 / 个人自部署的视频精读 Web 应用：输入在线视频 URL 或导入本地视频，提取带时间戳的原始逐字稿并本地持久化历史记录，提供“左视频、右逐字稿”双向联动阅读体验，并支持按需调用 OpenAI 兼容大模型进行批量字幕中文翻译与本地缓存。

- `apps/web`：单服务全栈 Next.js 15（App Router + React 19 + TypeScript + Tailwind CSS v4）应用，统一提供前端页面与 `/api/*` Route Handlers（默认端口 `3000`），内置 `@steipete/summarize` 依赖进行视频与字幕提取、开放本地文件存储（`data/`）、HTTP 206 Range 流媒体服务及 OpenAI 兼容分批字幕中文翻译与缓存。
- `packages/shared`：共享的 TypeScript 契约、时间格式化与字幕解析纯工具函数。
- `design-reference/web`：**仅作视觉与交互参考原型**，不包含在 `pnpm-workspace.yaml` 中；其中的模拟数据、模拟播放器与原型状态切换器不属于正式产品功能。

## 常用命令

```bash
pnpm install        # 安装 monorepo 全部依赖
pnpm dev            # 启动 Next.js 全栈服务 (http://localhost:3000)
pnpm build          # 依次构建 shared -> web (Next.js)
pnpm start          # 启动生产构建服务 (http://localhost:3000)
pnpm typecheck      # 全量 TypeScript 类型检查
pnpm test           # 运行全部单元测试与服务端逻辑测试
```

## 工程原则

- 选择能够完全满足当前需求的最简单实现。避免预防性的抽象、额外配置和不必要的间接层。
- 逐层构建系统。从能够端到端运行的最小版本开始，在已经可以正常工作的产品之上逐步增加新的能力。不要为了尚未完成的复杂设计，牺牲一个已经能够正常工作的产品。
- 保持组件模块化，并明确分离不同关注点。
- 如果成熟且维护良好的现有库能够降低整体复杂度或提高可靠性，优先使用它。没有明确理由，不要重新实现已有的通用功能。
- 在自己实现功能或添加新的依赖包之前，优先利用项目中已经存在的依赖。不要在没有检查文档和类型定义之前，就假设某个库不具备所需能力。
- 架构决策要面向长期。不要接受“先这样做，以后再替换”的临时方案。
- UI避免使用不必要的二级标签和描述，让布局来说明。

## graphify

This project has a knowledge graph at graphify-out/ with god nodes, community structure, and cross-file relationships.

When the user types `/graphify`, use the installed graphify skill or instructions before doing anything else.

Rules:
- For codebase questions, first run `graphify query "<question>"` when graphify-out/graph.json exists. Use `graphify path "<A>" "<B>"` for relationships and `graphify explain "<concept>"` for focused concepts. These return a scoped subgraph, usually much smaller than GRAPH_REPORT.md or raw grep output.
- Dirty graphify-out/ files are expected after hooks or incremental updates; dirty graph files are not a reason to skip graphify. Only skip graphify if the task is about stale or incorrect graph output, or the user explicitly says not to use it.
- If graphify-out/wiki/index.md exists, use it for broad navigation instead of raw source browsing.
- Read graphify-out/GRAPH_REPORT.md only for broad architecture review or when query/path/explain do not surface enough context.
- After modifying code, run `graphify update .` to keep the graph current (AST-only, no API cost).
