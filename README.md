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

The default configuration file is `data/swagger-config.json`. If it does not exist, the server creates it with sample services, a randomly generated admin account, and an admin token. On startup, legacy global connection mode, proxy timeout, and test-panel settings are migrated to each service. Legacy `baseUrl` and `apiBaseUrl` values become the first environment in `apiBaseUrls`, and `baseUrl` plus `swaggerJsonPath` becomes a complete `swaggerJsonUrl`. A legacy `swagger-config.json` in the project root is copied to `data/` on first startup when applicable.

Set `SWAGGER_CONFIG` to use a different file:

```powershell
$env:SWAGGER_CONFIG = 'D:\swagger-data\swagger-config.json'
npm start
```

Example:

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
  "adminToken": "replace-with-a-private-token",
  "spes": [
    {
      "id": "orders",
      "name": "Orders API",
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

- `spes`: service list (`specs` is also accepted). Each service needs a unique `id`, a display `name`, and either `swaggerJsonUrl` or an uploaded Swagger JSON file.
- `configPropertyVersion`: configuration schema version, currently `v2.0`. Unversioned and `v1.0` configurations are migrated at startup. The global defaults provide four environments (`dev`, `stg`, `prod`, `local`); each legacy service gets only one `apiBaseUrls` entry containing its previous `apiBaseUrl` under the first environment. Empty entries for the other environments are not generated. Other settings and admin credentials are preserved.
- `allowLogin`: whether admin login is allowed; defaults to `true`. When `false`, admin configuration reads, saves, and Swagger file uploads are rejected. Re-enable it by editing the configuration file manually.
- `lastSavedAt`: the time the configuration file was last saved, automatically written as an ISO 8601 timestamp.
- `apiEnvs`: available environment names, defaulting to `["dev", "stg", "prod", "local"]`. Add, rename, or remove environments in the admin page. Names must be unique regardless of case.
- `apiBaseUrls`: each service's absolute HTTP(S) API addresses keyed by environment name. Use **＋ Add address** to select an environment and enter its address; remove addresses or drag their handles to reorder them independently within each service. Service cards also have drag handles and retain their up/down buttons. Focus a handle and use arrow keys to reorder with the keyboard. Save configuration to apply the order. Addresses can include path prefixes or be empty. The workspace selector shows only environments with configured addresses, in service address order. Selections are remembered locally; if unavailable, the first configured address is selected. Testing is disabled when all addresses are empty. Switching environments updates the displayed and copied address and generated request code, keeps input parameters, and clears the previous response. OpenAPI `servers` and Swagger 2.0 host/basePath values do not override this setting.
- `swaggerJsonUrl`: the complete HTTP(S) URL of the remote Swagger/OpenAPI JSON document. It can include query parameters and use a different server or path from the environment-specific API addresses. The admin page lets you select either URL or file as the active source while retaining the other source. Uploaded documents are stored under `swagger-json/` beside the configuration file; `swaggerJsonSource` selects the active source, while `swaggerJsonFileId` and `swaggerJsonFileName` retain the uploaded file. After a successful config save, old uploaded files no longer referenced by any service are removed automatically.
- `mode`: each service's connection mode, `proxy` or `direct`; defaults to `direct`.
- `proxyTimeoutMs`: per-service upstream proxy timeout in milliseconds, from `1` to `2147483647`; defaults to `15000` for proxied document and API requests.
- `enableTryPanel`: whether to enable API testing for this service; defaults to `true` and is forced to `false` when all environment addresses in `apiBaseUrls` are empty. When disabled, the backend rejects all `/api/aggregator/specs/:id/request` requests for that service.
- `isShowLogo`: whether to show the logo row in the documentation sidebar; defaults to `false`.
- `logoText`: logo text in the documentation sidebar and admin header, and the browser tab title on both pages; defaults to `"Swagger Aggregator"`. The tab title also applies when the logo is hidden. Set it under appearance settings in `/admin`. Accepts 1 to 100 characters on a single line.
- `sidebarMaxWidth`: maximum resizable sidebar width; defaults to `"900px"` and has a minimum of `260px`.
- `styles`: configurable text styles for navigation labels, paths, summaries, tags, parameters, and responses. Colors may be a single CSS color or separate `dark` and `light` values. The admin page provides color pickers, size controls, and a reset-to-default action.
- `logDirectory`: log folder, relative to the configuration file unless absolute; defaults to `./logs`.
- `logRetentionDays`: daily log retention from 1 to 3650 days; defaults to `7`.
- `adminAccount`: admin login account, generated once as `admin` followed by five random digits (including leading zeros). It remains unchanged across restarts. Newly generated accounts are printed to the console after saving. Read or edit it in the configuration file; colons, line breaks, and blank accounts are not accepted.
- `adminToken`: admin password. A random token is generated when the default configuration is created and printed to the console after saving. Existing credentials are not printed again on restart. Setting it to an empty string disables admin authentication.

The `/admin` page requires both account and password when authentication is enabled. Login creates a server session with an HttpOnly, SameSite=Strict cookie, keeping the user signed in across page refreshes for up to 12 hours. Logout, credential changes, and server restarts invalidate sessions. HTTPS, including a reverse proxy sending `X-Forwarded-Proto: https`, enables Secure cookies. Account names and passwords are never written to browser storage; existing Basic authentication for admin API clients remains supported. The page supports form-based and JSON configuration editing. Changes are validated and saved immediately without restarting the server, and the browser synchronizes configuration changes automatically. Authentication reads `adminAccount` and `adminToken` from the configuration file. Both credentials are excluded from configuration API responses and are preserved when saving UI settings.

Add and edit services in the side drawer. Confirm a service to update the list, then select **Save configuration** to persist it. Cancel, Escape, or closing the drawer discards the current service draft. The main list shows service summaries and supports sorting; environment addresses and Swagger JSON uploads are edited inside the drawer.

Unsaved settings, JSON edits, and service drafts trigger a browser confirmation when leaving, refreshing, or closing the admin page. Reloading configuration and logging out also require confirmation before discarding changes.

### Connection modes

- `proxy`: the Node.js server fetches API documents and forwards test requests. The host/container running Node.js must be able to reach upstream services.
- `direct`: the browser connects to upstream services. They must be reachable from the user's browser and allow cross-origin requests.

Both modes read documents from the configured source (a remote URL or an uploaded local file) and use the selected environment in `apiBaseUrls` for test requests. Swagger 2.0 documents are upgraded to OpenAPI 3.0. In proxy mode, API requests are restricted to the configured origins in that service's `apiBaseUrls`; remote documents are fetched only from their configured URL.

Proxied GET/HEAD API responses retain upstream cache headers and validators such as `ETag`, allowing the browser to revalidate cached responses with `If-None-Match` and reuse the body after a `304`. Cache entries vary by Authorization. Configuration, document fetches, and API writes remain `no-store`.

The test panel supports `text/event-stream` (SSE) in direct and proxy modes, including POST requests with bodies and tokens. Raw events appear incrementally and can be stopped, copied, downloaded, or expanded to view all received content; long streams preview the latest content. Received content is preserved after stopping, timeouts, or disconnections. SSE times out after 30 seconds without data in the browser; the proxy uses the service's `proxyTimeoutMs` as its inactivity timeout. Data and heartbeats reset these timers, so active streams are not cut off based on their total duration.

Tokens, custom headers, and request parameters are stored in the current browser, scoped by service and document (shared across that service's API environments). Service settings supports adding and removing Header key/value pairs. Saved custom headers apply to test requests in both connection modes and all language examples, not Swagger JSON downloads. Names are case-insensitive; custom values override matching token and operation headers. Multipart requests always generate their own Content-Type boundary. Browser-controlled headers such as Cookie and Host cannot be customized; direct mode also requires the API server's CORS policy to allow the headers. Clear all caches in service settings to remove these locally stored credentials and headers.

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

BuildKit caches dependencies across builds: installation runs once, then the frontend build and production dependency pruning share that result. The runtime image does not run a second `npm ci`. Source-only changes and image tag changes reuse the dependency layer; changes to either package manifest or the lockfile reinstall dependencies using the persistent npm download cache where possible. Caches belong to the Docker builder and can be reused across image versions; another machine or a builder cache cleanup requires preparing them again. Host `node_modules` stays excluded to avoid native dependency incompatibilities between Windows/macOS and Alpine. `--no-cache` bypasses image layers but does not clear the npm download cache.

BuildKit mounts the source read-only into the build container. The UI compiles into `/out/ui/dist`; the server runs JavaScript directly, so its `server` and `shared` files are syntax-checked and collected into `/out`. The runtime image copies only `/out`, production dependencies, and the package manifests needed to run them, without UI sources or build tools. The Docker builder manages the npm cache mount without exposing the host's `/root/.npm`.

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
