import test from 'node:test'
import assert from 'node:assert/strict'
import { stripTypeScriptTypes } from 'node:module'
import { parametersExportSchema, schemaToJson, schemaToTypeScript } from '../ui/src/utils/schemaExport.js'

const schema = {
  type: 'object', required: ['id', 'tags'],
  properties: {
    id: { type: 'integer', format: 'int64', description: 'Resource identifier', example: 0 },
    active: { type: 'boolean', description: 'Whether enabled', default: false },
    tags: { type: 'array', description: 'Labels', items: { type: 'object', required: ['name'], properties: {
      name: { type: 'string', description: 'Label name' },
    } } },
    'display-name': { type: 'string', description: 'First line\r\nSecond line', nullable: true },
    state: { type: 'string', enum: ['open', 'closed'] },
  },
}

test('JSONC exports nested field types and descriptions while preserving examples and defaults', () => {
  const exported = schemaToJson(schema)
  assert.match(exported, /\/\/ integer \(int64\) - Resource identifier\n\s+"id": 0/)
  assert.match(exported, /\/\/ boolean - Whether enabled\n\s+"active": false/)
  assert.match(exported, /\/\/ array<object> - Labels/)
  assert.match(exported, /\/\/ string - Label name/)
  assert.match(exported, /\/\/ string \| null - First line Second line/)
  // Only standalone comment lines are emitted; string values can contain URLs.
  const value = JSON.parse(exported.split('\n').filter(line => !line.trim().startsWith('//')).join('\n'))
  assert.deepEqual(value, { id: 0, active: false, tags: [{ name: 'string' }], 'display-name': 'string', state: 'open' })
})

test('TypeScript exports required fields, optional fields, nested arrays, enums and safe descriptions', () => {
  const exported = schemaToTypeScript(schema, 'RequestBody')
  assert.match(exported, /^export interface RequestBody/)
  assert.match(exported, /\/\/ Resource identifier\n\s+id: number;/)
  assert.match(exported, /active\?: boolean;/)
  assert.match(exported, /tags: Array<\{\n\s+\/\/ Label name\n\s+name: string;/)
  assert.match(exported, /\/\/ First line\n\s+\/\/ Second line\n\s+"display-name"\?: string \| null;/)
  assert.match(exported, /state\?: "open" \| "closed";/)
  assert.doesNotThrow(() => stripTypeScriptTypes(exported))
})

test('parameter exports keep locations and required flags separate for identically named fields', () => {
  const exportedSchema = parametersExportSchema({
    path: [{ name: 'id', required: true, description: 'Path ID', resolvedSchema: { type: 'string' } }],
    query: [{ name: 'id', description: 'Query ID', resolvedSchema: { type: 'integer' }, example: 3 }],
  })
  const json = schemaToJson(exportedSchema)
  assert.match(json, /\/\/ string - Path ID/)
  assert.match(json, /\/\/ integer - Query ID\n\s+"id": 3/)
  const ts = schemaToTypeScript(exportedSchema, 'RequestParameters')
  assert.match(ts, /path: \{\n\s+\/\/ Path ID\n\s+id: string;/)
  assert.match(ts, /query\?: \{\n\s+\/\/ Query ID\n\s+id\?: number;/)
  assert.doesNotThrow(() => stripTypeScriptTypes(ts))
})

test('recursive references produce finite JSONC and declared TypeScript interfaces', () => {
  const node = { type: 'object', properties: {
    label: { type: 'string', description: 'Node label' },
    children: { type: 'array', items: { $ref: '#/components/schemas/Node' } },
  } }
  const resolveRef = ref => ref === '#/components/schemas/Node' ? node : null
  const input = { $ref: '#/components/schemas/Node' }
  const json = schemaToJson(input, resolveRef)
  assert.match(json, /\/\/ string - Node label/)
  assert.match(json, /"children": \[\n\s+null/)
  assert.ok(json.length < 1000)
  const ts = schemaToTypeScript(input, 'Response200', resolveRef)
  assert.match(ts, /export type Response200 = Node;/)
  assert.match(ts, /export interface Node/)
  assert.match(ts, /children\?: Array<Node>;/)
  assert.doesNotThrow(() => stripTypeScriptTypes(ts))
})

test('exports nullable roots, unions, dictionaries, multipart binary fields and unresolved refs', () => {
  const inputs = [
    { type: 'object', nullable: true, properties: { id: { type: 'string' } } },
    { oneOf: [{ type: 'string' }, { type: 'integer' }, { type: 'null' }] },
    { allOf: [{ type: 'object', properties: { id: { type: 'string' } } }, { type: 'object', properties: { count: { type: 'integer' } } }] },
    { type: 'array', items: { type: ['string', 'null'] } },
    { type: ['array', 'null'], items: { type: 'object', properties: { id: { type: 'integer', description: 'Item ID' } } } },
    { type: 'object', additionalProperties: { type: 'integer' }, properties: { label: { type: 'string' } } },
    { type: 'object', properties: { file: { type: 'string', format: 'binary', description: 'Upload file' } } },
    { $ref: '#/components/schemas/Unknown' },
    true, false,
  ]
  for (const input of inputs) {
    const ts = schemaToTypeScript(input, 'Response200')
    assert.doesNotThrow(() => stripTypeScriptTypes(ts), ts)
    assert.doesNotThrow(() => JSON.parse(schemaToJson(input).split('\n').filter(line => !line.trim().startsWith('//')).join('\n')))
  }
  assert.match(schemaToTypeScript(inputs[0]), /^export type ApiData = \{[\s\S]*\} \| null;/)
  assert.match(schemaToTypeScript(inputs[6]), /\/\/ Upload file\n\s+file\?: Blob;/)
  assert.match(schemaToJson(inputs[4]), /\/\/ integer - Item ID/)
  assert.equal(schemaToJson({ allOf: [{ type: 'integer', default: 5 }] }), '5')
})
