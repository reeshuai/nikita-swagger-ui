# Nikita Swagger Aggregator

[简体中文](README-CN.md)

A self-hosted Swagger/OpenAPI documentation aggregator built with React and Node.js. Configure multiple API documentation sources in one place, switch between services, inspect and test operations, export documentation, and manage settings from `/admin`.

## Requirements

- Node.js 22 or later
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

The default configuration file is `data/swagger-config.json`. If it does not exist, the server creates it with sample services and a randomly generated admin token. Existing configuration is preserved. A legacy `swagger-config.json` in the project root is copied to `data/` on first startup when applicable.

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
  "adminToken": "replace-with-a-private-token",
  "spes": [
    {
      "id": "orders",
      "name": "Orders API",
      "baseUrl": "https://api.example.com/gateway",
      "swaggerJsonPath": "/swagger/v1/swagger.json"
    }
  ]
}
```

- `mode`: `proxy` or `direct`; defaults to `proxy`.
- `spes`: service list (`specs` is also accepted). Each service needs a unique `id`, a display `name`, an absolute HTTP(S) `baseUrl`, and a `swaggerJsonPath`. The Swagger path is appended to the base URL, including any path prefix. Query parameters are allowed on the Swagger path.
- `apiBaseUrl`: optional per-service request URL override for APIs whose OpenAPI `servers` address is not reachable from the browser or server. It is accepted in configuration even though it is not part of the standard service form.
- `isShowLogo`: whether to show the logo row in the documentation sidebar; defaults to `false`.
- `sidebarMaxWidth`: maximum resizable sidebar width; defaults to `"600px"` and has a minimum of `260px`.
- `styles`: configurable text styles for navigation labels, paths, summaries, tags, parameters, and responses. Colors may be a single CSS color or separate `dark` and `light` values. The admin page provides color pickers, size controls, and a reset-to-default action.
- `logDirectory`: log folder, relative to the configuration file unless absolute; defaults to `./logs`.
- `logRetentionDays`: daily log retention from 1 to 3650 days; defaults to `7`.
- `adminToken`: admin password. A random token is generated when the default configuration is created. Setting it to an empty string disables admin authentication.

The `/admin` page supports both form-based and JSON configuration editing. Changes are validated and saved immediately without restarting the server. The browser synchronizes configuration changes automatically. `ADMIN_TOKEN`, when non-empty, overrides the token in the configuration file. Tokens are not returned by public configuration endpoints.

### Connection modes

- `proxy`: the Node.js server fetches API documents and forwards test requests. The host/container running Node.js must be able to reach upstream services.
- `direct`: the browser connects to upstream services. They must be reachable from the user's browser and allow cross-origin requests.

The request base URL is selected from `apiBaseUrl`, the applicable OpenAPI `servers` value, and the configured `baseUrl`. Swagger 2.0 documents are upgraded to OpenAPI 3.0. In proxy mode, requests are restricted to origins configured for that service.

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

The image runs as the non-root `node` user (UID 1000), so mounted files and directories must be writable by that user. The main Docker image does not include the standalone `website/` project.

## Standalone project website

`website/` is a separate Vite application containing the project homepage, docs page, and embedded UI demo. It is not required to run or deploy the API aggregator, and is not included in the main Docker image. Its source and demo assets are kept so the site can be developed and built independently.

```bash
cd website
npm ci
npm run dev
```

Build the website with `npm run build`. To refresh its embedded demo from the current UI source, run `npm run build:ui` from `website/`; this builds `ui/` and synchronizes the generated demo assets.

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
- `website/`: optional, standalone project website.
- `tests/`: server, configuration, document, and browser tests.

## License

See [LICENSE](LICENSE).
