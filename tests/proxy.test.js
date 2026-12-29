import test from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import { access, mkdtemp, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { gzipSync } from 'node:zlib'
import { createApp } from '../server/app.js'
import { ConfigStore } from '../server/config-store.js'
import { normalizeConfig } from '../shared/config.js'
import { ADMIN_SESSION_COOKIE } from '../server/admin-sessions.js'

function adminHeaders(token, account = 'admin12345') {
  return { Authorization: `Basic ${Buffer.from(`${account}:${token}`, 'utf8').toString('base64')}` }
}

function loginAdmin(base, headers = {}, password = 'admin-secret') {
  return fetch(`${base}/api/aggregator/admin/login`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify({ account: 'admin12345', password }),
  })
}

test('session login authorizes config reads, writes and uploads without forwarding cookies upstream', async t => {
  const { base, store, target, proxy } = await fixture(t, { adminToken: 'admin-secret' })
  const failed = await loginAdmin(base, {}, 'incorrect')
  assert.equal(failed.status, 401)
  assert.equal(failed.headers.get('set-cookie'), null)
  const response = await loginAdmin(base)
  assert.equal(response.status, 200)
  assert.deepEqual(await response.json(), { authenticated: true })
  const header = response.headers.get('set-cookie')
  assert.match(header, /HttpOnly/)
  assert.match(header, /SameSite=Strict/)
  assert.match(header, /Path=\/api\/aggregator/)
  assert.match(header, /Max-Age=43200/)
  assert.doesNotMatch(header, /; Secure/)
  assert.doesNotMatch(header, /admin-secret|admin12345/)
  const cookie = header.split(';')[0]
  const snapshot = await (await fetch(`${base}/api/aggregator/admin/config`, { headers: { Cookie: cookie } })).json()
  assert.equal(snapshot.requiresAuth, true)
  assert.equal(Object.hasOwn(snapshot.config, 'adminToken'), false)
  assert.equal((await fetch(`${base}/api/aggregator/config`, {
    method: 'PUT', headers: { Cookie: cookie, 'Content-Type': 'application/json', 'If-Match': snapshot.revision },
    body: JSON.stringify(snapshot.config),
  })).status, 200)
  const upload = await fetch(`${base}/api/aggregator/admin/specs/one/swagger-json`, {
    method: 'POST', headers: { Cookie: cookie, 'Content-Type': 'application/json' },
    body: JSON.stringify({ fileName: 'session.json', document: { openapi: '3.0.3', paths: {} } }),
  })
  assert.equal(upload.status, 200)
  const proxied = await (await fetch(proxy(`${target}/session`), { headers: { Cookie: cookie } })).json()
  assert.equal(proxied.headers.cookie, undefined)
  assert.equal((await store.get()).adminToken, 'admin-secret')
  assert.equal((await fetch(`${base}/api/aggregator/admin/config`, { headers: { Cookie: `${ADMIN_SESSION_COOKIE}=forged` } })).status, 401)
})

test('session rotation and logout revoke copied cookies and set Secure behind an HTTPS proxy', async t => {
  const { base } = await fixture(t, { adminToken: 'admin-secret' })
  const cookie = (await loginAdmin(base)).headers.get('set-cookie').split(';')[0]
  const rotated = await loginAdmin(base, { Cookie: cookie })
  const nextCookie = rotated.headers.get('set-cookie').split(';')[0]
  assert.notEqual(nextCookie, cookie)
  const read = cookie => fetch(`${base}/api/aggregator/admin/config`, { headers: { Cookie: cookie } })
  assert.equal((await read(cookie)).status, 401)
  assert.equal((await read(nextCookie)).status, 200)
  const loggedOut = await fetch(`${base}/api/aggregator/admin/logout`, { method: 'POST', headers: { Cookie: nextCookie } })
  assert.equal(loggedOut.status, 200)
  assert.match(loggedOut.headers.get('set-cookie'), /Expires=Thu, 01 Jan 1970/)
  assert.match(loggedOut.headers.get('set-cookie'), /Path=\/api\/aggregator/)
  assert.equal((await read(nextCookie)).status, 401)
  const secure = await loginAdmin(base, { 'X-Forwarded-Proto': 'https' })
  assert.match(secure.headers.get('set-cookie'), /; Secure/)
  assert.equal((await fetch(`${base}/api/aggregator/admin/logout`, { method: 'POST' })).status, 200)
})

test('cookie authentication rejects cross-origin changes and revokes sessions when login is disabled or credentials change', async t => {
  const { base, store } = await fixture(t, { adminToken: 'admin-secret' })
  const cookie = (await loginAdmin(base)).headers.get('set-cookie').split(';')[0]
  const snapshot = (await store.snapshot()).config
  for (const headers of [{ Origin: 'https://other.example' }, { 'Sec-Fetch-Site': 'cross-site' }]) {
    assert.equal((await loginAdmin(base, headers)).status, 403)
    assert.equal((await fetch(`${base}/api/aggregator/admin/logout`, { method: 'POST', headers: { ...headers, Cookie: cookie } })).status, 403)
    assert.equal((await fetch(`${base}/api/aggregator/config`, {
      method: 'PUT', headers: { ...headers, Cookie: cookie, 'Content-Type': 'application/json' }, body: JSON.stringify(snapshot),
    })).status, 403)
  }
  const read = cookie => fetch(`${base}/api/aggregator/admin/config`, { headers: { Cookie: cookie } })
  assert.equal((await read(cookie)).status, 200)
  await store.save({ ...await store.get(), adminToken: 'changed-secret' })
  assert.equal((await read(cookie)).status, 401)
  await store.save({ ...await store.get(), adminToken: 'admin-secret' })
  assert.equal((await read(cookie)).status, 401)
  const newCookie = (await loginAdmin(base)).headers.get('set-cookie').split(';')[0]
  await store.save({ ...await store.get(), allowLogin: false })
  assert.equal((await read(newCookie)).status, 403)
  assert.equal((await loginAdmin(base)).status, 403)
  await store.save({ ...await store.get(), allowLogin: true })
  assert.equal((await read(newCookie)).status, 401)
})

async function listen(t, server) {
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => new Promise(resolve => {
    server.close(resolve)
    server.closeAllConnections()
  }))
  return `http://127.0.0.1:${server.address().port}`
}

async function fixture(t, { mode = 'proxy', adminToken = '', proxyTimeoutMs = 2000, enableTryPanel = true } = {}) {
  const upstreamRequests = []
  const upstream = http.createServer(async (req, res) => {
    upstreamRequests.push({ method: req.method, url: req.url, headers: req.headers })
    if (req.url === '/slow') return
    if (req.url.startsWith('/events')) {
      const record = upstreamRequests.at(-1)
      const idle = req.url.includes('idle')
      res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache' })
      res.flushHeaders()
      res.write(': connected\n\ndata: first\n\n')
      let count = 0
      const timer = idle ? null : setInterval(() => {
        res.write(`id: ${++count}\ndata: 你好 ${count}\n\n`)
        if (count === 8) res.end('data: [DONE]\n\n')
      }, 40)
      res.once('close', () => { clearInterval(timer); record.closed = true })
      return
    }
    if (req.url.startsWith('/cached')) {
      const options = new URL(req.url, 'http://localhost').searchParams
      const etag = `"cached-${req.headers.authorization || 'anonymous'}"`
      res.setHeader('ETag', etag)
      res.setHeader('Last-Modified', 'Thu, 03 Dec 2026 00:00:00 GMT')
      res.setHeader('Expires', 'Thu, 03 Dec 2026 00:00:00 GMT')
      res.setHeader('Vary', options.get('vary') || 'Accept-Encoding')
      if (!options.has('omitPolicy')) res.setHeader('Cache-Control', options.get('policy') || 'public, max-age=0, must-revalidate')
      if (req.headers['if-none-match'] === etag || (!req.headers['if-none-match'] && req.headers['if-modified-since'] === res.getHeader('Last-Modified'))) {
        res.writeHead(304)
        return res.end()
      }
      res.setHeader('Content-Type', 'application/json')
      return res.end(JSON.stringify({ cached: true }))
    }
    if (req.url === '/gzip') {
      res.writeHead(200, { 'Content-Type': 'application/json', 'Content-Encoding': 'gzip' })
      return res.end(gzipSync(JSON.stringify({ gzip: true })))
    }
    const chunks = []
    for await (const chunk of req) chunks.push(chunk)
    if (req.url === '/delayed') await new Promise(resolve => setTimeout(resolve, 200))
    res.writeHead(req.url === '/failed' ? 422 : 200, { 'Content-Type': 'application/json', 'Set-Cookie': 'upstream=secret' })
    res.end(JSON.stringify({ url: req.url, method: req.method, headers: req.headers, body: Buffer.concat(chunks).toString() }))
  })
  const target = await listen(t, upstream)
  const directory = await mkdtemp(path.join(os.tmpdir(), 'swagger-proxy-'))
  t.after(() => rm(directory, { recursive: true, force: true }))
  const store = new ConfigStore(path.join(directory, 'config.json'))
  await store.initialize()
  await store.save({ adminAccount: 'admin12345', adminToken, spes: [{ id: 'one', name: 'One', apiBaseUrls: { dev: target }, swaggerJsonUrl: `${target}/swagger.json?key=1`, mode, proxyTimeoutMs, enableTryPanel }] })
  const app = createApp({ store })
  const base = await listen(t, http.createServer(app))
  const proxy = url => `${base}/api/aggregator/specs/one/request?url=${encodeURIComponent(url)}`
  return { target, base, proxy, store, upstreamRequests }
}

test('blocks all API proxy methods when testing is disabled or omitted while allowing documents', async t => {
  const { target, base, proxy, store, upstreamRequests } = await fixture(t, { enableTryPanel: false })
  for (const method of ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS']) {
    const response = await fetch(proxy(`${target}/blocked`), { method })
    assert.equal(response.status, 403)
    if (method !== 'HEAD') assert.match((await response.json()).error, /enableTryPanel/)
  }
  assert.deepEqual(upstreamRequests, [])
  assert.equal((await fetch(`${base}/api/aggregator/specs/one/document`)).status, 200)
  const legacy = await store.get()
  await writeFile(store.file, JSON.stringify(legacy))
  const before = upstreamRequests.length
  assert.equal((await fetch(proxy(`${target}/blocked`))).status, 403)
  assert.equal(upstreamRequests.length, before)
})

test('admin changes enable and revoke API proxy access immediately', async t => {
  const { target, base, proxy, store, upstreamRequests } = await fixture(t, { enableTryPanel: false })
  const settings = (await store.snapshot()).config
  for (const enabled of [true, false, true]) {
    const saved = await fetch(`${base}/api/aggregator/config`, {
      method: 'PUT', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...settings, spes: settings.spes.map(service => ({ ...service, enableTryPanel: enabled })) }),
    })
    assert.equal(saved.status, 200)
    assert.equal((await saved.json()).config.spes[0].enableTryPanel, enabled)
    const before = upstreamRequests.length
    assert.equal((await fetch(proxy(`${target}/test`))).status, enabled ? 200 : 403)
    assert.equal(upstreamRequests.length, before + Number(enabled))
  }
})

test('proxies Swagger document including its original query and auth header', async t => {
  const { base } = await fixture(t)
  const response = await fetch(`${base}/api/aggregator/specs/one/document`, {
    headers: { Authorization: 'Bearer service-token', Cookie: 'aggregator=private' },
  })
  const data = await response.json()
  assert.equal(data.url, '/swagger.json?key=1')
  assert.equal(data.headers.authorization, 'Bearer service-token')
  assert.equal(data.headers.cookie, undefined)
  assert.equal(response.headers.get('set-cookie'), null)
})

test('fetches the complete Swagger URL and rejects requests for a stale document URL', async t => {
  const { base, store, target } = await fixture(t)
  const config = await store.get()
  config.spes[0].apiBaseUrls.dev = `${target}/api`
  config.spes[0].swaggerJsonUrl = `${target}/gateway/swagger/v1/swagger.json?key=2`
  await store.save(config)
  const document = `${base}/api/aggregator/specs/one/document`
  assert.equal((await (await fetch(document)).json()).url, '/gateway/swagger/v1/swagger.json?key=2')
  assert.equal((await fetch(`${document}?source=${encodeURIComponent(`${target}/swagger.json?key=1`)}`)).status, 409)
  assert.equal((await fetch(`${document}?source=${encodeURIComponent(`${target}/gateway/swagger/v1/swagger.json?key=2`)}`)).status, 200)
})

test('uploads and serves a Swagger JSON file for a direct-mode service', async t => {
  const { base, store } = await fixture(t, { adminToken: 'upload-secret' })
  const config = await store.get()
  const uploadUrl = `${base}/api/aggregator/admin/specs/one/swagger-json`
  assert.equal((await fetch(uploadUrl, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })).status, 401)
  const document = { openapi: '3.0.4', info: { title: 'Uploaded API', version: '1' }, paths: { '/items': { get: { responses: { 200: { description: 'OK' } } } } } }
  const uploaded = await fetch(uploadUrl, {
    method: 'POST', headers: { ...adminHeaders('upload-secret'), 'Content-Type': 'application/json' }, body: JSON.stringify({ document, fileName: 'uploaded.json' }),
  })
  assert.equal(uploaded.status, 200)
  const uploadResult = await uploaded.json()
  assert.equal(uploadResult.uploaded, true)
  const { fileId } = uploadResult
  assert.match(fileId, /^one_uploaded\.json_\d{13}$/)
  config.spes[0] = { ...config.spes[0], swaggerJsonFile: true, swaggerJsonFileId: fileId, swaggerJsonFileName: 'uploaded.json', swaggerJsonSource: 'file', mode: 'direct' }
  await store.save(config)
  const fetched = await fetch(`${base}/api/aggregator/specs/one/document?source=uploaded`)
  assert.equal(fetched.status, 200)
  assert.deepEqual(await fetched.json(), document)
  assert.equal((await fetch(`${base}/api/aggregator/specs/one/document?source=other`)).status, 409)
  assert.equal((await fetch(uploadUrl, {
    method: 'POST', headers: { ...adminHeaders('upload-secret'), 'Content-Type': 'application/json' }, body: JSON.stringify({ fileName: 'bad.json', document: { paths: {} } }),
  })).status, 400)
})

test('removes an old uploaded Swagger file after a successful config save replaces its reference', async t => {
  const { base, store } = await fixture(t, { adminToken: 'upload-secret' })
  const uploadUrl = `${base}/api/aggregator/admin/specs/one/swagger-json`
  const upload = async fileName => {
    const response = await fetch(uploadUrl, {
      method: 'POST', headers: { ...adminHeaders('upload-secret'), 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fileName,
        document: { openapi: '3.0.4', info: { title: fileName, version: '1' }, paths: {} },
      }),
    })
    assert.equal(response.status, 200)
    return (await response.json()).fileId
  }
  const saveConfig = async config => fetch(`${base}/api/aggregator/config`, {
    method: 'PUT', headers: { ...adminHeaders('upload-secret'), 'Content-Type': 'application/json' }, body: JSON.stringify(config),
  })
  const filePath = fileId => path.join(path.dirname(store.file), 'swagger-json', `${fileId}.json`)
  const initial = await store.get()
  const firstFileId = await upload('first.json')
  initial.spes[0] = { ...initial.spes[0], swaggerJsonFile: true, swaggerJsonFileId: firstFileId, swaggerJsonFileName: 'first.json', swaggerJsonSource: 'file' }
  assert.equal((await saveConfig(initial)).status, 200)
  await access(filePath(firstFileId))

  const secondFileId = await upload('second.json')
  await access(filePath(firstFileId))
  const replacement = await store.get()
  replacement.spes[0] = { ...replacement.spes[0], swaggerJsonFileId: secondFileId, swaggerJsonFileName: 'second.json', swaggerJsonSource: 'file' }
  const staleSave = await fetch(`${base}/api/aggregator/config`, {
    method: 'PUT', headers: { ...adminHeaders('upload-secret'), 'Content-Type': 'application/json', 'If-Match': 'stale-revision' },
    body: JSON.stringify(replacement),
  })
  assert.equal(staleSave.status, 409)
  await access(filePath(firstFileId))
  const saved = await saveConfig(replacement)
  assert.equal(saved.status, 200)
  assert.equal(Object.hasOwn(await saved.json(), 'previousConfig'), false)
  await assert.rejects(access(filePath(firstFileId)), { code: 'ENOENT' })
  await access(filePath(secondFileId))
})

test('rejects backend API proxy calls for direct services and services without an API base address', async t => {
  const { base, target, store, upstreamRequests } = await fixture(t)
  const config = await store.get()
  const url = `${base}/api/aggregator/specs/one/request?url=${encodeURIComponent(`${target}/blocked`)}`
  config.spes[0].mode = 'direct'
  await store.save(config)
  assert.equal((await fetch(url)).status, 409)
  config.spes[0].mode = 'proxy'
  config.spes[0].apiBaseUrls.dev = ''
  config.spes[0].enableTryPanel = true
  await store.save(config)
  assert.equal((await fetch(url)).status, 403)
  assert.equal((await store.get()).spes[0].enableTryPanel, false)
  assert.deepEqual(upstreamRequests, [])
})

test('proxy accepts registered API environment origins and immediately revokes removed ones', async t => {
  const { base, store, target, proxy } = await fixture(t)
  const staging = await listen(t, http.createServer((req, res) => {
    res.setHeader('Content-Type', 'application/json')
    res.end(JSON.stringify({ environment: 'stg', path: req.url }))
  }))
  const config = await store.get()
  config.apiEnvs = ['stg', 'dev', 'empty']
  config.spes[0].apiBaseUrls = { stg: `${staging}/gateway`, dev: target, empty: '' }
  await store.save(config)
  assert.equal((await fetch(proxy(`${target}/items`))).status, 200)
  const response = await fetch(proxy(`${staging}/gateway/items`))
  assert.equal(response.status, 200)
  assert.deepEqual(await response.json(), { environment: 'stg', path: '/gateway/items' })
  assert.equal((await fetch(proxy('https://unregistered.example.com/items'))).status, 403)
  config.apiEnvs = ['dev', 'empty']
  delete config.spes[0].apiBaseUrls.stg
  await store.save(config)
  assert.equal((await fetch(proxy(`${staging}/gateway/items`))).status, 403)
  assert.equal((await fetch(`${base}/api/aggregator/config`)).status, 200)
})

test('streams JSON body, custom headers, encoded paths and query without changing status', async t => {
  const { target, proxy } = await fixture(t)
  const response = await fetch(proxy(`${target}/failed`), {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Tenant': 'team-a' },
    body: JSON.stringify({ enabled: false, count: 0 }),
  })
  assert.equal(response.status, 422)
  const data = await response.json()
  assert.equal(data.headers['x-tenant'], 'team-a')
  assert.equal(data.body, '{"enabled":false,"count":0}')
  const encoded = await fetch(proxy(`${target}/api/a%2Fb?q=hello%20world&x=1&x=2`))
  assert.equal((await encoded.json()).url, '/api/a%2Fb?q=hello%20world&x=1&x=2')
})

test('streams multipart uploads and compressed responses', async t => {
  const { target, proxy } = await fixture(t)
  const body = new FormData()
  body.append('file', new Blob(['file contents']), 'hello.txt')
  const upload = await (await fetch(proxy(`${target}/upload`), { method: 'POST', body })).json()
  assert.match(upload.headers['content-type'], /multipart\/form-data; boundary=/)
  assert.match(upload.body, /filename="hello.txt"/)
  assert.match(upload.body, /file contents/)
  assert.deepEqual(await (await fetch(proxy(`${target}/gzip`))).json(), { gzip: true })
})

test('proxy flushes SSE headers and chunks and keeps active streams alive past the timeout', async t => {
  const { target, proxy } = await fixture(t, { proxyTimeoutMs: 180 })
  const response = await fetch(proxy(`${target}/events`), { method: 'POST', body: '{"prompt":"test"}' })
  assert.equal(response.status, 200)
  assert.equal(response.headers.get('content-type'), 'text/event-stream; charset=utf-8')
  assert.equal(response.headers.get('x-accel-buffering'), 'no')
  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  const first = await reader.read()
  let text = decoder.decode(first.value, { stream: true })
  assert.match(text, /data: first/)
  assert.doesNotMatch(text, /\[DONE\]/)
  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    text += decoder.decode(value, { stream: true })
  }
  text += decoder.decode()
  assert.match(text, /data: 你好 8/)
  assert.match(text, /data: \[DONE\]/)
})

test('proxy times out idle SSE streams and disconnects upstream when the client stops', async t => {
  const { target, proxy, upstreamRequests } = await fixture(t, { proxyTimeoutMs: 100 })
  const idle = await fetch(proxy(`${target}/events-idle`))
  const idleReader = idle.body.getReader()
  assert.match(await idleReader.read().then(result => new TextDecoder().decode(result.value)), /data: first/)
  await assert.rejects(async () => {
    while (!(await idleReader.read()).done) { /* Wait for the idle timeout. */ }
  })
  const controller = new AbortController()
  const response = await fetch(proxy(`${target}/events`), { signal: controller.signal })
  const reader = response.body.getReader()
  await reader.read()
  controller.abort()
  await assert.rejects(reader.read())
  for (let attempt = 0; attempt < 50 && !upstreamRequests.at(-1).closed; attempt++) {
    await new Promise(resolve => setTimeout(resolve, 10))
  }
  assert.equal(upstreamRequests.at(-1).closed, true)
})

test('preserves API cache headers and forwards validators for bodyless 304 responses', async t => {
  const { target, proxy, upstreamRequests } = await fixture(t)
  const url = proxy(`${target}/cached`)
  const headers = { Authorization: 'Bearer user-a' }
  const first = await fetch(url, { headers })
  assert.equal(first.status, 200)
  assert.equal(first.headers.get('cache-control'), 'public, max-age=0, must-revalidate')
  assert.equal(first.headers.get('etag'), '"cached-Bearer user-a"')
  assert.equal(first.headers.get('last-modified'), 'Thu, 03 Dec 2026 00:00:00 GMT')
  assert.equal(first.headers.get('expires'), 'Thu, 03 Dec 2026 00:00:00 GMT')
  assert.equal(first.headers.get('vary'), 'Accept-Encoding, Authorization')
  assert.deepEqual(await first.json(), { cached: true })
  const cached = await fetch(url, { headers: { ...headers, 'If-None-Match': first.headers.get('etag') } })
  assert.equal(cached.status, 304)
  assert.equal(await cached.text(), '')
  assert.equal(cached.headers.get('etag'), first.headers.get('etag'))
  assert.equal(cached.headers.get('cache-control'), first.headers.get('cache-control'))
  assert.equal(upstreamRequests.at(-1).headers['if-none-match'], first.headers.get('etag'))
  const modified = await fetch(url, { headers: { ...headers, 'If-Modified-Since': first.headers.get('last-modified') } })
  assert.equal(modified.status, 304)
  assert.equal(upstreamRequests.at(-1).headers['if-modified-since'], first.headers.get('last-modified'))
  const otherUser = await fetch(url, { headers: { Authorization: 'Bearer user-b', 'If-None-Match': first.headers.get('etag') } })
  assert.equal(otherUser.status, 200)
  assert.notEqual(otherUser.headers.get('etag'), first.headers.get('etag'))
  await otherUser.arrayBuffer()
  const head = await fetch(url, { method: 'HEAD', headers })
  assert.equal(head.headers.get('cache-control'), first.headers.get('cache-control'))
  assert.equal(await head.text(), '')
})

test('keeps upstream cache restrictions and Vary while config, documents and writes remain no-store', async t => {
  const { base, target, proxy, store } = await fixture(t)
  for (const policy of ['no-store', 'private, no-cache']) {
    const response = await fetch(proxy(`${target}/cached?policy=${encodeURIComponent(policy)}`))
    assert.equal(response.headers.get('cache-control'), policy)
    await response.arrayBuffer()
  }
  for (const vary of ['*', 'Accept-Encoding, authorization']) {
    const response = await fetch(proxy(`${target}/cached?vary=${encodeURIComponent(vary)}`))
    assert.equal(response.headers.get('vary'), vary)
    await response.arrayBuffer()
  }
  const unspecified = await fetch(proxy(`${target}/cached?omitPolicy=1`))
  assert.equal(unspecified.headers.get('cache-control'), null)
  await unspecified.arrayBuffer()
  const write = await fetch(proxy(`${target}/cached`), { method: 'POST' })
  assert.equal(write.headers.get('cache-control'), 'no-store')
  await write.arrayBuffer()
  const settings = await store.get()
  await store.save({ ...settings, spes: [{ ...settings.spes[0], swaggerJsonUrl: `${target}/cached` }] })
  for (const path of ['/api/aggregator/config', '/api/aggregator/admin/config', '/api/aggregator/specs/one/document']) {
    const response = await fetch(`${base}${path}`)
    assert.equal(response.headers.get('cache-control'), 'no-store')
    await response.arrayBuffer()
  }
})

test('rejects unknown services, unregistered origins, non-HTTP URLs and proxy calls in direct mode', async t => {
  const { base, proxy, store, target } = await fixture(t)
  assert.equal((await fetch(`${base}/api/aggregator/specs/missing/document`)).status, 404)
  assert.equal((await fetch(`${base}/api/aggregator/specs/one/document?source=${encodeURIComponent('http://old-service.test/swagger.json')}`, {
    headers: { Authorization: 'Bearer old-token' },
  })).status, 409)
  assert.equal((await fetch(proxy('http://example.com/'))).status, 403)
  assert.equal((await fetch(proxy('file:///etc/passwd'))).status, 400)
  const config = await store.get()
  await store.save({ ...config, spes: config.spes.map(service => ({ ...service, mode: 'direct' })) })
  assert.equal((await fetch(proxy(`${target}/`))).status, 409)
})

test('keeps the document origin separate from the API proxy allowlist', async t => {
  const { base, target, proxy, store } = await fixture(t)
  const other = await listen(t, http.createServer((req, res) => {
    res.setHeader('Content-Type', 'application/json')
    res.end(JSON.stringify({ url: req.url, authorization: req.headers.authorization }))
  }))
  const config = await store.get()
  config.spes[0].swaggerJsonUrl = `${other}/docs/swagger.json?key=a%2Fb&x=1&x=2`
  await store.save(config)
  const document = await (await fetch(`${base}/api/aggregator/specs/one/document`, {
    headers: { Authorization: 'Bearer document-token' },
  })).json()
  assert.equal(document.url, '/docs/swagger.json?key=a%2Fb&x=1&x=2')
  assert.equal(document.authorization, 'Bearer document-token')
  assert.equal((await fetch(proxy(`${other}/api`))).status, 403)
  assert.equal((await fetch(proxy(`${target}/api`))).status, 200)
  const source = encodeURIComponent(`${other}/docs/swagger.json?key=changed`)
  assert.equal((await fetch(`${base}/api/aggregator/specs/one/document?source=${source}`)).status, 409)
})

test('returns a bounded timeout for an unresponsive upstream', async t => {
  const { target, proxy } = await fixture(t, { proxyTimeoutMs: 50 })
  assert.equal((await fetch(proxy(`${target}/slow`))).status, 504)
})

test('admin saves persist immediately, require configured token and reject stale writes', async t => {
  const { base, store } = await fixture(t, { adminToken: 'admin-secret' })
  assert.equal((await fetch(`${base}/api/aggregator/admin/config`)).status, 401)
  const snapshot = await (await fetch(`${base}/api/aggregator/admin/config`, {
    headers: adminHeaders('admin-secret'),
  })).json()
  assert.equal(snapshot.requiresAuth, true)
  const url = `${base}/api/aggregator/config`
  const settings = normalizeConfig({ mode: 'direct', spes: [] })
  const headers = { 'Content-Type': 'application/json', 'If-Match': snapshot.revision }
  assert.equal((await fetch(url, { method: 'PUT', headers, body: JSON.stringify(settings) })).status, 401)
  Object.assign(headers, adminHeaders('admin-secret'))
  const response = await fetch(url, { method: 'PUT', headers, body: JSON.stringify(settings) })
  assert.equal(response.status, 200)
  const persisted = await store.get()
  assert.deepEqual(persisted, { ...settings, adminAccount: 'admin12345', adminToken: 'admin-secret', lastSavedAt: persisted.lastSavedAt })
  assert.ok(Number.isFinite(Date.parse(persisted.lastSavedAt)))
  assert.deepEqual(await (await fetch(url)).json(), { ...settings, lastSavedAt: persisted.lastSavedAt })
  assert.equal((await fetch(url, { method: 'PUT', headers, body: JSON.stringify(snapshot.config) })).status, 409)
})

test('disabling allowLogin blocks admin reads, uploads and saves while leaving public config available', async t => {
  const { base, store } = await fixture(t, { adminToken: 'admin-secret' })
  const current = await store.get()
  await store.save({ ...current, allowLogin: false })
  const headers = { ...adminHeaders('admin-secret'), 'Content-Type': 'application/json' }
  assert.equal((await fetch(`${base}/api/aggregator/config`)).status, 200)
  assert.equal((await fetch(`${base}/api/aggregator/admin/config`, { headers })).status, 403)
  assert.equal((await fetch(`${base}/api/aggregator/admin/specs/one/swagger-json`, {
    method: 'POST', headers, body: JSON.stringify({}),
  })).status, 403)
  assert.equal((await fetch(`${base}/api/aggregator/config`, {
    method: 'PUT', headers, body: JSON.stringify(current),
  })).status, 403)
})

test('file admin token protects reads and writes, stays private, and updates without restarting', async t => {
  const { base, store } = await fixture(t)
  const settings = await store.get()
  await writeFile(store.file, JSON.stringify({ ...settings, adminToken: 'file-secret' }))
  const url = `${base}/api/aggregator/admin/config`
  const publicUrl = `${base}/api/aggregator/config`
  assert.equal((await fetch(url)).status, 401)
  assert.equal((await fetch(url, { headers: { Authorization: 'Bearer wrong' } })).status, 401)
  assert.equal((await fetch(url, { headers: { Authorization: 'Bearer file-secret' } })).status, 401)
  assert.equal((await fetch(url, { headers: adminHeaders('file-secret', 'wrong-account') })).status, 401)
  const headers = adminHeaders('file-secret')
  const snapshot = await (await fetch(url, { headers })).json()
  assert.equal(snapshot.requiresAuth, true)
  assert.equal(Object.hasOwn(snapshot.config, 'adminToken'), false)
  assert.equal(Object.hasOwn(snapshot.config, 'adminAccount'), false)
  assert.equal(Object.hasOwn(await (await fetch(publicUrl)).json(), 'adminToken'), false)
  assert.equal(Object.hasOwn(await (await fetch(publicUrl)).json(), 'adminAccount'), false)
  const data = { mode: 'direct', spes: [] }
  assert.equal((await fetch(publicUrl, {
    method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data),
  })).status, 401)
  const saved = await fetch(publicUrl, {
    method: 'PUT', headers: { ...headers, 'Content-Type': 'application/json', 'If-Match': snapshot.revision },
    body: JSON.stringify(data),
  })
  assert.equal(saved.status, 200)
  const savedConfig = (await saved.json()).config
  assert.equal(Object.hasOwn(savedConfig, 'adminToken'), false)
  assert.equal(Object.hasOwn(savedConfig, 'adminAccount'), false)
  assert.equal((await store.get()).adminToken, 'file-secret')
  await writeFile(store.file, JSON.stringify({ ...data, adminAccount: '管理员54321', adminToken: '新口令-secret' }))
  assert.equal((await fetch(url, { headers })).status, 401)
  assert.equal((await fetch(url, { headers: adminHeaders('新口令-secret', 'admin12345') })).status, 401)
  assert.equal((await fetch(url, { headers: adminHeaders('新口令-secret', '管理员54321') })).status, 200)
  await writeFile(store.file, JSON.stringify(data))
  assert.equal((await fetch(url)).status, 200)
})

test('saved proxy timeout changes apply immediately to API and document requests', async t => {
  const { base, target, proxy, store } = await fixture(t)
  const initial = await store.get()
  initial.spes[0].swaggerJsonUrl = `${target}/delayed`
  await store.save(initial)
  const document = `${base}/api/aggregator/specs/one/document`
  assert.equal((await fetch(proxy(`${target}/delayed`))).status, 200)
  assert.equal((await fetch(document)).status, 200)
  const settings = (await store.snapshot()).config
  const response = await fetch(`${base}/api/aggregator/config`, {
    method: 'PUT', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...settings, spes: settings.spes.map(service => ({ ...service, proxyTimeoutMs: 50 })) }),
  })
  assert.equal(response.status, 200)
  assert.equal((await response.json()).config.spes[0].proxyTimeoutMs, 50)
  assert.equal((await fetch(proxy(`${target}/delayed`))).status, 504)
  assert.equal((await fetch(document)).status, 504)
  const invalid = await fetch(`${base}/api/aggregator/config`, {
    method: 'PUT', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...settings, spes: settings.spes.map(service => ({ ...service, proxyTimeoutMs: 0 })) }),
  })
  assert.equal(invalid.status, 400)
  assert.equal((await store.get()).spes[0].proxyTimeoutMs, 50)
  const external = await store.get()
  external.spes[0].proxyTimeoutMs = 2000
  await writeFile(store.file, JSON.stringify(external))
  assert.equal((await fetch(proxy(`${target}/delayed`))).status, 200)
  assert.equal((await fetch(document)).status, 200)
})

test('invalid admin JSON and cross-origin writes do not change saved config', async t => {
  const { base, store } = await fixture(t)
  const url = `${base}/api/aggregator/config`
  const before = await store.get()
  const headers = { 'Content-Type': 'application/json' }
  assert.equal((await fetch(url, { method: 'PUT', headers, body: '{broken' })).status, 400)
  assert.equal((await fetch(url, { method: 'PUT', headers, body: JSON.stringify({ mode: 'bad' }) })).status, 400)
  assert.equal((await fetch(url, { method: 'PUT', headers: { ...headers, Origin: 'http://other.test' }, body: JSON.stringify(before) })).status, 403)
  assert.deepEqual(await store.get(), before)
  const origin = `https://${new URL(base).host}`
  assert.equal((await fetch(url, { method: 'PUT', headers: { ...headers, Origin: origin }, body: JSON.stringify(before) })).status, 200)
})
