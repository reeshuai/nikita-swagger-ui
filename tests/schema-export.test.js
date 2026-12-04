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
  assert.doesNotMatch(ts, /Response200/)
  assert.match(ts, /export interface Node/)
  assert.match(ts, /children\?: Array<Node>;/)
  assert.doesNotThrow(() => stripTypeScriptTypes(ts))
})

test('uses short component names for roots, nested objects, arrays and dictionaries without expanding repeated refs', () => {
  const ref = name => `#/components/schemas/${name}`
  const user = 'Company.Application.Models.User'
  const address = 'Company.Application.Models.Address'
  const schemas = {
    [user]: { type: 'object', required: ['address'], properties: {
      address: { $ref: ref(address), description: 'Shipping address' },
      billing: { $ref: ref(address) },
      history: { type: 'array', items: { $ref: ref(address) } },
      regions: { type: 'object', additionalProperties: { $ref: ref(address) } },
    } },
    [address]: { type: 'object', properties: { city: { type: 'string', description: 'City name' } } },
  }
  const resolve = reference => schemas[reference.slice('#/components/schemas/'.length)]
  const ts = schemaToTypeScript({ $ref: ref(user) }, 'Response200', resolve)
  assert.match(ts, /^export interface User/)
  assert.match(ts, /\/\/ Shipping address\n\s+address: Address;/)
  assert.match(ts, /billing\?: Address;/)
  assert.match(ts, /history\?: Array<Address>;/)
  assert.match(ts, /\[key: string\]: Address;/)
  assert.match(ts, /\/\/ City name\n\s+city\?: string;/)
  assert.equal(ts.match(/export interface Address/g)?.length, 1)
  assert.doesNotMatch(ts, /Company|Response200/)
  assert.doesNotThrow(() => stripTypeScriptTypes(ts))
  const array = schemaToTypeScript({ type: 'array', items: { $ref: ref(user) } }, 'Response200', resolve)
  assert.match(array, /^export type Response200 = Array<User>;/)
  assert.equal(array.match(/export interface Address/g)?.length, 1)
})

test('shortens .NET generic names, assembly metadata and encoded references', () => {
  const user = 'Company.Models.User'
  const page = `Company.Common.PageResult\`1[[${user}, Company.Models, Version=1.0.0.0, Culture=neutral, PublicKeyToken=null]]`
  const result = `Company.Common.Result\`1[[${page}, Company.Common, Version=1.0.0.0]]`
  const schemas = {
    [result]: { type: 'object', properties: { data: { $ref: `#/components/schemas/${page}` } } },
    [page]: { type: 'object', properties: { items: { type: 'array', items: { $ref: `#/components/schemas/${user}` } } } },
    [user]: { type: 'object', properties: { name: { type: 'string' } } },
  }
  const resolve = reference => schemas[decodeURIComponent(reference.slice('#/components/schemas/'.length))]
  const ts = schemaToTypeScript({ $ref: `#/components/schemas/${encodeURIComponent(result)}` }, 'Response200', resolve)
  assert.match(ts, /^export interface ResultPageResultUser/)
  assert.match(ts, /data\?: PageResultUser;/)
  assert.match(ts, /export interface PageResultUser/)
  assert.match(ts, /items\?: Array<User>;/)
  assert.match(ts, /export interface User/)
  assert.doesNotMatch(ts, /Company|Version|Culture|PublicKeyToken|Response200/)
  assert.doesNotThrow(() => stripTypeScriptTypes(ts))
})

test('disambiguates identical short names and preserves recursive and nullable references', () => {
  const first = '#/components/schemas/One.User'
  const second = '#/components/schemas/Two.User'
  const schemas = {
    [first]: { type: 'object', properties: { other: { $ref: second, nullable: true }, self: { $ref: first } } },
    [second]: { type: 'object', properties: { id: { type: 'integer' }, owner: { $ref: first } } },
  }
  const ts = schemaToTypeScript({ $ref: first }, 'Response200', ref => schemas[ref])
  assert.match(ts, /^export interface User/)
  assert.match(ts, /other\?: User2 \| null;/)
  assert.match(ts, /self\?: User;/)
  assert.match(ts, /export interface User2/)
  assert.match(ts, /owner\?: User;/)
  assert.equal(ts.match(/export interface User \{/g)?.length, 1)
  assert.ok(ts.length < 300)
  assert.doesNotThrow(() => stripTypeScriptTypes(ts))
})

test('accepts Java, Go, Rust, Python and Node schema naming conventions', () => {
  const names = [
    ['com.example.UserDto', 'UserDto'],
    ['com.example.Result<com.example.UserDto>', 'ResultUserDto'],
    ['com.example.Map\u00abstring,com.example.UserDto\u00bb', 'MapstringUserDto'],
    ['models.User', 'User'],
    ['response.Response-models.User', 'ResponseUser'],
    ['models.Response[models.User]', 'ResponseUser'],
    ['api::models::User', 'User'],
    ['PaginatedResponse_User', 'PaginatedResponse_User'],
    ['Page_User_', 'Page_User_'],
    ['app.models.User', 'User'],
    ['CreateUserInput', 'CreateUserInput'],
  ]
  for (const [source, expected] of names) {
    const reference = `#/components/schemas/${encodeURIComponent(source)}`
    const ts = schemaToTypeScript({ $ref: reference }, 'Response200', ref => ref === reference ? {
      type: 'object', properties: { id: { type: 'integer', description: 'Identifier' } },
    } : null)
    assert.ok(ts.startsWith(`export interface ${expected} {`), ts)
    assert.match(ts, /\/\/ Identifier\n\s+id\?: number;/)
    assert.doesNotThrow(() => stripTypeScriptTypes(ts))
  }
})

test('falls back to native any for unresolved references, unusable names and unsupported schemas', () => {
  const broken = '#/components/schemas/Unknown'
  for (const resolve of [undefined, () => null, () => { throw new URIError('Bad reference') }]) {
    assert.equal(schemaToTypeScript({ $ref: broken }, 'Response200', resolve), 'export type Response200 = any;')
  }
  for (const source of ['???', '\u4e2d\u6587', 'Models.Result<', 'Models.Result[[User]', '']) {
    const ts = schemaToTypeScript({ $ref: `#/components/schemas/${source}` }, 'Response200', () => ({
      type: 'object', properties: { id: { type: 'integer' } },
    }))
    assert.equal(ts, 'export type Response200 = any;')
  }
  const ts = schemaToTypeScript({
    type: 'object', properties: {
      missing: { $ref: broken },
      badName: { $ref: '#/components/schemas/???' },
      open: {},
      untyped: true,
      unsupported: { type: 'custom' },
    },
  }, 'Result', ref => ref.endsWith('???') ? { type: 'object' } : null)
  for (const name of ['missing', 'badName', 'open', 'untyped', 'unsupported']) assert.ok(ts.includes(`${name}?: any;`), ts)
  assert.doesNotMatch(ts, /unknown|\bAny\b/)
  assert.doesNotThrow(() => stripTypeScriptTypes(ts))
  const cycle = schemaToTypeScript({ $ref: '#/components/schemas/Loop' }, 'Response200', () => ({ $ref: '#/components/schemas/Loop' }))
  assert.equal(cycle, 'export type Response200 = any;')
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
