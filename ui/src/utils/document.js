import { upgradeFromTwoToThree } from '@scalar/openapi-upgrader/2.0-to-3.0'
import { HTTP_METHODS } from './aggregator.js'

export function resolveLocalRef(document, input) {
  let value = input
  const visited = new Set()
  while (value?.$ref?.startsWith('#/')) {
    if (visited.has(value.$ref)) break
    visited.add(value.$ref)
    const reference = value.$ref
    const resolved = reference.slice(2).split('/').reduce((current, key) =>
      current?.[decodeURIComponent(key).replace(/~1/g, '/').replace(/~0/g, '~')], document)
    if (!resolved) throw new Error(`Unresolved reference: ${reference}`)
    const { $ref: _Ignored, ...siblings } = value
    value = { ...resolved, ...siblings }
  }
  return value
}

export function normalizeDocument(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('文档内容不是 JSON 对象')
  const document = input.swagger === '2.0' ? upgradeFromTwoToThree(input) : structuredClone(input)
  if (!/^3\.\d+\.\d+/.test(document.openapi || '')) throw new Error('仅支持 Swagger 2.0 和 OpenAPI 3.x JSON 文档')
  if (!document.paths || typeof document.paths !== 'object' || Array.isArray(document.paths)) {
    throw new Error('文档缺少有效的 paths')
  }
  for (const [path, original] of Object.entries(document.paths)) {
    const item = resolveLocalRef(document, original)
    document.paths[path] = item
    for (const method of HTTP_METHODS) {
      const operation = item?.[method]
      if (!operation || typeof operation !== 'object') continue
      const parameters = new Map()
      for (const inputParameter of [...item.parameters || [], ...operation.parameters || []]) {
        const parameter = resolveLocalRef(document, inputParameter)
        parameters.set(`${parameter.in}:${parameter.name}`, parameter)
      }
      operation.parameters = [...parameters.values()]
      if (operation.requestBody) operation.requestBody = resolveLocalRef(document, operation.requestBody)
      if (operation.responses) {
        operation.responses = Object.fromEntries(Object.entries(operation.responses).map(([status, response]) =>
          [status, resolveLocalRef(document, response)]))
      }
      operation.security ??= document.security
    }
  }
  return document
}
