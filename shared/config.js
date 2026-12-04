export const AGGREGATOR_PATH = '/api/aggregator'
export const MIN_SIDEBAR_WIDTH = 260
export const DEFAULT_UI_CONFIG = { isShowLogo: false, logoText: 'Swagger Aggregator', enableTryPanel: false, sidebarMaxWidth: '900px' }
export const DEFAULT_LOG_CONFIG = { logDirectory: './logs', logRetentionDays: 7 }
export const DEFAULT_PROXY_TIMEOUT_MS = 15000
export const MAX_PROXY_TIMEOUT_MS = 2147483647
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
  const mode = input.mode ?? 'proxy'
  if (!['proxy', 'direct'].includes(mode)) throw new Error('mode must be "proxy" or "direct"')
  const proxyTimeoutMs = input.proxyTimeoutMs === undefined ? DEFAULT_PROXY_TIMEOUT_MS : input.proxyTimeoutMs
  if (!Number.isSafeInteger(proxyTimeoutMs) || proxyTimeoutMs < 1 || proxyTimeoutMs > MAX_PROXY_TIMEOUT_MS) {
    throw new Error(`proxyTimeoutMs must be an integer between 1 and ${MAX_PROXY_TIMEOUT_MS}`)
  }
  const isShowLogo = input.isShowLogo ?? DEFAULT_UI_CONFIG.isShowLogo
  if (typeof isShowLogo !== 'boolean') throw new Error('isShowLogo must be a boolean')
  const logoText = input.logoText === undefined ? DEFAULT_UI_CONFIG.logoText : input.logoText
  if (typeof logoText !== 'string' || !logoText.trim() || logoText.trim().length > 100 || /[\r\n]/.test(logoText)) {
    throw new Error('logoText must be a non-empty single-line string of up to 100 characters')
  }
  const enableTryPanel = input.enableTryPanel === undefined ? DEFAULT_UI_CONFIG.enableTryPanel : input.enableTryPanel
  if (typeof enableTryPanel !== 'boolean') throw new Error('enableTryPanel must be a boolean')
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
  const ids = new Set()
  const spes = entries.map((entry, index) => {
    if (!entry || typeof entry !== 'object') throw new Error(`spes[${index}] must be an object`)
    const { id } = entry
    if (typeof id !== 'string' || !/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,99}$/.test(id)) {
      throw new Error(`spes[${index}].id must contain only letters, digits, "_" or "-"`)
    }
    if (ids.has(id)) throw new Error(`Duplicate service id: ${id}`)
    ids.add(id)
    const base = httpUrl(entry.apiBaseUrl, `${id}.apiBaseUrl`)
    if (base.search) throw new Error(`${id}.apiBaseUrl must not contain a query`)
    const apiBaseUrl = base.href.replace(/\/+$/, '')
    const swaggerJsonUrl = httpUrl(entry.swaggerJsonUrl, `${id}.swaggerJsonUrl`).href
    const name = typeof entry.name === 'string' && entry.name.trim() ? entry.name.trim() : id
    return { id, name, apiBaseUrl, swaggerJsonUrl }
  })
  const styles = normalizeStyles(input.styles)
  return { mode, proxyTimeoutMs, isShowLogo, logoText: logoText.trim(), enableTryPanel, sidebarMaxWidth: `${widthInPixels}px`, logDirectory: logDirectory.trim(), logRetentionDays, styles, spes }
}
