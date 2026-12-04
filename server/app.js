import express from 'express'
import http from 'node:http'
import https from 'node:https'
import { readFile } from 'node:fs/promises'
import { createHash, timingSafeEqual } from 'node:crypto'
import { AGGREGATOR_PATH, httpUrl, normalizeConfig } from '../shared/config.js'
import { normalizeStoredConfig } from './config.js'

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
    res.writeHead(response.statusCode || 502, responseHeaders)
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
  const getConfig = async () => store ? store.get() : normalizeStoredConfig(config ?? JSON.parse(await readFile(configFile, 'utf8')))
  const requireAdmin = async (req, res, next) => {
    const settings = await getConfig()
    const token = settings.adminToken || ''
    if (token) {
      const supplied = req.headers.authorization || ''
      const expected = `Basic ${Buffer.from(`${settings.adminAccount}:${token}`, 'utf8').toString('base64')}`
      const digest = value => createHash('sha256').update(value).digest()
      if (!settings.adminAccount || !timingSafeEqual(digest(supplied), digest(expected))) {
        return res.status(401).json({ error: '管理账号或口令不正确或尚未登录。' })
      }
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
  app.get(`${AGGREGATOR_PATH}/admin/config`, requireAdmin, async (req, res) => {
    if (!store) return res.status(405).json({ error: 'Configuration editing is unavailable' })
    res.json({ ...await store.snapshot(), requiresAuth: Boolean((await getConfig()).adminToken) })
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
    const saved = await store.save(settings, req.get('if-match'))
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
    if (settings.mode !== 'proxy') {
      return res.status(409).json({ error: 'Proxy endpoints are disabled in direct mode' })
    }
    const suffix = new URL(req.url, 'http://localhost')
    let target
    if (suffix.pathname === '/document' && ['GET', 'HEAD'].includes(req.method)) {
      const source = spec.swaggerJsonUrl
      if (suffix.searchParams.has('source') && suffix.searchParams.get('source') !== source) {
        return res.status(409).json({ error: 'Service configuration changed; reload the service list' })
      }
      target = new URL(source)
    } else if (suffix.pathname === '/request') {
      if (!settings.enableTryPanel) {
        return res.status(403).json({ error: 'API testing is disabled (enableTryPanel is false)' })
      }
      try {
        target = httpUrl(suffix.searchParams.get('url'), 'Request URL')
        if (target.origin !== new URL(spec.apiBaseUrl).origin) {
          return res.status(403).json({ error: 'Request origin is not registered for this service' })
        }
      } catch (error) {
        return res.status(400).json({ error: error.message })
      }
    } else {
      return res.status(404).json({ error: 'Unknown proxy endpoint' })
    }
    proxyRequest(req, res, target, settings.proxyTimeoutMs, suffix.pathname === '/request')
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
