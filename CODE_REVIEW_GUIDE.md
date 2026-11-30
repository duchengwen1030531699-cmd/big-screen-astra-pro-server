# Astra Studio 前后端代码审查指南

本文供后续审查 `big-screen-astra-pro`（Vue 3 前端）和 `big-screen-astra-pro-server`（Cloudflare Worker 后端）时使用。审查需结合当前代码、测试、项目说明和 Git 变更，不把本文件中的能力概述当成已经完整实现的证明。先确认实际目录、分支和变更范围，再沿用户可见功能追踪到存储、接口和运行时。

## 项目关系

- `big-screen-astra-pro` 是独立运行的浏览器端大屏编辑器，主要使用 Vue 3、Three.js 和 ECharts。默认将项目保存在浏览器 IndexedDB，可在离线或无后端时使用。
- `big-screen-astra-pro-server` 是可选的云端服务，提供 D1 持久化、R2 素材、发布分享、受限数据代理和 AI 智能体服务。
- 两边通过 `/api/*` 对接。前端 `src/paths.js` 负责 API URL 和后端开关，`vite.config.js` 配置开发代理。`VITE_ENABLE_BACKEND=true` 才启用后端相关功能，`VITE_API_PROXY_TARGET` 默认指向 `http://127.0.0.1:8787`，`VITE_API_BASE_URL` 用于指定 API 绝对地址。
- 后端 `server/index.js` 是 Worker API 主入口，`server/agent.js` 处理智能体接口。`server/shared/workbench/` 保存后端使用的项目结构校验、场景配置、目录及智能体协议代码。前端有对应实现，修改共享概念时要检查两端的一致性。

## 主要代码入口

### 前端

- `src/workbench/Workbench.vue`、`useWorkbench.js`：编辑工作流、项目状态及核心交互。
- `src/workbench/schema.js`、`catalog.js`、`layout.js`、`history.js`：项目结构、组件目录、布局和历史操作。
- `src/workbench/storage.js`、`package.js`：本地持久化和项目导入导出。
- `src/workbench/Viewer.vue`、`components/ScreenPlayer.vue`、`components/ScreenCanvas.vue`：查看、播放与画布呈现。
- `src/workbench/runtime/`、`src/workbench/scene/`、`components/SceneEditor.vue`：大屏运行时和场景编辑。
- `src/workbench/agent/`、`components/AgentPanel.vue`：前端智能体状态、提示、工具协议和流式通讯。
- `src/studio/`：Header Studio 的路径、效果和导出功能。
- `src/paths.js`、`vite.config.js`：路由路径、后端开关与 API 代理。

### 后端

- `server/index.js`：项目、版本、指标、代理、素材、发布分享、公开资源及 CORS。
- `server/agent.js`、`agent-stream.js`、`reply-language.js`：AI 提供方设置、密钥处理、模型请求、流式事件和语言行为。
- `server/security.js`：发布会话、密码与签名、URL 校验及 SQL 作用域。
- `server/shared/workbench/`：项目 schema、代码工作区、场景与智能体共享协议。
- `db/schema.js`、`drizzle/`：D1 表定义与迁移。任何 schema 修改都需核对迁移和已有数据兼容。
- `wrangler.local.json`、`.dev.vars.example`、`scripts/dev-server.mjs`、`scripts/build-server.mjs`：本地运行、变量示例和 Worker 构建。

## 按用户流程追踪

审查功能时，从用户操作走完整条状态路径，确认界面状态、项目文档、运行时呈现、持久化以及后端副作用之间一致。

1. **编辑与保存**：创建或打开项目、编辑组件或场景、撤销重做、自动保存、刷新恢复、导入导出。检查异步保存期间切换项目、关闭页面和较旧数据恢复。
2. **本地与云端**：后端开关关闭时不得暗中依赖 Worker。开关打开时检查会话探测、保存、拉取、网络失败反馈和本地数据边界。对比前后端项目 schema 与校验规则。
3. **大屏预览与渲染**：从项目数据追踪到组件树、图表数据、3D 场景和发布端。检查画布缩放、resize、WebGL 资源释放、脚本沙箱和外部素材加载。
4. **智能体**：检查身份和用户授权、提供方配置、密钥存储和返回字段、请求取消、SSE 分帧、工具调用的 schema 校验和应用确认、连续操作与失败恢复。确认前端工具合同和后端协议一致。
5. **分享发布**：检查发布快照是否隔离项目草稿、slug 和口令流程、Token 和 Cookie 生命周期、CSRF、失败重试、公开数据范围、素材读取权限及撤销后的可访问性。
6. **数据与外部连接**：核对 HTTP、WebSocket、SQL 的目标地址与参数、响应大小、超时、私网地址防护、只读约束、项目隔离和错误信息。服务端输入必须重新验证，不能依赖客户端校验。

## 安全与数据完整性检查

- 每个用户数据访问都确认身份和 owner 约束，特别是按 ID、slug、素材键或版本 ID 读取、更新、删除时。测试跨用户访问和未认证访问。
- 所有 JSON、项目文档、组件 props、查询参数和上传元数据均视为不可信输入。检查大小、类型、范围、深度和异常值，并确认验证失败不会留下半成品。
- SQL 代理检查语句类型、作用域注入、绑定参数、读写权限和资源上限。HTTP / WebSocket 代理检查 SSRF、重定向、协议、目标地址及连接中断行为。
- 发布口令、签名、会话 Cookie 和 CSRF 检查密码哈希、比较方式、有效期、作用域、轮换、重放和生产环境 Cookie 属性。不要在日志、异常或 API 响应中泄露凭据。
- AI API Key 应加密静态存储，限定用户或授权所有者范围。检查加密密钥配置缺失、轮换/解密失败和响应中密钥掩码行为。
- D1 记录与 R2 对象的创建、替换、删除要考虑部分失败、重试和孤儿对象。发布快照和版本写入要避免并发覆盖或产生无法读取的状态。
- CORS 应按明确的 Origin 配置验证。不要将本地开发身份、宽松 CORS 或测试密钥带入生产路径。

## 功能缺口如何判定

发现某项能力后，先寻找需求来源，再判断是否缺失。需求来源包括 README 或 docs 的明确承诺、现有 UI/接口展示的用户操作、前端和后端之间已经约定的协议、同一功能的已有测试和迁移兼容要求。把结论区分为：

- **缺陷**：明确承诺的流程不可用、结果错误、数据丢失或权限越界。
- **缺失能力**：用户界面或产品说明让用户可以执行某项操作，但实现链路、错误反馈或持久化环节不存在。
- **风险/不确定**：代码迹象提示潜在问题，但目前没有足够证据证明用户可复现或需求要求此行为。

不要仅因其他产品有某个功能、或个人偏好某种实现，就报告产品缺失。每个缺口都写明依据、复现路径、实际与预期结果、影响范围，以及最小可验证的修复方向。

## 前端与 Three.js 项目约束

审查 Three.js、R3F、SparkJS 或大屏画布变更时，同时遵守工作区根目录 `AGENTS.md`。重点包括：

- 不引入外部 CDN HDR 环境或 Draco 解码器地址。需要 Draco 时使用本地 `public/draco/` 资源。
- CSS `transform: scale(...)` 自适应容器内的 R3F Canvas 使用 `resize={{ offsetSize: true }}`。
- 命令式 GPU 资源须在 `useEffect` 中创建、挂载和配对清理。不要在清理函数中销毁由 `useMemo` 建立的实例。
- 避免将 Drei `<Html>` 放在会触发问题的 Suspense fallback 中。
- 自由画布空白清选与节点 pointer 选择保持事件隔离。
- Windows 局域网 IPv4 地址发现需排除虚拟网卡并优先选实际局域网网段。
- 对交互式前端/3D 改动，构建或测试通过不能替代浏览器实测。检查页面加载和网络请求、控制台与渲染错误、Canvas 实际像素尺寸，并完成核心点击或编辑流程。

## 审查执行与报告

1. 确认仓库目录和目标分支，读取适用的 `AGENTS.md`、项目 README、开发文档及未提交变更。不要仅依赖此前审查留下的结论。
2. 将变更映射到上面的用户流程，查看调用方、共享模块、部署配置和数据迁移，确认所有受影响入口。
3. 优先报告有证据的正确性、安全、数据完整性和用户可达性问题。每项指出具体文件与行、触发条件、后果和建议修复。
4. 按风险从高到低排序。没有发现问题时，明确说明审查范围和未覆盖部分，不虚构问题。
5. 仅当用户要求运行测试或验证实现时执行测试。依据修改范围选择检查，并区分通过的自动化测试与未做的浏览器/部署验证。

前后端的开发与联调方式以两边 README 和当前 `package.json` 脚本为准。后端测试可从 `big-screen-astra-pro-server` 运行 `npm test`。前端脚本包括 `npm test`、`npm run test:unit`、`npm run type-check` 和 `npm run build`。检查脚本是否覆盖所审流程，不把脚本名称本身视为测试充分的证据。
