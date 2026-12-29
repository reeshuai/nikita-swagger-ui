import http from 'node:http'
import { mkdtemp, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createApp } from '../../server/app.js'
import { ConfigStore } from '../../server/config-store.js'

const root = fileURLToPath(new URL('../../', import.meta.url))
const temporary = await mkdtemp(path.join(os.tmpdir(), 'swagger-browser-'))
const cacheRequests = []
const eventRequests = []
const mocks = http.createServer(async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*')
  res.setHeader('Access-Control-Allow-Headers', 'Authorization,Content-Type,X-Tenant,X-Trace-Id,X-Empty')
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,DELETE,PATCH,OPTIONS')
  if (req.method === 'OPTIONS') { res.writeHead(204); res.end(); return }
  res.setHeader('Content-Type', 'application/json')
  const origin = `http://127.0.0.1:${mocks.address().port}`
  if (req.url === '/__cache-requests') {
    res.setHeader('Cache-Control', 'no-store')
    res.end(JSON.stringify(cacheRequests))
    return
  }
  if (req.url === '/__event-requests') {
    res.setHeader('Cache-Control', 'no-store')
    res.end(JSON.stringify(eventRequests))
    return
  }
  if (req.url.startsWith('/events/')) {
    const chunks = []
    for await (const chunk of req) chunks.push(chunk)
    const record = {
      id: eventRequests.length + 1, url: req.url, method: req.method,
      authorization: req.headers.authorization, accept: req.headers.accept, headers: req.headers,
      body: Buffer.concat(chunks).toString(), closed: false,
    }
    eventRequests.push(record)
    res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache' })
    res.flushHeaders()
    res.write(`: connected\n\nid: ${record.id}\nevent: message\ndata: 你好 🌍\n\n`)
    if (req.url === '/events/burst') {
      res.end(Array.from({ length: 2000 }, (_, id) => `id: ${id}\ndata: ${'stream '.repeat(12)}${id}\n\n`).join('') + 'data: [DONE]\n\n')
    } else {
      let count = 0
      const timer = setInterval(() => {
        res.write(`data: chunk ${++count}\n\n`)
        if (req.url === '/events/fail' && count === 3) res.destroy()
        else if (req.url === '/events/finite' && count === 8) res.end('data: [DONE]\n\n')
      }, 150)
      res.once('close', () => clearInterval(timer))
    }
    res.once('close', () => { record.closed = true })
    return
  }
  if (new URL(req.url, origin).pathname === '/items/cached-etag') {
    const authorization = req.headers.authorization || ''
    const etag = `"items-${Buffer.from(`${req.url}\n${authorization}`).toString('base64url')}"`
    const status = req.headers['if-none-match'] === etag ? 304 : 200
    cacheRequests.push({ url: req.url, authorization, ifNoneMatch: req.headers['if-none-match'] || '', etag, status })
    res.setHeader('Cache-Control', 'public, max-age=0, must-revalidate')
    res.setHeader('ETag', etag)
    res.setHeader('Vary', 'Accept-Encoding')
    res.writeHead(status)
    res.end(status === 304 ? undefined : JSON.stringify({ source: 'cached API response', url: req.url, authorization }))
    return
  }
  if (req.url.includes('swagger.json')) {
    if (req.url.startsWith('/broken/')) { res.writeHead(503); res.end('{"error":"Unavailable"}'); return }
    if (req.url.startsWith('/slow/')) await new Promise(resolve => setTimeout(resolve, 700))
    const legacy = req.url.startsWith('/product/')
    const operation = {
      tags: ['Items'], summary: legacy ? 'Get product item' : 'Get visa item',
      parameters: [
        { in: 'path', name: 'id', required: true, description: 'Unique identifier used to locate this resource in the service.', ...(legacy ? { type: 'string' } : { schema: { type: 'string' } }) },
        { in: 'query', name: 'q', ...(legacy ? { type: 'string' } : { schema: { type: 'string' } }) },
        { in: 'header', name: 'X-Tenant', ...(legacy ? { type: 'string' } : { schema: { type: 'string' } }) },
      ],
      responses: { 200: { description: 'OK', ...(legacy
        ? { schema: { $ref: '#/definitions/Item' } }
        : { content: { 'application/json': { schema: { $ref: '#/components/schemas/Item' } } } }) } },
    }
    const itemSchema = { type: 'object', properties: {
      id: { type: 'string' },
      name: { type: 'string' },
      metadata: { type: 'object', properties: { region: { type: 'string' }, active: { type: 'boolean' } } },
    } }
    const document = {
      ...(legacy ? { swagger: '2.0', host: `127.0.0.1:${mocks.address().port}`, basePath: '/v2', schemes: ['http'], definitions: { Item: itemSchema } }
        : { openapi: '3.0.3', servers: [{ url: `${origin}/v1` }], components: { schemas: { Item: itemSchema } } }),
      info: { title: legacy ? 'Product API' : 'Visa API', version: '1.0.0' },
      tags: [
        { name: 'Items', description: 'Operations for item resources.' },
        { name: 'Files', description: 'File upload endpoints.' },
      ],
      paths: {
        '/items/{id}': { summary: 'Shared path metadata', get: operation },
        ...(!legacy ? {
          '/upload': { post: {
            tags: ['Files'], summary: 'Upload file',
            requestBody: { required: true, content: { 'multipart/form-data': { schema: {
              type: 'object', required: ['file'], properties: { file: { type: 'string', format: 'binary' }, note: { type: 'string' } },
            } } } },
            responses: { 200: { description: 'OK' } },
          } },
        } : {}),
      },
    }
    res.end(JSON.stringify(document))
    return
  }
  const chunks = []
  for await (const chunk of req) chunks.push(chunk)
  res.end(JSON.stringify({ url: req.url, authorization: req.headers.authorization || '', tenant: req.headers['x-tenant'] || '', headers: req.headers, body: Buffer.concat(chunks).toString() }))
})
await new Promise(resolve => mocks.listen(0, '127.0.0.1', resolve))
const origin = `http://127.0.0.1:${mocks.address().port}`
const documents = http.createServer(mocks.listeners('request')[0])
await new Promise(resolve => documents.listen(0, '127.0.0.1', resolve))
const documentOrigin = `http://127.0.0.1:${documents.address().port}`
const store = new ConfigStore(path.join(temporary, 'swagger-config.json'))
await store.initialize()
await store.save({
  mode: 'proxy',
  enableTryPanel: true,
  adminToken: '',
  spes: [
    { id: 'visa-api', name: '10060-入境签证-visa-api', apiBaseUrls: { dev: origin }, swaggerJsonUrl: `${documentOrigin}/visa/swagger.json` },
    { id: 'product-api', name: '10040-产品服务-product-api', apiBaseUrls: { dev: origin }, swaggerJsonUrl: `${documentOrigin}/product/swagger.json` },
    { id: 'broken-api', name: 'Unavailable service', apiBaseUrls: { dev: origin }, swaggerJsonUrl: `${documentOrigin}/broken/swagger.json` },
    { id: 'slow-api', name: 'Slow service', apiBaseUrls: { dev: origin }, swaggerJsonUrl: `${documentOrigin}/slow/swagger.json` },
  ],
})
const app = createApp({ store, staticDir: path.join(root, 'ui/dist') })
const server = app.listen(4178, '127.0.0.1', () => console.log('Browser test server: http://127.0.0.1:4178'))
const protectedStore = new ConfigStore(path.join(temporary, 'protected-config.json'))
await protectedStore.initialize()
await protectedStore.save({ ...await store.get(), adminAccount: '管理员12345', adminToken: 'browser-admin-secret' })
const protectedServer = createApp({ store: protectedStore, staticDir: path.join(root, 'ui/dist') })
  .listen(4179, '127.0.0.1')
const shutdown = () => {
  server.close()
  server.closeAllConnections()
  protectedServer.close()
  protectedServer.closeAllConnections()
  mocks.close()
  mocks.closeAllConnections()
  documents.close()
  documents.closeAllConnections()
  rm(temporary, { recursive: true, force: true }).finally(() => process.exit(0))
}
process.on('SIGTERM', shutdown)
process.on('SIGINT', shutdown)
