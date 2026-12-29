# Nikita Swagger 聚合器

[English](README.md)

基于 React 和 Node.js 的自托管 Swagger / OpenAPI 文档聚合器。可集中配置多个 API 文档源、切换服务、查看和调试接口、导出文档，并通过 `/admin` 管理配置。

## 环境要求

- Node.js 22.13 或更新版本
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

在 Linux、macOS 或 Git Bash 中，可运行 `bash build.sh`，脚本会自动进入项目目录、按锁定版本安装依赖并构建前端。构建完成后执行 `npm start` 启动服务。

Node.js 会在同一个端口提供前端、管理 API 和上游代理服务。

## 配置

默认配置文件为 `data/swagger-config.json`。文件不存在时，服务会创建包含示例服务的配置，并生成随机管理账号和口令。启动时会把旧配置中的全局连接模式、代理超时和测试面板设置迁移到各服务；旧服务的 `baseUrl`、`apiBaseUrl` 会迁移为第一个环境对应的 `apiBaseUrls` 地址，旧的 `baseUrl + swaggerJsonPath` 会拼接为完整的 `swaggerJsonUrl`。符合条件时，首次启动会将项目根目录中的旧版 `swagger-config.json` 复制到 `data/`。

可以通过 `SWAGGER_CONFIG` 指定其他配置文件：

```powershell
$env:SWAGGER_CONFIG = 'D:\swagger-data\swagger-config.json'
npm start
```

配置示例：

```json
{
  "configPropertyVersion": "v2.0",
  "apiEnvs": ["dev", "stg", "prod", "local"],
  "allowLogin": true,
  "lastSavedAt": "2026-12-08T02:06:08.499Z",
  "isShowLogo": false,
  "logoText": "Swagger Aggregator",
  "sidebarMaxWidth": "900px",
  "logDirectory": "./logs",
  "logRetentionDays": 7,
  "adminAccount": "admin12345",
  "adminToken": "请替换为私有口令",
  "spes": [
    {
      "id": "orders",
      "name": "订单 API",
      "apiBaseUrls": {
        "dev": "https://dev-api.example.com/gateway",
        "stg": "https://stg-api.example.com/gateway",
        "prod": "https://api.example.com/gateway",
        "local": "http://localhost:8080"
      },
      "swaggerJsonUrl": "https://docs.example.com/swagger/v1/swagger.json",
      "mode": "direct",
      "proxyTimeoutMs": 15000,
      "enableTryPanel": true
    }
  ]
}
```

- `spes`：服务列表，也接受 `specs` 作为别名。每个服务需要唯一的 `id`、显示名称 `name`，并填写 `swaggerJsonUrl` 或上传 Swagger JSON 文件。
- `configPropertyVersion`：配置结构版本，当前为 `v2.0`。启动时自动升级未标版本及 `v1.0` 配置。全局默认提供 `dev`、`stg`、`prod`、`local` 四个环境；每个旧服务仅将原 `apiBaseUrl` 迁移为第一个环境的一条 `apiBaseUrls` 地址，不为其他环境生成空地址配置。其他设置和管理凭据保留。
- `allowLogin`：是否允许管理页登录，默认 `true`。设为 `false` 后，管理配置读取、保存和 Swagger 文件上传都会被拒绝；需要手动修改配置文件再重新启用。
- `lastSavedAt`：配置文件最近一次保存时间，由服务自动写入 ISO 8601 时间戳，不需要手动维护。
- `apiEnvs`：全局可选环境名称数组，默认 `["dev", "stg", "prod", "local"]`。管理页支持添加、重命名和删除，不提供排序。环境名不区分大小写判重。
- `apiBaseUrls`：每个服务按环境名配置的绝对 HTTP(S) 接口请求地址，可包含路径前缀。通过“＋添加地址”选择环境并填写地址，每个服务的地址可通过手柄独立拖动排序或移除；服务卡片同样支持手柄拖动排序，并保留上移、下移按钮。聚焦拖动手柄后也可按方向键排序，保存配置后生效。顶部环境下拉框只显示已填写地址的环境，顺序跟随该服务的地址排序；记住用户选择，所选环境不可用时使用第一个已填写地址的环境。地址可以留空，全部为空时不可开启测试面板。切换环境会同步更新顶部地址、复制内容和请求代码，保留输入参数并清空旧响应。OpenAPI 的 `servers` 和 Swagger 2.0 的 host/basePath 均不会覆盖此配置。
- `swaggerJsonUrl`：远程 Swagger / OpenAPI JSON 文档的完整 HTTP(S) 地址，可带查询参数，也可与各环境的接口请求地址使用不同的服务器或路径。管理页可在 URL 和文件来源间单选切换，但会保留另一来源内容；上传文件保存在配置文件旁的 `swagger-json/` 目录，配置使用 `swaggerJsonSource` 指定当前来源，并保留 `swaggerJsonFileId` 和 `swaggerJsonFileName`。成功保存配置后，会自动删除不再被服务引用的旧上传文件。
- `mode`：每个服务的连接模式，可选 `proxy` 或 `direct`，默认 `direct`。
- `proxyTimeoutMs`：该服务的代理请求超时时间，单位毫秒，支持 `1` 到 `2147483647` 的整数，默认 `15000`，用于代理模式的文档读取和接口请求。
- `enableTryPanel`：是否启用该服务的测试面板，默认 `true`；所有环境的接口请求地址均为空时强制为 `false`。关闭后后端拒绝该服务所有 `/api/aggregator/specs/:id/request` 请求。
- `isShowLogo`：是否显示文档侧栏中的 Logo 行，默认 `false`。
- `logoText`：文档侧栏、管理页顶部的 Logo 文字，以及两个页面的浏览器标签页标题；隐藏 Logo 时也会应用标签页标题。默认 `"Swagger Aggregator"`，可在 `/admin` 的“界面设置”中修改。支持 1 到 100 个字符，不允许空白内容或换行。
- `sidebarMaxWidth`：可拖动侧栏的最大宽度，默认 `"900px"`，最小为 `260px`。
- `styles`：导航标签、路径、摘要、Tag、参数和响应等界面文字样式。颜色支持单个 CSS 色值，也支持分别设置 `dark` 和 `light` 主题颜色。管理页提供颜色选择器、字号设置和恢复默认值操作。
- `logDirectory`：日志目录；相对路径以配置文件所在目录为基准，默认 `./logs`。
- `logRetentionDays`：按天保留日志的天数，支持 `1` 到 `3650`，默认 `7`。
- `adminAccount`：管理登录账号，默认一次性生成 `admin` 加五位随机数字（允许前导零），重启后保持不变。新生成的账号会在成功保存后输出到控制台。可在配置文件中查看或修改；不允许空白账号、冒号或换行符。
- `adminToken`：管理口令。创建默认配置时会生成随机口令，成功保存后输出到控制台；重启时不会重复输出已有凭据。设为空字符串可关闭管理认证。

开启认证时，`/admin` 需要同时输入管理账号和口令。登录成功后使用后端会话和 HttpOnly、SameSite=Strict Cookie，刷新页面会保持登录；会话有效期为 12 小时，退出登录、修改管理凭据或服务重启后需要重新登录。HTTPS（含代理传入 `X-Forwarded-Proto: https`）会设置 Secure Cookie。账号和口令不写入浏览器本地存储；兼容管理接口原有的 Basic 认证调用。管理页支持表单和 JSON 两种配置编辑方式，保存前会校验配置，成功后立即写入文件并生效，无需重启服务；浏览器中的配置也会自动同步。认证统一读取配置文件中的 `adminAccount` 和 `adminToken`。配置接口不会返回账号和口令，管理页保存其他设置时会保留它们。

服务新增和编辑通过侧边抽屉进行。点击“确认服务”将修改应用到列表，再点击“保存配置”持久保存。取消、按 Escape 或关闭抽屉会丢弃当前服务草稿。主列表展示服务概览并支持排序，环境地址和 Swagger JSON 上传在抽屉内编辑。

存在未保存的配置、JSON 或服务草稿时，离开、刷新或关闭管理页会弹出浏览器确认；重新加载配置和退出登录也会先确认，避免丢失修改。

### 连接模式

- `proxy`：由 Node.js 服务获取 API 文档并转发调试请求。运行 Node.js 的主机或容器必须能够访问上游服务。
- `direct`：由用户浏览器直接访问上游服务；上游地址必须能从浏览器访问，并允许跨域请求。

两种模式均通过配置的文档来源读取文档（远程地址或已上传的本地文件），通过 `apiBaseUrls` 中当前所选环境的地址发送接口调试请求。Swagger 2.0 文档会升级为 OpenAPI 3.0。代理模式的接口请求只允许访问该服务 `apiBaseUrls` 配置的源站；远程文档服务器仅通过配置的文档地址读取。

代理模式的 GET/HEAD 接口响应保留上游缓存策略和 `ETag` 等校验头，浏览器可自动携带 `If-None-Match` 校验缓存，并在上游返回 `304` 后复用响应正文。缓存按 Authorization 区分。配置接口、文档读取及接口写入请求仍使用 `no-store`。

测试面板支持直连和代理模式下的 `text/event-stream`（SSE），包括带请求体和 Token 的 POST 请求。响应逐段显示原始事件内容，可主动停止，并复制、下载或展开查看已接收的完整内容；长响应在面板中预览最新内容。停止、超时或断流会保留已收到的内容。SSE 的浏览器超时为连续 30 秒无数据，代理层使用服务的 `proxyTimeoutMs` 作为无数据超时；数据和心跳都会重新计时，不会仅因连接总时长超限而中断。

Token、自定义 Header 和调试参数保存在当前浏览器中，按服务和文档隔离，同一服务的不同 API 环境共用。服务设置支持增删 Header 键值对，保存后应用于直连、代理测试请求和各语言代码示例，不会发送给 Swagger JSON 文档地址。名称不区分大小写，自定义值覆盖同名 Token 和接口参数请求头；文件上传的 Content-Type 边界始终由运行环境生成。Cookie、Host 等浏览器控制的请求头不能自定义，直连模式还需要接口服务器的 CORS 策略允许这些请求头。服务设置中的“清除全部缓存”可一并移除本地凭据和 Header。

### 环境变量

| 变量 | 默认值 | 说明 |
| --- | --- | --- |
| `PORT` | `3000` | HTTP 监听端口 |
| `HOST` | `0.0.0.0` | 监听地址 |
| `SWAGGER_CONFIG` | `data/swagger-config.json` | 配置文件路径 |

## Docker

镜像构建与部署分开执行。安装 Docker 和 Compose 插件后，先构建指定版本的镜像，再部署：

```bash
bash docker_build.sh 1.0.0
bash docker_deploy.sh 1.0.0
```

`docker_build.sh` 只执行 `docker build`，由 Dockerfile 在镜像内安装依赖并构建前端。版本号后可追加 Docker 构建参数，例如 `bash docker_build.sh 1.0.1 --no-cache`。构建不会启动或更新容器。

构建使用 BuildKit 缓存：依赖仅安装一次，前端构建与生产依赖裁剪共用该安装结果，运行镜像不再执行第二次 `npm ci`。只修改源码或镜像版本号时会复用依赖层；修改 `package.json`、`ui/package.json` 或锁文件时重新安装，并优先使用持久化的 npm 下载缓存。同一个 Docker builder 上的缓存可跨版本复用，清理 builder 缓存或换构建机器后需要重新准备。宿主机 `node_modules` 仍从构建上下文中排除，避免 Windows/macOS 与 Alpine 的原生依赖不兼容。`--no-cache` 跳过镜像层缓存，但不会清除 npm 下载缓存。

源码通过 BuildKit 只读挂载到构建容器，UI 编译后输出到 `/out/ui/dist`。服务端为直接运行的 JavaScript，无需编译；构建时检查 `server`、`shared` 的 JavaScript 语法后收集到 `/out`。最终运行镜像只复制 `/out`、生产依赖和运行所需的包清单，不包含 UI 源码或构建工具。缓存挂载由 Docker builder 管理，无需把宿主机 `/root/.npm` 暴露给容器。

`docker_deploy.sh` 使用本地已有镜像，不执行构建或拉取。脚本会创建 `./data`，将目录及其内容的所有者设置为容器中的 `node` 用户（UID/GID 1000），启动服务并显示容器状态。部署前需要先构建或拉取对应镜像。后续部署或回滚到已有版本时，只需执行部署脚本，配置和日志会保留。

两个脚本的默认镜像名称为 `nikita-swagger-ui`，默认版本为 `latest`。可通过 `IMAGE_NAME` 指定镜像仓库，通过 `IMAGE_TAG` 指定默认版本；命令行版本参数优先：

```bash
IMAGE_NAME=registry.example.com/team/swagger-ui bash docker_build.sh 1.0.0
docker push registry.example.com/team/swagger-ui:1.0.0
# 在部署服务器上执行：
docker pull registry.example.com/team/swagger-ui:1.0.0
IMAGE_NAME=registry.example.com/team/swagger-ui bash docker_deploy.sh 1.0.0
```

Compose 将项目中的 `./data` 挂载到容器的 `/data`。配置保存在 `./data/swagger-config.json`，日志默认保存在 `./data/logs`。首次创建时，生成的 `adminAccount` 和 `adminToken` 会输出到标准输出，可通过 `docker compose logs swagger-ui` 查看，也可直接查看配置文件；重启时不会重复输出已有凭据。访问 `http://localhost:3000/` 和 `http://localhost:3000/admin`；可通过 `PORT` 修改宿主机端口。执行 `docker compose down` 会停止服务，宿主机中的数据目录会保留。

Compose 通过 `IMAGE_NAME` 和 `IMAGE_TAG` 引用镜像，不再包含构建配置。如果已经准备好数据目录权限，也可以直接执行 `IMAGE_TAG=1.0.0 docker compose up -d --no-build --pull never`。

也可以使用宿主机目录运行镜像：

```bash
bash docker_build.sh 1.0.0
docker run -d --name swagger-ui -p 3000:3000 \
  -v /absolute/path/swagger-data:/data \
  nikita-swagger-ui:1.0.0
```

镜像以非 root 用户 `node`（UID 1000）运行，挂载的目录和文件需要允许该用户写入。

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
- `tests/`：服务端、配置、文档和浏览器测试。

## 许可

详见 [LICENSE](LICENSE)。
