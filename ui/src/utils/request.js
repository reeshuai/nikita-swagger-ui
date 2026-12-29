import { tokenHeaders } from './auth.js'

function hasValue(value) {
  return value !== undefined && value !== null && value !== ''
}

export function formatRequestParams(paramValues, location) {
  const result = {}
  for (const [key, value] of Object.entries(paramValues)) {
    const separator = key.indexOf('_')
    if (separator < 0 || value === undefined) continue
    const group = key.slice(0, separator)
    const name = key.slice(separator + 1)
    if (location) {
      if (group === location) result[name] = value
    } else if (group !== 'body') {
      ;(result[group] ||= {})[name] = value
    }
  }
  return JSON.stringify(result, (_key, value) =>
    typeof File !== 'undefined' && value instanceof File ? value.name : value, 2)
}

export function defaultParamValues(groupedParams, formSchema) {
  const values = {}
  const exampleValue = (schema, parameter = {}) => parameter.default ?? schema?.default
    ?? parameter.example ?? schema?.example ?? schema?.examples?.[0]
    ?? Object.values(parameter.examples || {}).find(example => example?.value !== undefined)?.value
  const add = (key, schema, value) => {
    if (value == null || schema?.format === 'binary' || schema?.type === 'file' || schema?.items?.format === 'binary') return
    values[key] = Array.isArray(value) ? value.join(',') : typeof value === 'object' ? JSON.stringify(value) : String(value)
  }
  for (const [location, parameters] of Object.entries(groupedParams)) {
    for (const parameter of parameters) {
      const schema = parameter.resolvedSchema || parameter.schema
      const value = exampleValue(schema, parameter)
      if (schema?.properties) {
        for (const [name, property] of Object.entries(schema.properties)) {
          add(`${location}_${parameter.name}.${name}`, property, value?.[name] ?? exampleValue(property))
        }
      } else add(`${location}_${parameter.name}`, schema, value)
    }
  }
  const formDefaults = exampleValue(formSchema)
  for (const [name, property] of Object.entries(formSchema?.properties || {})) {
    add(`body_${name}`, property, formDefaults?.[name] ?? exampleValue(property))
  }
  return values
}

export function buildRequestUrl(apiBaseUrl, path, groupedParams, paramValues, authToken, authentication) {
  const fullPath = path.replace(/\{([^}]+)\}/g, (_, key) => {
    const value = paramValues[`path_${key}`]
    return hasValue(value) ? encodeURIComponent(value) : `{${key}}`
  })
  const url = `${apiBaseUrl.replace(/\/$/, '')}/${fullPath.replace(/^\/+/, '')}`
  const query = new URLSearchParams()
  for (const param of groupedParams.query || []) {
    const schema = param.resolvedSchema || param.schema
    if (schema?.properties) {
      for (const name of Object.keys(schema.properties)) {
        const value = paramValues[`query_${param.name}.${name}`]
        if (hasValue(value)) query.append(param.style === 'deepObject' ? `${param.name}[${name}]` : name, value)
      }
    } else {
      const value = paramValues[`query_${param.name}`]
      if (!hasValue(value)) continue
      if (schema?.type === 'array' && param.explode !== false && !['spaceDelimited', 'pipeDelimited'].includes(param.style)) {
        const values = Array.isArray(value) ? value : String(value).split(',')
        values.forEach(item => query.append(param.name, item))
      } else {
        query.append(param.name, Array.isArray(value) ? value.join(',') : value)
      }
    }
  }
  if (authToken?.trim() && authentication?.type === 'apiKey' && authentication.in === 'query') {
    query.set(authentication.name, authToken.trim())
  }
  return `${url}${query.size ? `?${query}` : ''}`
}

const browserControlledHeaders = new Set([
  'accept-charset', 'accept-encoding', 'access-control-request-headers', 'access-control-request-method',
  'connection', 'content-length', 'cookie', 'cookie2', 'date', 'dnt', 'expect', 'host',
  'keep-alive', 'origin', 'permissions-policy', 'referer', 'te', 'trailer', 'transfer-encoding', 'upgrade', 'via',
])

export function normalizeCustomHeaders(rows = []) {
  if (!Array.isArray(rows)) throw new Error('自定义 Header 格式错误。')
  const seen = new Set()
  return rows.flatMap((row, index) => {
    const key = String(row?.key ?? '').trim()
    const value = String(row?.value ?? '')
    const label = `第 ${index + 1} 个 Header`
    if (!key && !value.trim()) return []
    if (!key || !/^[!#$%&'*+\-.^_`|~\da-z]+$/i.test(key)) {
      throw new Error(`${label} 的名称无效，请使用合法的 HTTP 请求头名称。`)
    }
    const name = key.toLowerCase()
    if (browserControlledHeaders.has(name) || /^(sec-|proxy-)/.test(name)) {
      throw new Error(`${label} 由浏览器控制，不能自定义。`)
    }
    if (seen.has(name)) throw new Error(`${label} 的名称重复（不区分大小写）。`)
    if (/[\r\n\0]/.test(value)) throw new Error(`${label} 的值不能包含换行或空字符。`)
    let normalized
    try {
      normalized = new Headers([[key, value]]).get(key)
    } catch {
      throw new Error(`${label} 的值无效，请对非 HTTP 字符进行编码。`)
    }
    seen.add(name)
    return [{ key, value: normalized }]
  })
}

export function buildRequestHeaders(groupedParams, paramValues, authToken, contentType, authentication, customHeaders = []) {
  const headers = new Headers(tokenHeaders(authToken, authentication))
  if (contentType) headers.set('Content-Type', contentType)
  for (const param of groupedParams.header || []) {
    const value = paramValues[`header_${param.name}`]
    if (hasValue(value)) headers.set(param.name, value)
  }
  for (const { key, value } of customHeaders) headers.set(key, value)
  // FormData must generate its own boundary, even when a header is explicitly configured.
  if (contentType === 'multipart/form-data') headers.delete('Content-Type')
  return Object.fromEntries(headers)
}

export function formEntries(schema, paramValues) {
  return Object.entries(schema?.properties || {}).flatMap(([name, property]) => {
    const value = paramValues[`body_${name}`]
    if (!hasValue(value)) return []
    const values = Array.isArray(value) ? value : [value]
    return values.filter(hasValue).map(item => ({
      key: name, value: item, isFile: property.format === 'binary' || property.items?.format === 'binary',
    }))
  })
}

export function requestContentType(operation) {
  const types = Object.keys(operation?.requestBody?.content || {})
  return types.find(type => type === 'multipart/form-data')
    || types.find(type => type === 'application/x-www-form-urlencoded')
    || types.find(type => type === 'application/json' || type.endsWith('+json'))
    || ''
}
