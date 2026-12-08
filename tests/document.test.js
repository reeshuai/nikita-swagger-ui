import test from 'node:test'
import assert from 'node:assert/strict'
import { normalizeDocument } from '../ui/src/utils/document.js'
import { parseEndpoints, documentUrl, proxyUrl } from '../ui/src/utils/aggregator.js'
import { buildRequestUrl, buildRequestHeaders, formEntries } from '../ui/src/utils/request.js'

const spec = { id: 'one', apiBaseUrls: { dev: 'https://api.example.com' }, swaggerJsonUrl: 'https://docs.example.com/swagger/v1/swagger.json' }

test('upgrades Swagger 2.0 definitions, inherited parameters, body and response schemas', () => {
  const document = normalizeDocument({
    swagger: '2.0', info: { title: 'Legacy API', version: '1' }, host: 'api.example.com', basePath: '/v2', schemes: ['https'],
    definitions: { User: { type: 'object', properties: { id: { type: 'integer' } } } },
    paths: {
      '/users/{id}': {
        parameters: [{ in: 'path', name: 'id', required: true, type: 'integer' }],
        post: { parameters: [{ in: 'body', name: 'body', schema: { $ref: '#/definitions/User' } }],
          responses: { 200: { description: 'OK', schema: { $ref: '#/definitions/User' } } } },
      },
    },
  })
  const operation = document.paths['/users/{id}'].post
  assert.match(document.openapi, /^3\./)
  assert.equal(operation.parameters[0].schema.type, 'integer')
  assert.equal(operation.requestBody.content['application/json'].schema.$ref, '#/components/schemas/User')
  assert.equal(document.servers[0].url, 'https://api.example.com/v2')
  assert.equal(parseEndpoints(document).length, 1)
})

test('merges path-level parameter refs and resolves shared bodies and responses', () => {
  const document = normalizeDocument({
    openapi: '3.0.3', info: { title: 'API', version: '1' },
    components: {
      parameters: { Limit: { in: 'query', name: 'limit', schema: { type: 'integer' } } },
      requestBodies: { Body: { content: { 'application/json': { schema: { type: 'object' } } } } },
      responses: { OK: { description: 'OK' } },
    },
    paths: {
      '/items': {
        summary: 'Items', parameters: [{ $ref: '#/components/parameters/Limit' }],
        servers: [{ url: '/v2' }],
        post: { parameters: [{ in: 'query', name: 'limit', required: true, schema: { type: 'integer' } }],
          requestBody: { $ref: '#/components/requestBodies/Body' }, responses: { 200: { $ref: '#/components/responses/OK' } } },
      },
    },
  })
  const operation = document.paths['/items'].post
  assert.equal(operation.parameters.length, 1)
  assert.equal(operation.parameters[0].required, true)
  assert.equal(operation.responses[200].description, 'OK')
  assert.ok(operation.requestBody.content)
  assert.equal(parseEndpoints(document).length, 1)
})

test('encodes path and query values, retains false and zero, and sends entered header parameters', () => {
  const grouped = {
    query: [{ name: 'q' }, { name: 'active' }, { name: 'page' }, { name: 'tag', schema: { type: 'array' } }],
    header: [{ name: 'X-Tenant' }],
  }
  const values = { path_id: 'a/b ?', query_q: 'hello & world', query_active: false, query_page: 0, query_tag: 'a,b', 'header_X-Tenant': 'tenant-2' }
  const url = new URL(buildRequestUrl('https://api.test/base/', '/users/{id}', grouped, values))
  assert.equal(url.pathname, '/base/users/a%2Fb%20%3F')
  assert.equal(url.searchParams.get('active'), 'false')
  assert.equal(url.searchParams.get('page'), '0')
  assert.deepEqual(url.searchParams.getAll('tag'), ['a', 'b'])
  const headers = buildRequestHeaders(grouped, values, 'service-token', 'application/json')
  assert.equal(headers['x-tenant'], 'tenant-2')
  assert.equal(headers.authorization, 'Bearer service-token')
})

test('routes proxy/direct URLs and keeps the full target query inside the proxy parameter', () => {
  const source = 'https://docs.example.com/swagger/v1/swagger.json'
  assert.equal(documentUrl(spec, 'direct'), source)
  assert.equal(new URL(documentUrl(spec, 'proxy'), 'http://localhost').searchParams.get('source'), source)
  const target = 'https://api.example.com/items?q=a&b=c'
  assert.equal(proxyUrl(spec, 'direct', target), target)
  assert.equal(new URL(proxyUrl(spec, 'proxy', target), 'http://localhost').searchParams.get('url'), target)
  assert.equal(formEntries({ properties: { count: { type: 'integer' } } }, { body_count: 0 })[0].value, 0)
})
