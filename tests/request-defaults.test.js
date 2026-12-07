import test from 'node:test'
import assert from 'node:assert/strict'
import { defaultParamValues, formatRequestParams } from '../ui/src/utils/request.js'

test('copying parameters groups locations, keeps exact values and copies form file names', () => {
  const values = {
    path_id: 'item-1', query_page: 0, query_active: false, 'query_filter.name': 'hello',
    'header_X-Tenant': 'tenant', body_note: 'note', body_files: [new File(['one'], 'first.txt'), new File(['two'], 'second.txt')],
  }
  assert.deepEqual(JSON.parse(formatRequestParams(values)), {
    path: { id: 'item-1' }, query: { page: 0, active: false, 'filter.name': 'hello' }, header: { 'X-Tenant': 'tenant' },
  })
  assert.deepEqual(JSON.parse(formatRequestParams(values, 'body')), { note: 'note', files: ['first.txt', 'second.txt'] })
})

test('request defaults preserve zero and false, prefer defaults, and leave unspecified values empty', () => {
  assert.deepEqual(defaultParamValues({
    path: [{ name: 'id', example: 'example-id', schema: { type: 'string' } }],
    query: [
      { name: 'count', example: 10, schema: { type: 'integer', default: 0 } },
      { name: 'active', schema: { type: 'boolean', default: false } },
      { name: 'tags', schema: { type: 'array', example: ['one', 'two'] } },
      { name: 'search', schema: { type: 'string' } },
      { name: 'version', examples: { first: { value: 'v1' } }, schema: { type: 'string' } },
    ],
    header: [{ name: 'X-Tenant', schema: { type: 'string', default: 'default-tenant' } }],
  }), {
    path_id: 'example-id', query_count: '0', query_active: 'false', query_tags: 'one,two', query_version: 'v1',
    'header_X-Tenant': 'default-tenant',
  })
})

test('nested and form defaults match input keys and never restore file paths', () => {
  const formSchema = { properties: {
    file: { type: 'string', format: 'binary', example: 'private.txt' },
    files: { type: 'array', items: { type: 'string', format: 'binary' }, default: ['private.txt'] },
    note: { type: 'string', default: 'default note' },
    enabled: { type: 'boolean', default: true },
  } }
  const grouped = { query: [{ name: 'filter', resolvedSchema: {
    type: 'object', example: { page: 2 }, properties: {
      page: { type: 'integer' }, active: { type: 'boolean', default: false },
    },
  } }] }
  assert.deepEqual(defaultParamValues(grouped, formSchema), {
    'query_filter.page': '2', 'query_filter.active': 'false', body_note: 'default note', body_enabled: 'true',
  })
})
