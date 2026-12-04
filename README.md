# Nikita Swagger Aggregator

[简体中文](README-CN.md)

A self-hosted Swagger/OpenAPI documentation aggregator built with React and Node.js. Configure multiple API documentation sources in one place, switch between services, inspect and test operations, export documentation, and manage settings from `/admin`.

## Requirements

- Node.js 22.13 or later
- npm

## Run locally

```bash
npm ci
npm run dev
```

Open `http://localhost:3000/` for API documentation and `http://localhost:3000/admin` for configuration.

For production, build the frontend and start the Node.js server:

```bash
npm ci
npm run build
npm start
```

On Linux, macOS, or Git Bash, `bash build.sh` installs locked dependencies and builds the frontend from any working directory. Start the server afterward with `npm start`.

The server hosts the UI, admin API, and upstream proxy on the same port.

## Configuration

The default configuration file is `data/swagger-config.json`. If it does not exist, the server creates it with sample services, a randomly generated admin account, and an admin token. On startup, existing files without an account receive one, and a missing `proxyTimeoutMs` is saved as `15000`. Legacy service `baseUrl` values become `apiBaseUrl`, and `baseUrl` plus `swaggerJsonPath` becomes a complete `swaggerJsonUrl`; an existing `apiBaseUrl` override is preserved. Other supported settings and login credentials are preserved. A legacy `swagger-config.json` in the project root is copied to `data/` on first startup when applicable.

Set `SWAGGER_CONFIG` to use a different file:

```powershell
$env:SWAGGER_CONFIG = 'D:\swagger-data\swagger-config.json'
npm start
```

Example:

```json
{
  "mode": "proxy",
  "proxyTimeoutMs": 15000,
  "isShowLogo": false,
  "logoText": "Swagger Aggregator",
  "enableTryPanel": false,
  "sidebarMaxWidth": "900px",
  "logDirectory": "./logs",
  "logRetentionDays": 7,
  "adminAccount": "admin12345",
  "adminToken": "replace-with-a-private-token",
  "spes": [
    {
      "id": "orders",
      "name": "Orders API",
      "apiBaseUrl": "https://api.example.com/gateway",
      "swaggerJsonUrl": "https://docs.example.com/swagger/v1/swagger.json"
    }
  ]
}
```

- `mode`: `proxy` or `direct`; defaults to `proxy`.
- `proxyTimeoutMs`: total upstream proxy request timeout in milliseconds, from `1` to `2147483647`; defaults to `15000`. Applies to document and API requests in proxy mode. Changes in the configuration file or admin page take effect on the next request without a restart.
- `spes`: service list (`specs` is also accepted). Each service needs a unique `id`, a display `name`, an `apiBaseUrl`, and a `swaggerJsonUrl`.
- `apiBaseUrl`: the absolute HTTP(S) server address used for API test requests, including any path prefix. For example, `https://api.example.com/gateway` with an operation at `/orders` sends requests to `/gateway/orders`. Queries, credentials, and fragments are not allowed. OpenAPI `servers` and Swagger 2.0 host/basePath values do not override this setting.
- `swaggerJsonUrl`: the complete HTTP(S) URL of the Swagger/OpenAPI JSON document. It can include query parameters and use a different server or path from `apiBaseUrl`. It is fetched directly without appending or prefixing another address; credentials and fragments are not allowed.
- `isShowLogo`: whether to show the logo row in the documentation sidebar; defaults to `false`.
- `logoText`: logo text in the documentation sidebar and admin header, and the browser tab title on both pages; defaults to `"Swagger Aggregator"`. The tab title also applies when the logo is hidden. Set it under appearance settings in `/admin`. Accepts 1 to 100 characters on a single line.
- `enableTryPanel`: enables API testing; defaults to `false`, including when omitted in existing configurations. Enable it under appearance settings in `/admin`. When disabled, the test panel and its toggle are removed, and the backend returns `403` for all `/api/aggregator/specs/:id/request` proxy calls. Document loading remains available. Collapsing an enabled panel only changes the layout and does not disable the proxy. Saved changes take effect without restarting.
- `sidebarMaxWidth`: maximum resizable sidebar width; defaults to `"900px"` and has a minimum of `260px`.
- `styles`: configurable text styles for navigation labels, paths, summaries, tags, parameters, and responses. Colors may be a single CSS color or separate `dark` and `light` values. The admin page provides color pickers, size controls, and a reset-to-default action.
- `logDirectory`: log folder, relative to the configuration file unless absolute; defaults to `./logs`.
- `logRetentionDays`: daily log retention from 1 to 3650 days; defaults to `7`.
- `adminAccount`: admin login account, generated once as `admin` followed by five random digits (including leading zeros). It remains unchanged across restarts. Newly generated accounts are printed to the console after saving. Read or edit it in the configuration file; colons, line breaks, and blank accounts are not accepted.
- `adminToken`: admin password. A random token is generated when the default configuration is created and printed to the console after saving. Existing credentials are not printed again on restart. Setting it to an empty string disables admin authentication.

The `/admin` page requires both account and password when authentication is enabled. It supports both form-based and JSON configuration editing. Changes are validated and saved immediately without restarting the server. The browser synchronizes configuration changes automatically. Authentication reads `adminAccount` and `adminToken` from the configuration file. Both credentials are excluded from configuration API responses and are preserved when saving UI settings. The login credentials stay in page memory and are cleared on logout or reload.

### Connection modes

- `proxy`: the Node.js server fetches API documents and forwards test requests. The host/container running Node.js must be able to reach upstream services.
- `direct`: the browser connects to upstream services. They must be reachable from the user's browser and allow cross-origin requests.

Both modes read documents from `swaggerJsonUrl` and use `apiBaseUrl` for test requests. Swagger 2.0 documents are upgraded to OpenAPI 3.0. In proxy mode, API requests are restricted to the origin of that service's `apiBaseUrl`; the document server is accessed only through the configured document URL.

Proxied GET/HEAD API responses retain upstream cache headers and validators such as `ETag`, allowing the browser to revalidate cached responses with `If-None-Match` and reuse the body after a `304`. Cache entries vary by Authorization. Configuration, document fetches, and API writes remain `no-store`.

Tokens and request parameters are stored in the current browser, scoped by service and document.

### Environment variables

| Variable | Default | Description |
| --- | --- | --- |
| `PORT` | `3000` | HTTP listening port |
| `HOST` | `0.0.0.0` | Listening address |
| `SWAGGER_CONFIG` | `data/swagger-config.json` | Configuration file path |

## Docker

Image builds and deployment are separate. With Docker and the Compose plugin installed, build a versioned image, then deploy it:

```bash
bash docker_build.sh 1.0.0
bash docker_deploy.sh 1.0.0
```

`docker_build.sh` runs `docker build`; the Dockerfile installs dependencies and builds the frontend inside the image. It accepts additional Docker build options after the version, such as `bash docker_build.sh 1.0.1 --no-cache`. It does not start or update containers.

`docker_deploy.sh` uses an existing local image without building or pulling it. It creates `./data`, assigns its contents to the container's `node` user (UID/GID 1000), starts the service, and displays container status. Build or pull the selected image before deploying. Re-run only the deployment script to deploy or roll back to an existing version while preserving configuration and logs.

Both scripts default to image name `nikita-swagger-ui` and tag `latest`. Set `IMAGE_NAME` to use another image repository, and `IMAGE_TAG` to set a default version; a version argument takes precedence:

```bash
IMAGE_NAME=registry.example.com/team/swagger-ui bash docker_build.sh 1.0.0
docker push registry.example.com/team/swagger-ui:1.0.0
# On the deployment host:
docker pull registry.example.com/team/swagger-ui:1.0.0
IMAGE_NAME=registry.example.com/team/swagger-ui bash docker_deploy.sh 1.0.0
```

Compose mounts the project's `./data` directory at `/data`. Configuration is stored at `./data/swagger-config.json`, and logs default to `./data/logs`. On first creation, the generated `adminAccount` and `adminToken` are printed to standard output; view them with `docker compose logs swagger-ui` or read the configuration file. Existing credentials are not printed again on restart. The service is available at `http://localhost:3000/` and `http://localhost:3000/admin`; set `PORT` to change the host port. `docker compose down` stops the service and retains this host directory.

Compose references the image using `IMAGE_NAME` and `IMAGE_TAG` and contains no build instructions. If directory permissions are already prepared, deploy directly with `IMAGE_TAG=1.0.0 docker compose up -d --no-build --pull never`.

To run the image with a host data directory:

```bash
bash docker_build.sh 1.0.0
docker run -d --name swagger-ui -p 3000:3000 \
  -v /absolute/path/swagger-data:/data \
  nikita-swagger-ui:1.0.0
```

The image runs as the non-root `node` user (UID 1000), so mounted files and directories must be writable by that user.

## Development and tests

```bash
npm test
npm run lint
npm run build
npx playwright install chromium
npm run test:e2e
```

Project layout:

- `server/`: HTTP server, configuration persistence, logging, and proxy.
- `shared/`: configuration validation shared by the server and UI.
- `ui/`: API documentation and admin frontend.
- `tests/`: server, configuration, document, and browser tests.

## License

See [LICENSE](LICENSE).
