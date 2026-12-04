import { AGGREGATOR_PATH, swaggerDocumentUrl } from '../../../shared/config.js'

export const HTTP_METHODS = new Set(['get', 'put', 'post', 'delete', 'options', 'head', 'patch', 'trace'])

export function readStorage(key, fallback) {
  try {
    const value = localStorage.getItem(key)
    return value === null ? fallback : JSON.parse(value)
  } catch {
    return fallback
  }
}

export function writeStorage(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value))
  } catch {
    // Keep the UI usable when browser storage is unavailable.
  }
}

export function documentUrl(spec, mode) {
  const source = swaggerDocumentUrl(spec)
  return mode === 'direct' ? source : `${AGGREGATOR_PATH}/specs/${encodeURIComponent(spec.id)}/document?source=${encodeURIComponent(source)}`
}

export function proxyUrl(spec, mode, target) {
  return mode === 'direct' ? target : `${AGGREGATOR_PATH}/specs/${encodeURIComponent(spec.id)}/request?url=${encodeURIComponent(target)}`
}

export function parseEndpoints(document) {
  return Object.entries(document?.paths || {}).flatMap(([path, item]) =>
    Object.entries(item).filter(([method, operation]) => HTTP_METHODS.has(method) && operation && typeof operation === 'object')
      .map(([method, operation]) => ({
        method: method.toUpperCase(), path, group: operation.tags?.[0] || 'default', operation,
      })),
  )
}
