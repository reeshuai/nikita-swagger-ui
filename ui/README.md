# Swagger Aggregator Frontend

React frontend for the API documentation workspace and `/admin` configuration page.
Run development commands from the repository root so the Node.js API and Vite middleware share one server.

## Requirements

Node.js 22.13 or later and npm.

## Development

```bash
npm ci
npm run dev
```

Open `http://localhost:3000/` or `http://localhost:3000/admin`.

## Checks and builds

```bash
npm run lint
npm run build
npm test
npm run test:e2e
```

The frontend build is written to `ui/dist/`. `npm start` at the repository root serves the build together with the backend.

## Configuration

The UI loads services and appearance settings from the Node.js configuration API.
Each service uses `apiBaseUrl` as its API request server address and
`swaggerJsonUrl` as the complete Swagger/OpenAPI document URL. These addresses
are independent and can point to different servers.

Admin login uses the private `adminAccount` and `adminToken` from the server
configuration file. Theme, sidebar width, test-panel state, and per-service API
tokens and parameters are stored in the browser. Admin login credentials remain
in page memory and are never stored in browser storage.

See [English README](../README.md) or [中文说明](../README-CN.md) for configuration,
deployment, and authentication details.
