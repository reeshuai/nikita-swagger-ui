# Nikita Swagger 聚合器

[English](README.md)

基于 React 和 Node.js 的自托管 Swagger / OpenAPI 文档聚合器。可集中配置多个 API 文档源、切换服务、查看和调试接口、导出文档，并通过 `/admin` 管理配置。

## 环境要求

- Node.js 22 或更新版本
- npm

## 本地运行

```bash
npm ci
npm run dev
```

接口文档地址：`http://localhost:3000/`；配置管理地址：`http://localhost:3000/admin`。

生产环境先构建前端，再启动 Node.js 服务：

```bash
npm ci
npm run build
npm start
```

Node.js 会在同一个端口提供前端、管理 API 和上游代理服务。

## 配置

默认配置文件为 `data/swagger-config.json`。文件不存在时，服务会创建包含示例服务的配置，并生成随机管理口令；已有配置不会被覆盖。符合条件时，首次启动会将项目根目录中的旧版 `swagger-config.json` 复制到 `data/`。

可以通过 `SWAGGER_CONFIG` 指定其他配置文件：

```powershell
$env:SWAGGER_CONFIG = 'D:\swagger-data\swagger-config.json'
npm start
```

配置示例：

```json
{
  "mode": "proxy",
  "isShowLogo": false,
  "sidebarMaxWidth": "600px",
  "logDirectory": "./logs",
  "logRetentionDays": 7,
  "adminToken": "请替换为私有口令",
  "spes": [
    {
      "id": "orders",
      "name": "订单 API",
      "baseUrl": "https://api.example.com/gateway",
      "swaggerJsonPath": "/swagger/v1/swagger.json"
    }
  ]
}
```

- `mode`：连接模式，可选 `proxy` 或 `direct`，默认 `proxy`。
- `spes`：服务列表，也接受 `specs` 作为别名。每个服务需要唯一的 `id`、显示名称 `name`、绝对 HTTP(S) 地址 `baseUrl` 和 `swaggerJsonPath`。文档路径会拼接到基础地址之后，并保留基础地址中的路径前缀；文档路径可带查询参数。
- `apiBaseUrl`：可选的单服务请求地址覆盖值。当 OpenAPI 文档中的 `servers` 地址无法从浏览器或服务端访问时可使用。配置文件支持此字段，但管理页的标准服务表单不显示它。
- `isShowLogo`：是否显示文档侧栏中的 Logo 行，默认 `false`。
- `sidebarMaxWidth`：可拖动侧栏的最大宽度，默认 `"600px"`，最小为 `260px`。
- `styles`：导航标签、路径、摘要、Tag、参数和响应等界面文字样式。颜色支持单个 CSS 色值，也支持分别设置 `dark` 和 `light` 主题颜色。管理页提供颜色选择器、字号设置和恢复默认值操作。
- `logDirectory`：日志目录；相对路径以配置文件所在目录为基准，默认 `./logs`。
- `logRetentionDays`：按天保留日志的天数，支持 `1` 到 `3650`，默认 `7`。
- `adminToken`：管理口令。创建默认配置时会生成随机口令；设为空字符串可关闭管理认证。

`/admin` 支持表单和 JSON 两种配置编辑方式。保存前会校验配置，成功后立即写入文件并生效，无需重启服务；浏览器中的配置也会自动同步。非空环境变量 `ADMIN_TOKEN` 优先于配置文件口令。公开配置接口不会返回管理口令。

### 连接模式

- `proxy`：由 Node.js 服务获取 API 文档并转发调试请求。运行 Node.js 的主机或容器必须能够访问上游服务。
- `direct`：由用户浏览器直接访问上游服务；上游地址必须能从浏览器访问，并允许跨域请求。

请求基础地址按 `apiBaseUrl`、当前 OpenAPI `servers` 地址、配置中的 `baseUrl` 顺序确定。Swagger 2.0 文档会升级为 OpenAPI 3.0。代理模式只允许访问该服务配置过的来源地址。

Token 和调试参数保存在当前浏览器中，并按服务和文档隔离。

### 环境变量

| 变量 | 默认值 | 说明 |
| --- | --- | --- |
| `PORT` | `3000` | HTTP 监听端口 |
| `HOST` | `0.0.0.0` | 监听地址 |
| `SWAGGER_CONFIG` | `data/swagger-config.json` | 配置文件路径 |
| `ADMIN_TOKEN` | 空 | 可选的管理口令覆盖值 |
| `PROXY_TIMEOUT_MS` | `15000` | 上游代理超时时间，单位毫秒 |

## Docker

Docker Compose 使用命名卷持久化配置和日志：

```bash
docker compose up -d --build
```

访问 `http://localhost:3000/` 和 `http://localhost:3000/admin`。执行 `docker compose down -v` 会同时删除持久化的配置和日志。

也可以使用宿主机目录运行镜像：

```bash
docker build -t nikita-swagger-aggregator .
docker run -d --name swagger-ui -p 3000:3000 \
  -v /absolute/path/swagger-data:/data \
  -e ADMIN_TOKEN=请替换为私有口令 \
  nikita-swagger-aggregator
```

镜像以非 root 用户 `node`（UID 1000）运行，挂载的目录和文件需要允许该用户写入。主服务 Docker 镜像不包含独立的 `website/` 项目。

## 独立官网

`website/` 是单独的 Vite 工程，包含项目首页、文档页和嵌入式 UI 演示。它不是 API 聚合服务运行或部署所必需的内容，也不会打入主服务 Docker 镜像。保留其源码和演示资源，可独立开发和构建官网。

```bash
cd website
npm ci
npm run dev
```

使用 `npm run build` 构建官网。要用当前 UI 源码更新嵌入式演示，在 `website/` 目录执行 `npm run build:ui`；该命令会构建 `ui/` 并同步生成的演示资源。

## 开发与测试

```bash
npm test
npm run lint
npm run build
npx playwright install chromium
npm run test:e2e
```

项目目录：

- `server/`：HTTP 服务、配置持久化、日志和代理。
- `shared/`：供服务端与前端共用的配置校验。
- `ui/`：接口文档和管理前端。
- `website/`：可选的独立项目官网。
- `tests/`：服务端、配置、文档和浏览器测试。

## 许可

详见 [LICENSE](LICENSE)。
