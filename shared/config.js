export const AGGREGATOR_PATH = '/api/aggregator'
export const MIN_SIDEBAR_WIDTH = 260
export const DEFAULT_UI_CONFIG = { isShowLogo: false, logoText: 'Swagger Aggregator', sidebarMaxWidth: '900px' }
export const DEFAULT_LOG_CONFIG = { logDirectory: './logs', logRetentionDays: 7 }
export const DEFAULT_PROXY_TIMEOUT_MS = 15000
export const MAX_PROXY_TIMEOUT_MS = 2147483647
export const CONFIG_PROPERTY_VERSION = 'v2.0'
export const DEFAULT_API_ENVS = ['dev', 'stg', 'prod', 'local']
export const DEFAULT_SERVICE_CONFIG = { mode: 'direct', proxyTimeoutMs: DEFAULT_PROXY_TIMEOUT_MS, enableTryPanel: true }
export const DEFAULT_STYLE_CONFIG = {
  'group-label': { description: '侧边栏中每个 Tag 分组的标题。', color: { dark: '#e5e7eb', light: '#374151' }, 'font-size': '14px' },
  'tag-description': { description: '侧边栏 Tag 标题下方的描述文字。', color: { dark: '#9ca3af', light: '#6b7280' }, 'font-size': '11px' },
  path: { description: '侧边栏接口列表中显示的 HTTP 路径。', color: { dark: '#cbd5e1', light: '#374151' }, 'font-size': '13px' },
  'nav-summary': { description: '侧边栏接口路径旁边显示的摘要。', color: { dark: '#f59e0b', light: '#b45309' }, 'font-size': '12px' },
  parameters: { description: '接口详情中 Parameters 区块标题。', color: { dark: '#f3f4f6', light: '#1f2937' }, 'font-size': '14px' },
  responses: { description: '接口详情中 Responses 区块标题。', color: { dark: '#f3f4f6', light: '#1f2937' }, 'font-size': '14px' },
  'param-name': { description: 'Parameters、请求体和响应结构中的字段名称。', color: { dark: '#e5e7eb', light: '#374151' }, 'font-size': '12px' },
  'param-type': { description: 'Parameters、请求体和响应结构中的字段类型。', color: { dark: '#9ca3af', light: '#6b7280' }, 'font-size': '11px' },
}
const STYLE_COLOR = /^(#[\da-f]{3,8}|(?:rgb|rgba|hsl|hsla)\([\d\s.,%+-]+\)|var\(--[a-z\d_-]+\))$/i
const STYLE_FONT_SIZE = /^(?:\d+(?:\.\d+)?)(?:px|rem|em)$/

function normalizeStyles(input = {}) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new Error('styles must be an object')
  }
  const styles = {}
  for (const [name, defaults] of Object.entries(DEFAULT_STYLE_CONFIG)) {
    const value = input[name] ?? {}
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
      throw new Error(`styles.${name} must be an object`)
    }
    const color = value.color ?? defaults.color
    let normalizedColor
    if (typeof color === 'string') {
      if (!STYLE_COLOR.test(color)) throw new Error(`styles.${name}.color must be a CSS color`)
      normalizedColor = { dark: color, light: color }
    } else if (color && typeof color === 'object' && !Array.isArray(color)) {
      normalizedColor = { ...defaults.color }
      for (const theme of ['dark', 'light']) {
        if (color[theme] === undefined) continue
        if (typeof color[theme] !== 'string' || !STYLE_COLOR.test(color[theme])) {
          throw new Error(`styles.${name}.color.${theme} must be a CSS color`)
        }
        normalizedColor[theme] = color[theme]
      }
      if (Object.keys(color).some(theme => !['dark', 'light'].includes(theme))) {
        throw new Error(`styles.${name}.color only supports dark and light`)
      }
    } else {
      throw new Error(`styles.${name}.color must be a CSS color or a theme map`)
    }
    const fontSize = value['font-size'] ?? defaults['font-size']
    if (typeof fontSize !== 'string' || !STYLE_FONT_SIZE.test(fontSize)) {
      throw new Error(`styles.${name}.font-size must use px, rem, or em`)
    }
    const description = value.description ?? defaults.description
    if (typeof description !== 'string' || !description.trim()) {
      throw new Error(`styles.${name}.description must be a non-empty string`)
    }
    styles[name] = { description: description.trim(), color: normalizedColor, 'font-size': fontSize }
  }
  if (Object.keys(input).some(name => !Object.hasOwn(DEFAULT_STYLE_CONFIG, name))) {
    throw new Error('styles contains an unsupported style name')
  }
  return styles
}

export function httpUrl(value, label) {
  let url
  try {
    url = new URL(value)
  } catch {
    throw new Error(`${label} must be an absolute HTTP(S) URL`)
  }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.hash) {
    throw new Error(`${label} must be an HTTP(S) URL without credentials or a fragment`)
  }
  return url
}

export function normalizeConfig(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new Error('Configuration must be an object')
  }
  if (Object.hasOwn(input, 'mode') && !['proxy', 'direct'].includes(input.mode)) throw new Error('mode must be "proxy" or "direct"')
  if (Object.hasOwn(input, 'proxyTimeoutMs') && (!Number.isSafeInteger(input.proxyTimeoutMs) || input.proxyTimeoutMs < 1 || input.proxyTimeoutMs > MAX_PROXY_TIMEOUT_MS)) {
    throw new Error(`proxyTimeoutMs must be an integer between 1 and ${MAX_PROXY_TIMEOUT_MS}`)
  }
  if (Object.hasOwn(input, 'enableTryPanel') && typeof input.enableTryPanel !== 'boolean') throw new Error('enableTryPanel must be a boolean')
  const configPropertyVersion = Object.hasOwn(input, 'configPropertyVersion') ? input.configPropertyVersion : CONFIG_PROPERTY_VERSION
  if (configPropertyVersion !== CONFIG_PROPERTY_VERSION) throw new Error(`Unsupported configPropertyVersion: ${configPropertyVersion}`)
  const allowLogin = input.allowLogin === undefined ? true : input.allowLogin
  if (typeof allowLogin !== 'boolean') throw new Error('allowLogin must be a boolean')
  const lastSavedAt = input.lastSavedAt
  if (lastSavedAt !== undefined && (typeof lastSavedAt !== 'string' || !Number.isFinite(Date.parse(lastSavedAt)))) {
    throw new Error('lastSavedAt must be a valid date-time string')
  }
  const isShowLogo = input.isShowLogo ?? DEFAULT_UI_CONFIG.isShowLogo
  if (typeof isShowLogo !== 'boolean') throw new Error('isShowLogo must be a boolean')
  const logoText = input.logoText === undefined ? DEFAULT_UI_CONFIG.logoText : input.logoText
  if (typeof logoText !== 'string' || !logoText.trim() || logoText.trim().length > 100 || /[\r\n]/.test(logoText)) {
    throw new Error('logoText must be a non-empty single-line string of up to 100 characters')
  }
  const width = input.sidebarMaxWidth ?? DEFAULT_UI_CONFIG.sidebarMaxWidth
  const widthInPixels = typeof width === 'string' && /^\d+px$/.test(width.trim())
    ? Number(width.trim().slice(0, -2)) : width
  if (!Number.isSafeInteger(widthInPixels) || widthInPixels < MIN_SIDEBAR_WIDTH) {
    throw new Error(`sidebarMaxWidth must be an integer of at least ${MIN_SIDEBAR_WIDTH} pixels, such as 900 or "900px"`)
  }
  const logDirectory = input.logDirectory === undefined ? DEFAULT_LOG_CONFIG.logDirectory : input.logDirectory
  if (typeof logDirectory !== 'string' || !logDirectory.trim() || /[\r\n]/.test(logDirectory)) {
    throw new Error('logDirectory must be a non-empty path without line breaks')
  }
  const logRetentionDays = input.logRetentionDays === undefined ? DEFAULT_LOG_CONFIG.logRetentionDays : input.logRetentionDays
  if (!Number.isSafeInteger(logRetentionDays) || logRetentionDays < 1 || logRetentionDays > 3650) {
    throw new Error('logRetentionDays must be an integer between 1 and 3650')
  }
  const entries = input.spes ?? input.specs
  if (!Array.isArray(entries)) throw new Error('spes must be an array')
  const apiEnvsInput = input.apiEnvs === undefined ? DEFAULT_API_ENVS : input.apiEnvs
  if (!Array.isArray(apiEnvsInput) || apiEnvsInput.length === 0 || apiEnvsInput.length > 32) {
    throw new Error('apiEnvs must be a non-empty array of up to 32 environment names')
  }
  const apiEnvs = []
  const apiEnvNames = new Set()
  for (const [index, rawEnv] of apiEnvsInput.entries()) {
    if (typeof rawEnv !== 'string') throw new Error(`apiEnvs[${index}] must be a string`)
    const env = rawEnv.trim()
    if (!/^[\p{L}\p{N}][\p{L}\p{N}._-]{0,31}$/u.test(env) || ['__proto__', 'constructor', 'prototype'].includes(env.toLowerCase())) {
      throw new Error(`apiEnvs[${index}] must be a valid environment name`)
    }
    const key = env.toLocaleLowerCase()
    if (apiEnvNames.has(key)) throw new Error(`Duplicate API environment: ${env}`)
    apiEnvNames.add(key)
    apiEnvs.push(env)
  }
  const ids = new Set()
  const spes = entries.map((entry, index) => {
    if (!entry || typeof entry !== 'object') throw new Error(`spes[${index}] must be an object`)
    const { id } = entry
    if (typeof id !== 'string' || !/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,99}$/.test(id)) {
      throw new Error(`spes[${index}].id must contain only letters, digits, "_" or "-"`)
    }
    if (ids.has(id)) throw new Error(`Duplicate service id: ${id}`)
    ids.add(id)
    const apiBaseUrlsInput = entry.apiBaseUrls === undefined ? { [apiEnvs[0]]: entry.apiBaseUrl ?? '' } : entry.apiBaseUrls
    if (!apiBaseUrlsInput || typeof apiBaseUrlsInput !== 'object' || Array.isArray(apiBaseUrlsInput)) {
      throw new Error(`${id}.apiBaseUrls must be an object keyed by API environment`)
    }
    for (const env of Object.keys(apiBaseUrlsInput)) {
      if (!apiEnvs.includes(env)) throw new Error(`${id}.apiBaseUrls contains an unknown API environment: ${env}`)
    }
    const addressEnvs = Object.keys(apiBaseUrlsInput)
    const apiBaseUrls = Object.fromEntries(addressEnvs.map(env => {
      const value = Object.hasOwn(apiBaseUrlsInput, env) ? apiBaseUrlsInput[env] : ''
      if (typeof value !== 'string') throw new Error(`${id}.apiBaseUrls.${env} must be a string`)
      const trimmed = value.trim()
      if (!trimmed) return [env, '']
      const base = httpUrl(trimmed, `${id}.apiBaseUrls.${env}`)
      if (base.search) throw new Error(`${id}.apiBaseUrls.${env} must not contain a query`)
      return [env, base.href.replace(/\/+$/, '')]
    }))
    const hasApiBaseUrl = Object.values(apiBaseUrls).some(Boolean)
    const swaggerJsonFile = entry.swaggerJsonFile === true
    const swaggerJsonUrl = typeof entry.swaggerJsonUrl === 'string' && entry.swaggerJsonUrl.trim()
      ? httpUrl(entry.swaggerJsonUrl.trim(), `${id}.swaggerJsonUrl`).href : ''
    const fileId = entry.swaggerJsonFileId
    const currentFileId = typeof fileId === 'string' && fileId.startsWith(`${id}_`) && /_\d{13}$/.test(fileId)
    const legacyFileId = typeof fileId === 'string' && /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(fileId)
    if (swaggerJsonFile && (typeof fileId !== 'string' || fileId.length > 255
      || (!currentFileId && !legacyFileId) || /[\\/\r\n]/.test(fileId))) {
      throw new Error(`${id}.swaggerJsonFileId must identify an uploaded file as <serviceId>_<fileName>_<timestamp>`)
    }
    const swaggerJsonSource = entry.swaggerJsonSource ?? (swaggerJsonFile ? 'file' : 'url')
    if (!['url', 'file'].includes(swaggerJsonSource)) throw new Error(`${id}.swaggerJsonSource must be "url" or "file"`)
    if (swaggerJsonSource === 'url' && !swaggerJsonUrl) throw new Error(`${id} requires a Swagger JSON URL when swaggerJsonSource is "url"`)
    if (swaggerJsonSource === 'file' && !swaggerJsonFile) throw new Error(`${id} requires an uploaded Swagger JSON file when swaggerJsonSource is "file"`)
    const mode = Object.hasOwn(input, 'mode') ? input.mode : Object.hasOwn(entry, 'mode') ? entry.mode : DEFAULT_SERVICE_CONFIG.mode
    if (!['proxy', 'direct'].includes(mode)) throw new Error(`${id}.mode must be "proxy" or "direct"`)
    const proxyTimeoutMs = Object.hasOwn(input, 'proxyTimeoutMs') ? input.proxyTimeoutMs : Object.hasOwn(entry, 'proxyTimeoutMs') ? entry.proxyTimeoutMs : DEFAULT_SERVICE_CONFIG.proxyTimeoutMs
    if (!Number.isSafeInteger(proxyTimeoutMs) || proxyTimeoutMs < 1 || proxyTimeoutMs > MAX_PROXY_TIMEOUT_MS) {
      throw new Error(`${id}.proxyTimeoutMs must be an integer between 1 and ${MAX_PROXY_TIMEOUT_MS}`)
    }
    const requestedTryPanel = Object.hasOwn(input, 'enableTryPanel') ? input.enableTryPanel : Object.hasOwn(entry, 'enableTryPanel') ? entry.enableTryPanel : DEFAULT_SERVICE_CONFIG.enableTryPanel
    if (typeof requestedTryPanel !== 'boolean') throw new Error(`${id}.enableTryPanel must be a boolean`)
    const enableTryPanel = hasApiBaseUrl && requestedTryPanel
    const fileName = entry.swaggerJsonFileName
    if (fileName !== undefined && (typeof fileName !== 'string' || fileName.length > 255 || /[\\/\r\n]/.test(fileName))) {
      throw new Error(`${id}.swaggerJsonFileName must be a file name without path separators or line breaks`)
    }
    const name = typeof entry.name === 'string' && entry.name.trim() ? entry.name.trim() : id
    return { id, name, apiBaseUrls, swaggerJsonUrl, swaggerJsonSource, ...(swaggerJsonFile ? { swaggerJsonFile: true, swaggerJsonFileId: entry.swaggerJsonFileId, ...(fileName ? { swaggerJsonFileName: fileName } : {}) } : {}), mode, proxyTimeoutMs, enableTryPanel }
  })
  const styles = normalizeStyles(input.styles)
  return { configPropertyVersion, allowLogin, apiEnvs, ...(lastSavedAt ? { lastSavedAt } : {}), isShowLogo, logoText: logoText.trim(), sidebarMaxWidth: `${widthInPixels}px`, logDirectory: logDirectory.trim(), logRetentionDays, styles, spes }
}
