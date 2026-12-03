import { useMemo } from 'react'

export function useSchemaResolver(apiData) {
  return useMemo(() => {
    function resolveRef(ref) {
      if (!ref?.startsWith('#/')) return null
      return ref.slice(2).split('/').reduce((value, key) =>
        value?.[decodeURIComponent(key).replace(/~1/g, '/').replace(/~0/g, '~')], apiData) || null
    }
    function resolveSchema(schema, visited = new Set()) {
      if (!schema || typeof schema !== 'object') return null
      if (schema.$ref) {
        if (visited.has(schema.$ref)) return schema
        const reference = resolveRef(schema.$ref)
        if (!reference) return schema
        const nextVisited = new Set(visited).add(schema.$ref)
        const { $ref: _Ignored, ...siblings } = schema
        return resolveSchema({ ...reference, ...siblings }, nextVisited)
      }
      let result = { ...schema }
      if (schema.allOf) {
        const parts = schema.allOf.map(part => resolveSchema(part, new Set(visited))).filter(Boolean)
        result = parts.reduce((combined, part) => ({
          ...combined, ...part,
          properties: { ...combined.properties, ...part.properties },
          required: [...new Set([...combined.required || [], ...part.required || []])],
        }), result)
        delete result.allOf
      }
      if (result.properties) {
        result.type ||= 'object'
        result.properties = Object.fromEntries(Object.entries(result.properties).map(([key, property]) =>
          [key, resolveSchema(property, new Set(visited))]))
      }
      if (result.items) result.items = resolveSchema(result.items, new Set(visited))
      return result
    }
    function getSchemaExample(schema, depth = 0) {
      if (!schema || depth > 12) return null
      if (schema.example !== undefined) return schema.example
      if (schema.default !== undefined) return schema.default
      if (schema.enum?.length) return schema.enum[0]
      if (schema.properties) {
        return Object.fromEntries(Object.entries(schema.properties).map(([key, property]) =>
          [key, getSchemaExample(property, depth + 1) ?? '']))
      }
      if (schema.type === 'array') return [getSchemaExample(schema.items, depth + 1) ?? {}]
      if (schema.type === 'string') return 'string'
      if (schema.type === 'integer' || schema.type === 'number') return 0
      if (schema.type === 'boolean') return true
      return null
    }
    return { resolveRef, resolveSchema, getSchemaExample }
  }, [apiData])
}

export default useSchemaResolver
