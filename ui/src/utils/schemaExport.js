const MAX_DEPTH = 24
const indent = depth => '  '.repeat(depth)
const commentText = value => String(value ?? '').replace(/[\r\n\u2028\u2029]+/g, ' ').trim()
const propertyName = name => /^[a-zA-Z_$][\w$]*$/.test(name) ? name : JSON.stringify(name)

function referenceTarget(ref, resolveRef) {
  if (typeof ref !== 'string' || typeof resolveRef !== 'function') return null
  try {
    const target = resolveRef(ref)
    return target !== null && (typeof target === 'object' || typeof target === 'boolean') ? target : null
  } catch {
    return null
  }
}

function dereference(schema, resolveRef, visited = new Set()) {
  if (!schema?.$ref || visited.has(schema.$ref)) return schema
  const target = referenceTarget(schema.$ref, resolveRef)
  if (target === null) return schema
  if (typeof target === 'boolean') return target
  const { $ref, ...siblings } = schema
  return dereference({ ...target, ...siblings }, resolveRef, new Set(visited).add($ref))
}

function mergeAllOf(schema, resolveRef) {
  if (!schema?.allOf) return schema
  return schema.allOf.reduce((result, part) => {
    const resolved = dereference(part, resolveRef)
    return {
      ...result, ...resolved,
      ...(result.properties || resolved?.properties ? { properties: { ...result.properties, ...resolved?.properties } } : {}),
      required: [...new Set([...result.required || [], ...resolved?.required || []])],
    }
  }, { ...schema, allOf: undefined })
}

function shortTypeName(value, recursion = 0) {
  if (recursion > MAX_DEPTH) return ''
  value = value.trim().replaceAll('\u00ab', '<').replaceAll('\u00bb', '>')
  const start = value.search(/`[0-9]+|[<[]/)
  const base = (start < 0 ? value.split(',')[0] : value.slice(0, start))
    .split('-').map(part => part.trim().split(/::|[.+/]/).at(-1)).join('')
  if (start < 0) return base
  const open = value.slice(start).search(/[<[]/) + start
  if (open < start) return base
  const args = []
  // Reflection names wrap each generic argument to separate its assembly metadata.
  let depth = 0
  let closed = false
  let argumentStart = open + 1
  for (let index = open + 1; index < value.length; index++) {
    const character = value[index]
    if (character === '[' || character === '<') depth++
    if (character === ']' || character === '>') {
      if (depth === 0) {
        args.push(value.slice(argumentStart, index))
        closed = true
        break
      }
      depth--
    }
    if (character === ',' && depth === 0) {
      args.push(value.slice(argumentStart, index))
      argumentStart = index + 1
    }
  }
  if (!closed) return ''
  const argumentsNames = args.filter(argument => argument.trim()).map(argument => {
    const trimmed = argument.trim()
    return shortTypeName(trimmed.startsWith('[') && trimmed.endsWith(']') ? trimmed.slice(1, -1) : trimmed, recursion + 1)
  })
  if (argumentsNames.some(name => !name)) return ''
  return `${base}${argumentsNames.join('')}${value.slice(open, open + 2) === '[]' ? 'Array' : ''}`
}

function referenceName(ref) {
  if (typeof ref !== 'string') return ''
  const segment = ref.split('/').at(-1)
  let decoded = segment
  try { decoded = decodeURIComponent(segment) } catch { /* Keep malformed names usable. */ }
  return shortTypeName(decoded.replace(/~1/g, '/').replace(/~0/g, '~'))
}

function jsonType(schema, depth = 0) {
  if (schema === false) return 'never'
  if (!schema || schema === true || depth > MAX_DEPTH) return 'unknown'
  if (schema.$ref) return schema.$ref.split('/').at(-1)
  const alternatives = schema.oneOf || schema.anyOf
  const types = Array.isArray(schema.type) ? schema.type : [schema.type]
  let type = alternatives
    ? alternatives.map(part => jsonType(part, depth + 1)).join(' | ')
    : types.map(type => type === 'array' ? `array<${jsonType(schema.items, depth + 1)}>`
      : type || (schema.properties || schema.additionalProperties ? 'object' : 'unknown')).join(' | ')
  if (schema.format) type += ` (${schema.format})`
  if (schema.nullable && !type.split(' | ').includes('null')) type += ' | null'
  return type
}

export function parametersExportSchema(groupedParams) {
  return {
    type: 'object',
    properties: Object.fromEntries(Object.entries(groupedParams).map(([location, parameters]) => [location, {
      type: 'object',
      required: parameters.filter(parameter => parameter.required).map(parameter => parameter.name),
      properties: Object.fromEntries(parameters.map(parameter => [parameter.name, {
        ...parameter.schema || parameter.resolvedSchema || { type: 'string' },
        ...(parameter.description !== undefined ? { description: parameter.description } : {}),
        ...(parameter.example !== undefined ? { example: parameter.example } : {}),
      }])),
    }])),
    required: Object.entries(groupedParams).filter(([, parameters]) => parameters.some(parameter => parameter.required)).map(([location]) => location),
  }
}

export function schemaToJson(schema, resolveRef) {
  function render(input, depth, visited = new Set(), suppliedExample) {
    if (!input || depth > MAX_DEPTH) return 'null'
    if (input.$ref && visited.has(input.$ref)) return 'null'
    const nextVisited = input.$ref ? new Set(visited).add(input.$ref) : visited
    let current = mergeAllOf(dereference(input, resolveRef), resolveRef)
    const alternative = current?.oneOf?.[0] || current?.anyOf?.[0]
    if (alternative) current = { ...current, ...mergeAllOf(dereference(alternative, resolveRef), resolveRef) }
    if (Array.isArray(current?.type)) current = { ...current, type: current.type.find(type => type !== 'null') || 'null' }
    const example = suppliedExample !== undefined ? suppliedExample
      : current?.example !== undefined ? current.example
        : current?.default !== undefined ? current.default
          : current?.const !== undefined ? current.const : current?.enum?.[0]
    if (example === null) return 'null'
    if (current?.properties) {
      const fields = Object.entries(current.properties).map(([name, property]) => {
        const resolved = mergeAllOf(dereference(property, resolveRef), resolveRef)
        const description = commentText(resolved?.description)
        const annotation = `${jsonType(resolved)}${description ? ` - ${description}` : ''}`
        const value = render(property, depth + 1, nextVisited, example && Object.hasOwn(example, name) ? example[name] : undefined)
        return `${indent(depth + 1)}// ${annotation}\n${indent(depth + 1)}${JSON.stringify(name)}: ${value}`
      })
      return fields.length ? `{\n${fields.join(',\n')}\n${indent(depth)}}` : '{}'
    }
    if (current?.type === 'array') {
      if (Array.isArray(example) && !example.length) return '[]'
      const values = Array.isArray(example) ? example : [undefined]
      return `[\n${values.map(value => `${indent(depth + 1)}${render(current.items, depth + 1, nextVisited, value)}`).join(',\n')}\n${indent(depth)}]`
    }
    if (example !== undefined) return JSON.stringify(example) ?? 'null'
    const type = Array.isArray(current?.type) ? current.type.find(value => value !== 'null') : current?.type
    if (type === 'string') return JSON.stringify(current.format === 'binary' ? '<binary>' : 'string')
    if (type === 'number' || type === 'integer') return '0'
    if (type === 'boolean') return 'true'
    if (type === 'object' || current?.additionalProperties) return '{}'
    return 'null'
  }
  const description = commentText(schema?.description)
  return `${description ? `// ${jsonType(schema)} - ${description}\n` : ''}${render(schema, 0)}`
}

export function schemaToTypeScript(schema, name = 'ApiData', resolveRef) {
  const usedNames = new Set(['Array', 'Record', 'Blob'])
  const references = new Map()
  const definitions = []
  function typeName(value) {
    if (typeof value !== 'string' || !value || !/[a-zA-Z0-9_$]/.test(value)) return null
    const normalized = value.replace(/[^a-zA-Z0-9_$]/g, '_')
    const reserved = /^(?:class|interface|type|enum|export|import|default|function|const|let|var|new|return|extends|implements|private|public|protected|static|void|null|true|false|number|string|boolean|unknown|never|any|object|symbol|bigint|undefined|await|yield|break|case|catch|continue|debugger|delete|do|else|finally|for|if|in|instanceof|switch|throw|try|typeof|while|with)$/
    const base = /^[a-zA-Z_$]/.test(normalized) && !reserved.test(normalized) ? normalized : `Api_${normalized}`
    let result = base
    for (let index = 2; usedNames.has(result); index++) result = `${base}${index}`
    usedNames.add(result)
    return result
  }
  function descriptionComment(description, depth) {
    return description ? String(description).split(/[\r\n\u2028\u2029]+/).map(line => `${indent(depth)}// ${line.trim()}\n`).join('') : ''
  }
  function render(current, depth = 0) {
    if (current === false) return 'never'
    if (!current || current === true || depth > MAX_DEPTH) return 'any'
    if (current.type === 'null') return 'null'
    if (current.$ref) {
      if (!references.has(current.$ref)) {
        const target = referenceTarget(current.$ref, resolveRef)
        if (target === null) return 'any'
        if (target?.$ref && dereference(current, resolveRef)?.$ref) return 'any'
        const name = typeName(referenceName(current.$ref))
        if (!name) return 'any'
        references.set(current.$ref, name)
        definitions.push({ name, schema: target })
      }
      return `${references.get(current.$ref)}${current.nullable ? ' | null' : ''}`
    }
    let type
    if (current.const !== undefined) {
      type = JSON.stringify(current.const)
    } else if (current.enum?.length) {
      type = current.enum.map(value => JSON.stringify(value)).join(' | ')
    } else if (current.oneOf || current.anyOf || current.allOf) {
      const parts = current.oneOf || current.anyOf || current.allOf
      const combined = parts.map(part => `(${render(part, depth + 1)})`).join(current.allOf ? ' & ' : ' | ')
      const { oneOf: _oneOf, anyOf: _anyOf, allOf: _allOf, ...siblings } = current
      type = current.properties ? `(${combined}) & ${render(siblings, depth + 1)}` : combined
    } else if (Array.isArray(current.type)) {
      type = current.type.map(value => render({ ...current, type: value }, depth + 1)).join(' | ')
    } else if (current.type === 'array') {
      type = `Array<${render(current.items, depth + 1)}>`
    } else if (current.type === 'object' || current.properties || current.additionalProperties) {
      const properties = Object.entries(current.properties || {})
      const fields = properties.map(([field, property]) => {
        const description = property?.description ?? dereference(property, resolveRef)?.description
        return `${descriptionComment(description, depth + 1)}${indent(depth + 1)}${property?.readOnly ? 'readonly ' : ''}${propertyName(field)}${current.required?.includes(field) ? '' : '?'}: ${render(property, depth + 1)};`
      })
      if (current.additionalProperties) {
        // Named fields may have types different from the additional properties.
        const extraType = current.additionalProperties === true ? 'any' : render(current.additionalProperties, depth + 1)
        const possibleTypes = [extraType, ...properties.map(([, property]) => render(property, depth + 1))]
        if (properties.some(([field]) => !current.required?.includes(field))) possibleTypes.push('undefined')
        fields.push(`${indent(depth + 1)}[key: string]: ${[...new Set(possibleTypes)].join(' | ')};`)
      }
      type = fields.length ? `{\n${fields.join('\n')}\n${indent(depth)}}` : 'Record<string, any>'
    } else if (current.type === 'integer' || current.type === 'number') type = 'number'
    else if (current.type === 'string' && current.format === 'binary') type = 'Blob'
    else if (['string', 'boolean', 'null'].includes(current.type)) type = current.type
    else type = 'any'
    return current.nullable && type !== 'null' ? `${type} | null` : type
  }
  function declaration(current, declarationName) {
    const type = render(current)
    const isObject = type.startsWith('{\n') && type.endsWith('}')
    return `${descriptionComment(current?.description, 0)}export ${isObject ? 'interface' : 'type'} ${declarationName}${isObject ? ' ' : ' = '}${type}${isObject ? '' : ';'}`
  }
  const root = schema?.$ref ? dereference(schema, resolveRef) : schema
  const rootName = typeName(schema?.$ref && !root?.$ref ? referenceName(schema.$ref) : name)
  if (!rootName) return `export type ${typeName(name) || typeName('ApiData')} = any;`
  if (schema?.$ref && !root?.$ref) references.set(schema.$ref, rootName)
  const result = [declaration(root, rootName)]
  for (let index = 0; index < definitions.length; index++) {
    result.push(declaration(definitions[index].schema, definitions[index].name))
  }
  return result.join('\n\n')
}
