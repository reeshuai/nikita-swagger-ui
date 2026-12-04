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

The server hosts the UI, admin API, and upstream proxy on the same port.

## Configuration

The default configuration file is `data/swagger-config.json`. If it does not exist, the server creates it with sample services, a randomly generated admin account, and an admin token. On startup, existing files without an account receive one. Legacy service `baseUrl` values become `apiBaseUrl`, and `baseUrl` plus `swaggerJsonPath` becomes a complete `swaggerJsonUrl`; an existing `apiBaseUrl` override is preserved. Other supported settings and login credentials are preserved. A legacy `swagger-config.json` in the project root is copied to `data/` on first startup when applicable.

Set `SWAGGER_CONFIG` to use a different file:

```powershell
$env:SWAGGER_CONFIG = 'D:\swagger-data\swagger-config.json'
npm start
```

Example:

```json
{
  "mode": "proxy",
  "isShowLogo": false,
  "sidebarMaxWidth": "600px",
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
- `spes`: service list (`specs` is also accepted). Each service needs a unique `id`, a display `name`, an `apiBaseUrl`, and a `swaggerJsonUrl`.
- `apiBaseUrl`: the absolute HTTP(S) server address used for API test requests, including any path prefix. For example, `https://api.example.com/gateway` with an operation at `/orders` sends requests to `/gateway/orders`. Queries, credentials, and fragments are not allowed. OpenAPI `servers` and Swagger 2.0 host/basePath values do not override this setting.
- `swaggerJsonUrl`: the complete HTTP(S) URL of the Swagger/OpenAPI JSON document. It can include query parameters and use a different server or path from `apiBaseUrl`. It is fetched directly without appending or prefixing another address; credentials and fragments are not allowed.
- `isShowLogo`: whether to show the logo row in the documentation sidebar; defaults to `false`.
- `sidebarMaxWidth`: maximum resizable sidebar width; defaults to `"600px"` and has a minimum of `260px`.
- `styles`: configurable text styles for navigation labels, paths, summaries, tags, parameters, and responses. Colors may be a single CSS color or separate `dark` and `light` values. The admin page provides color pickers, size controls, and a reset-to-default action.
- `logDirectory`: log folder, relative to the configuration file unless absolute; defaults to `./logs`.
- `logRetentionDays`: daily log retention from 1 to 3650 days; defaults to `7`.
- `adminAccount`: admin login account, generated once as `admin` followed by five random digits (including leading zeros). It remains unchanged across restarts. Read or edit it in the configuration file; colons, line breaks, and blank accounts are not accepted.
- `adminToken`: admin password. A random token is generated when the default configuration is created. Setting it to an empty string disables admin authentication.

The `/admin` page requires both account and password when authentication is enabled. It supports both form-based and JSON configuration editing. Changes are validated and saved immediately without restarting the server. The browser synchronizes configuration changes automatically. `ADMIN_TOKEN`, when non-empty, overrides the password in the configuration file; the account still comes from `adminAccount`. Both credentials are excluded from configuration API responses and are preserved when saving UI settings. The login credentials stay in page memory and are cleared on logout or reload.

### Connection modes

- `proxy`: the Node.js server fetches API documents and forwards test requests. The host/container running Node.js must be able to reach upstream services.
- `direct`: the browser connects to upstream services. They must be reachable from the user's browser and allow cross-origin requests.

Both modes read documents from `swaggerJsonUrl` and use `apiBaseUrl` for test requests. Swagger 2.0 documents are upgraded to OpenAPI 3.0. In proxy mode, API requests are restricted to the origin of that service's `apiBaseUrl`; the document server is accessed only through the configured document URL.

Tokens and request parameters are stored in the current browser, scoped by service and document.

### Environment variables

| Variable | Default | Description |
| --- | --- | --- |
| `PORT` | `3000` | HTTP listening port |
| `HOST` | `0.0.0.0` | Listening address |
| `SWAGGER_CONFIG` | `data/swagger-config.json` | Configuration file path |
| `ADMIN_TOKEN` | empty | Optional admin-token override |
| `PROXY_TIMEOUT_MS` | `15000` | Upstream proxy timeout in milliseconds |

## Docker

Docker Compose persists configuration and logs in a named volume:

```bash
docker compose up -d --build
```

The service is available at `http://localhost:3000/` and `http://localhost:3000/admin`. Removing the volume with `docker compose down -v` also removes its persisted configuration and logs.

To run the image with a host data directory:

```bash
docker build -t nikita-swagger-aggregator .
docker run -d --name swagger-ui -p 3000:3000 \
  -v /absolute/path/swagger-data:/data \
  -e ADMIN_TOKEN=replace-with-a-private-token \
  nikita-swagger-aggregator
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
