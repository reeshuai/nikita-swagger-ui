import express from 'express'
import http from 'node:http'
import https from 'node:https'
import { randomUUID } from 'node:crypto'
import { mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { AGGREGATOR_PATH, httpUrl, normalizeConfig } from '../shared/config.js'
import { upgradeConfig } from './config.js'
import { ADMIN_SESSION_COOKIE, ADMIN_SESSION_TTL_MS, AdminSessions, hasAdminAuthorization, hasAdminCredentials, readAdminSession } from './admin-sessions.js'

const HOP_HEADERS = [
  'connection', 'keep-alive', 'proxy-authenticate', 'proxy-authorization',
  'te', 'trailer', 'transfer-encoding', 'upgrade',
]

function cleanHeaders(headers, excluded = []) {
  const connectionHeaders = String(headers.connection || '').split(',').map(value => value.trim().toLowerCase())
  const blocked = new Set([...HOP_HEADERS, ...excluded, ...connectionHeaders])
  return Object.fromEntries(Object.entries(headers).filter(([key]) => !blocked.has(key.toLowerCase())))
}

function isSameHost(req) {
  if (req.get('sec-fetch-site') === 'cross-site') return false
  if (!req.get('origin')) return true
  try {
    const origin = new URL(req.get('origin'))
    // Match the public Host even when TLS terminates before the Node service.
    return ['http:', 'https:'].includes(origin.protocol) && origin.host === req.get('host')
  } catch {
    return false
  }
}

function proxyRequest(req, res, target, timeoutMs, allowCache = false) {
  const transport = target.protocol === 'https:' ? https : http
  const headers = cleanHeaders(req.headers, ['host', 'origin', 'referer', 'cookie'])
  const upstream = transport.request(target, { method: req.method, headers }, response => {
    const eventStream = /^text\/event-stream(?:\s*;|$)/i.test(response.headers['content-type'] || '')
    const responseHeaders = cleanHeaders(response.headers, ['set-cookie'])
    if (allowCache && ['GET', 'HEAD'].includes(req.method)) {
      res.removeHeader('Cache-Control')
      const vary = String(responseHeaders.vary || '').split(',').map(value => value.trim()).filter(Boolean)
      if (!vary.some(value => value === '*' || value.toLowerCase() === 'authorization')) vary.push('Authorization')
      responseHeaders.vary = vary.join(', ')
    } else {
      responseHeaders['cache-control'] = 'no-store'
    }
    responseHeaders['x-content-type-options'] = 'nosniff'
    // Do not let an upstream HTML response execute under the aggregator's origin.
    responseHeaders['content-security-policy'] = "sandbox; default-src 'none'"
    if (eventStream) responseHeaders['x-accel-buffering'] = 'no'
    res.writeHead(response.statusCode || 502, responseHeaders)
    if (eventStream) {
      // Keep active SSE connections alive, but still time out stalled streams.
      timer.refresh()
      response.on('data', () => timer.refresh())
      res.flushHeaders()
    }
    response.on('error', () => res.destroy())
    response.pipe(res)
  })
  const timer = setTimeout(() => {
    const error = new Error('Upstream request timed out')
    error.code = 'ETIMEDOUT'
    upstream.destroy(error)
  }, timeoutMs)
  upstream.on('error', error => {
    if (!res.headersSent && !res.destroyed) {
      res.status(error.code === 'ETIMEDOUT' ? 504 : 502).json({
        error: error.code === 'ETIMEDOUT' ? 'Upstream request timed out' : 'Unable to reach upstream service',
      })
    } else if (!res.destroyed) {
      res.destroy()
    }
  })
  res.on('close', () => {
    clearTimeout(timer)
    upstream.destroy()
  })
  req.on('aborted', () => upstream.destroy())
  req.pipe(upstream)
}

export function createApp({ config, configFile, store, staticDir, devMiddleware, logger = console } = {}) {
  const app = express()
  app.disable('x-powered-by')
  const sessions = new AdminSessions()
  const cookieOptions = req => ({
    httpOnly: true, sameSite: 'strict', path: AGGREGATOR_PATH,
    secure: req.secure || req.get('x-forwarded-proto')?.split(',')[0].trim().toLowerCase() === 'https',
  })
  const clearSession = (req, res) => {
    sessions.revoke(readAdminSession(req))
    res.clearCookie(ADMIN_SESSION_COOKIE, cookieOptions(req))
  }
  const getConfig = async () => store ? store.get() : upgradeConfig(config ?? JSON.parse(await readFile(configFile, 'utf8')))
  const configPath = store?.file || configFile
  const swaggerFilePath = fileId => path.join(path.dirname(path.resolve(configPath)), 'swagger-json', `${fileId}.json`)
  const referencedSwaggerFiles = config => new Set((config?.spes || [])
    .filter(spec => spec.swaggerJsonFile && typeof spec.swaggerJsonFileId === 'string')
    .map(spec => spec.swaggerJsonFileId))
  const requireAdmin = async (req, res, next) => {
    const settings = await getConfig()
    if (!settings.allowLogin) {
      sessions.clear()
      clearSession(req, res)
      return res.status(403).json({ error: '管理登录已在配置文件中禁用。' })
    }
    const token = settings.adminToken || ''
    if (token) {
      if (!sessions.accepts(readAdminSession(req), settings) && !hasAdminAuthorization(settings, req.headers.authorization)) {
        clearSession(req, res)
        return res.status(401).json({ error: '管理账号或口令不正确或尚未登录。' })
      }
    } else {
      sessions.clear()
    }
    next()
  }
  app.use(AGGREGATOR_PATH, (req, res, next) => {
    res.set('Cache-Control', 'no-store')
    res.set('X-Content-Type-Options', 'nosniff')
    next()
  })
  app.get(`${AGGREGATOR_PATH}/config`, async (req, res) => {
    res.json(normalizeConfig(await getConfig()))
  })
  const requireSameHost = (req, res, next) => {
    if (!isSameHost(req)) return res.status(403).json({ error: 'Cross-origin configuration writes are not allowed' })
    next()
  }
  app.post(`${AGGREGATOR_PATH}/admin/login`, requireSameHost, express.json({ limit: '8kb' }), async (req, res) => {
    const settings = await getConfig()
    if (!settings.allowLogin) {
      sessions.clear()
      clearSession(req, res)
      return res.status(403).json({ error: '管理登录已在配置文件中禁用。' })
    }
    const { account, password } = req.body || {}
    if (settings.adminToken) {
      if (typeof account !== 'string' || typeof password !== 'string') return res.status(400).json({ error: '请填写管理账号和口令。' })
      if (!hasAdminCredentials(settings, account, password)) return res.status(401).json({ error: '管理账号或口令不正确。' })
      sessions.revoke(readAdminSession(req))
      res.cookie(ADMIN_SESSION_COOKIE, sessions.create(settings), { ...cookieOptions(req), maxAge: ADMIN_SESSION_TTL_MS })
    } else {
      clearSession(req, res)
    }
    res.json({ authenticated: true })
  })
  app.post(`${AGGREGATOR_PATH}/admin/logout`, requireSameHost, (req, res) => {
    clearSession(req, res)
    res.json({ loggedOut: true })
  })
  app.get(`${AGGREGATOR_PATH}/admin/config`, requireAdmin, async (req, res) => {
    if (!store) return res.status(405).json({ error: 'Configuration editing is unavailable' })
    res.json({ ...await store.snapshot(), requiresAuth: Boolean((await getConfig()).adminToken) })
  })
  app.post(`${AGGREGATOR_PATH}/admin/specs/:id/swagger-json`, requireAdmin, (req, res, next) => {
    if (!isSameHost(req)) return res.status(403).json({ error: 'Cross-origin configuration writes are not allowed' })
    next()
  }, express.json({ limit: '20mb' }), async (req, res) => {
    if (!configPath) return res.status(405).json({ error: 'Swagger file uploads are unavailable' })
    if (!/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,99}$/.test(req.params.id)) return res.status(400).json({ error: 'Invalid service id' })
    const document = req.body?.document
    if (!document || typeof document !== 'object' || Array.isArray(document)
      || !document.paths || typeof document.paths !== 'object' || Array.isArray(document.paths)
      || !(document.swagger === '2.0' || /^3\.\d+\.\d+/.test(document.openapi || ''))) {
      return res.status(400).json({ error: '上传文件不是有效的 Swagger 2.0 或 OpenAPI 3.x JSON 文档。' })
    }
    try {
      const originalName = typeof req.body.fileName === 'string' ? req.body.fileName : 'swagger.json'
      const maxNameLength = Math.max(1, 255 - req.params.id.length - 15)
      const safeFileName = originalName
        .replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').trim().replace(/[. ]+$/, '').slice(0, Math.min(150, maxNameLength)) || 'swagger.json'
      const fileId = `${req.params.id}_${safeFileName}_${Date.now()}`
      const target = swaggerFilePath(fileId)
      await mkdir(path.dirname(target), { recursive: true })
      const temporary = path.join(path.dirname(target), `.${randomUUID()}.tmp`)
      try {
        await writeFile(temporary, `${JSON.stringify(document)}\n`, { flag: 'wx', mode: 0o600 })
        await rename(temporary, target)
      } finally { await unlink(temporary).catch(error => { if (error.code !== 'ENOENT') throw error }) }
      res.json({ uploaded: true, fileId })
    } catch (error) {
      logger.error(error.message)
      res.status(500).json({ error: 'Swagger JSON 文件保存失败，请检查数据目录的写入权限。' })
    }
  })
  app.put(`${AGGREGATOR_PATH}/config`, requireAdmin, (req, res, next) => {
    if (!isSameHost(req)) {
      return res.status(403).json({ error: 'Cross-origin configuration writes are not allowed' })
    }
    next()
  }, express.json({ limit: '256kb' }), async (req, res) => {
    if (!store) return res.status(405).json({ error: 'Configuration editing is unavailable' })
    let settings
    try {
      settings = normalizeConfig(req.body)
    } catch (error) {
      return res.status(400).json({ error: error.message })
    }
    const { previousConfig, ...saved } = await store.save(settings, req.get('if-match'))
    if (!saved.config.allowLogin) {
      sessions.clear()
      clearSession(req, res)
    }
    const currentFiles = referencedSwaggerFiles(saved.config)
    for (const fileId of referencedSwaggerFiles(previousConfig)) {
      if (currentFiles.has(fileId)) continue
      try {
        await unlink(swaggerFilePath(fileId))
      } catch (error) {
        if (error.code !== 'ENOENT') logger.error(`Unable to remove unreferenced Swagger JSON file: ${error.message}`)
      }
    }
    await logger.configure?.({
      directory: saved.config.logDirectory,
      retentionDays: saved.config.logRetentionDays,
    })
    res.json(saved)
  })
  app.use(`${AGGREGATOR_PATH}/specs/:id`, async (req, res) => {
    if (!isSameHost(req)) return res.status(403).json({ error: 'Cross-origin proxy requests are not allowed' })
    const settings = await getConfig()
    const spec = settings.spes.find(item => item.id === req.params.id)
    if (!spec) return res.status(404).json({ error: 'Unknown service' })
    const suffix = new URL(req.url, 'http://localhost')
    let target
    if (suffix.pathname === '/document' && ['GET', 'HEAD'].includes(req.method)) {
      if (spec.swaggerJsonSource === 'file') {
        if (suffix.searchParams.get('source') !== 'uploaded') {
          return res.status(409).json({ error: 'Service configuration changed; reload the service list' })
        }
        try {
          const document = await readFile(swaggerFilePath(spec.swaggerJsonFileId))
          if (suffix.searchParams.get('download') === '1') res.attachment(spec.swaggerJsonFileName || 'swagger.json')
          res.type('application/json').send(document)
        } catch (error) {
          if (error.code === 'ENOENT') return res.status(404).json({ error: 'Uploaded Swagger JSON file was not found' })
          throw error
        }
        return
      }
      if (spec.mode !== 'proxy') return res.status(409).json({ error: 'Proxy document endpoint is disabled in direct mode' })
      const source = spec.swaggerJsonUrl
      if (suffix.searchParams.has('source') && suffix.searchParams.get('source') !== source) return res.status(409).json({ error: 'Service configuration changed; reload the service list' })
      target = new URL(source)
    } else if (suffix.pathname === '/request') {
      const apiOrigins = Object.values(spec.apiBaseUrls || {}).filter(Boolean).map(value => new URL(value).origin)
      if (!spec.enableTryPanel || apiOrigins.length === 0) {
        return res.status(403).json({ error: 'API testing is disabled (enableTryPanel is false)' })
      }
      if (spec.mode !== 'proxy') return res.status(409).json({ error: 'Proxy endpoints are disabled in direct mode' })
      try {
        target = httpUrl(suffix.searchParams.get('url'), 'Request URL')
        if (!apiOrigins.includes(target.origin)) {
          return res.status(403).json({ error: 'Request origin is not registered for this service' })
        }
      } catch (error) {
        return res.status(400).json({ error: error.message })
      }
    } else {
      return res.status(404).json({ error: 'Unknown proxy endpoint' })
    }
    proxyRequest(req, res, target, spec.proxyTimeoutMs, suffix.pathname === '/request')
  })
  app.use(AGGREGATOR_PATH, (req, res) => res.status(404).json({ error: 'Unknown aggregator endpoint' }))
  if (devMiddleware) {
    app.use(devMiddleware)
  } else if (staticDir) {
    app.use(express.static(staticDir, { index: 'index.html' }))
    app.use((req, res, next) => {
      if (req.method === 'GET' && req.accepts('html') && !req.path.includes('.')) {
        res.sendFile('index.html', { root: staticDir }, error => error && next(error))
      } else {
        next()
      }
    })
  }
  app.use((req, res) => res.status(404).json({ error: 'Not found' }))
  app.use((error, req, res, next) => {
    if (res.headersSent) return next(error)
    logger.error(error.message)
    const status = error.status || 500
    res.status(status).json({
      error: status < 500 ? error.message : '配置读取或保存失败，请检查配置文件和挂载目录的写入权限。',
    })
  })
  return app
}
