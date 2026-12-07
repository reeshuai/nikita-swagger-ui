import { resolveLocalRef } from './document.js'

// A single saved token supplies one security scheme. Prefer the order declared
// by the operation, then the document; an explicit empty requirement disables it.
export function getTokenAuthentication(document, operation) {
  const schemes = document?.components?.securitySchemes || document?.securityDefinitions || {}
  const security = operation?.security ?? document?.security
  const names = security === undefined ? Object.keys(schemes) : security.flatMap(item => Object.keys(item))
  for (const name of names) {
    let scheme
    try { scheme = resolveLocalRef(document, schemes[name]) } catch { continue }
    if (scheme?.type === 'apiKey' && scheme.name && ['header', 'query'].includes(scheme.in)) {
      return { ...scheme, id: name }
    }
    if (scheme?.type === 'http' && scheme.scheme?.toLowerCase() === 'bearer') {
      return { ...scheme, id: name }
    }
  }
  // Keep token behavior for older documents which declare no authentication.
  return security === undefined && !names.length ? { type: 'http', scheme: 'bearer' } : null
}

export function tokenHeaders(token, authentication = { type: 'http', scheme: 'bearer' }) {
  const value = token?.trim()
  if (!value || !authentication) return {}
  if (authentication.type === 'apiKey') {
    return authentication.in === 'header' ? { [authentication.name]: value } : {}
  }
  return { Authorization: /^Bearer\s/i.test(value) ? value : `Bearer ${value}` }
}
