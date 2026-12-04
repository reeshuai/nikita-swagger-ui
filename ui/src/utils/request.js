function hasValue(value) {
  return value !== undefined && value !== null && value !== ''
}

export function buildRequestUrl(apiBaseUrl, path, groupedParams, paramValues) {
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
  return `${url}${query.size ? `?${query}` : ''}`
}

export function buildRequestHeaders(groupedParams, paramValues, authToken, contentType) {
  const headers = new Headers()
  if (contentType) headers.set('Content-Type', contentType)
  if (authToken) headers.set('Authorization', `Bearer ${authToken}`)
  for (const param of groupedParams.header || []) {
    const value = paramValues[`header_${param.name}`]
    if (hasValue(value)) headers.set(param.name, value)
  }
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
