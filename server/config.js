import { CONFIG_PROPERTY_VERSION, httpUrl, normalizeConfig } from '../shared/config.js'

function migrateService(entry) {
  if (!entry || typeof entry !== 'object') return entry
  const migrated = { ...entry, apiBaseUrl: entry.apiBaseUrl ?? entry.baseUrl }
  if (entry.swaggerJsonUrl === undefined && entry.swaggerJsonPath !== undefined) {
    const base = httpUrl(entry.baseUrl ?? entry.apiBaseUrl, `${entry.id}.baseUrl`)
    if (base.search) throw new Error(`${entry.id}.baseUrl must not contain a query`)
    const path = typeof entry.swaggerJsonPath === 'string' ? entry.swaggerJsonPath.trim() : ''
    if (!path || /^[a-z][a-z\d+.-]*:|^\/\//i.test(path) || /[\\#]/.test(path)) {
      throw new Error(`${entry.id}.swaggerJsonPath must be a path without an origin or fragment`)
    }
    let pathname
    try {
      pathname = decodeURIComponent(path.split('?')[0])
    } catch {
      throw new Error(`${entry.id}.swaggerJsonPath contains invalid URL encoding`)
    }
    if (!pathname.replace(/^\/+/, '') || /[\\]/.test(pathname) || pathname.split('/').some(part => part === '.' || part === '..')) {
      throw new Error(`${entry.id}.swaggerJsonPath must not be empty or contain traversal segments`)
    }
    migrated.swaggerJsonUrl = `${base.href.replace(/\/+$/, '')}/${path.replace(/^\/+/, '')}`
  }
  return migrated
}

export function normalizeStoredConfig(input) {
  const entries = input?.spes ?? input?.specs
  const config = normalizeConfig(Array.isArray(entries) ? { ...input, spes: entries.map(migrateService) } : input)
  if (input.lastSavedAt !== undefined && (typeof input.lastSavedAt !== 'string' || !Number.isFinite(Date.parse(input.lastSavedAt)))) {
    throw new Error('lastSavedAt must be a valid date-time string')
  }
  if (Object.hasOwn(input, 'adminAccount')) {
    if (typeof input.adminAccount !== 'string' || !input.adminAccount.trim()
      || input.adminAccount.length > 100 || /[:\r\n]/.test(input.adminAccount)) {
      throw new Error('adminAccount must be a non-empty string of at most 100 characters without colons or line breaks')
    }
    config.adminAccount = input.adminAccount.trim()
  }
  if (Object.hasOwn(input, 'adminToken')) {
    if (typeof input.adminToken !== 'string' || /[\r\n]/.test(input.adminToken)) {
      throw new Error('adminToken must be a string without line breaks')
    }
    config.adminToken = input.adminToken
  }
  return config
}

function migrateLegacyConfigToV1(input) {
  return normalizeStoredConfig({ ...input, configPropertyVersion: CONFIG_PROPERTY_VERSION })
}

// Add a new entry here for each future schema version (for example, v1.0 -> v1.1).
const CONFIG_MIGRATIONS = { legacy: migrateLegacyConfigToV1 }

export function upgradeConfig(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('Configuration must be an object')
  let config = input
  let version = Object.hasOwn(input, 'configPropertyVersion') ? input.configPropertyVersion : 'legacy'
  while (version !== CONFIG_PROPERTY_VERSION) {
    const migrate = CONFIG_MIGRATIONS[version]
    if (!migrate) throw new Error(`No configuration migration is registered from ${version} to ${CONFIG_PROPERTY_VERSION}`)
    config = migrate(config)
    version = config.configPropertyVersion
  }
  return normalizeStoredConfig(config)
}
