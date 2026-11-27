# Big Screen Astra Pro · 独立后端服务

本仓库从 `big-screen-astra-pro` 中拆分而来，专门负责大屏项目的云端持久化、素材存储（R2）、受限 SQL/HTTP/WebSocket 数据代理、发布分享与 AI 智能体流式服务，已与纯前端项目完全解耦。

## 目录说明

- `server/`：Cloudflare Worker API 入口（`index.js`、`agent.js`、`agent-stream.js`、`reply-language.js`、`security.js`）
- `server/shared/`：后端自包含的项目校验与智能体协议共享模块
- `db/` & `drizzle/`：Drizzle ORM SQLite/D1 表结构与迁移 SQL
- `scripts/`：本地启动（`dev-server.mjs`）、纯 API Worker 构建（`build-server.mjs`）与服务端测试脚本

## 本地运行

```bash
npm install
npm run dev
```

默认会在本地执行 D1 迁移并监听 `http://127.0.0.1:8787`。

## 与前端项目联调

- 默认情况下，纯前端项目 `big-screen-astra-pro` 以**本地独立模式**运行（数据保存在浏览器 IndexedDB）。
- 如需连接本后端实现云端项目同步、发布分享或智能体服务，可在前端项目中新建 `.env.local` 并写入：

```env
VITE_ENABLE_BACKEND=true
VITE_API_PROXY_TARGET=http://127.0.0.1:8787
```

- 若生产环境需要前后端跨域部署，可为后端 Worker 配置环境变量 `CORS_ORIGIN=https://你的前端域名`。
