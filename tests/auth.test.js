import test from 'node:test'
import assert from 'node:assert/strict'
import { getTokenAuthentication } from '../ui/src/utils/auth.js'
import { normalizeDocument } from '../ui/src/utils/document.js'
import { buildRequestHeaders, buildRequestUrl } from '../ui/src/utils/request.js'

function documentWith(scheme) {
  return { components: { securitySchemes: { CustomTokenAuth: scheme } }, security: [{ CustomTokenAuth: [] }] }
}

test('API keys use the declared header verbatim, including Authorization', () => {
  for (const name of ['Authorization', 'X-API-Key']) {
    const auth = getTokenAuthentication(documentWith({ type: 'apiKey', in: 'header', name }))
    const headers = buildRequestHeaders({}, {}, 'raw-token', '', auth)
    assert.deepEqual(headers, { [name.toLowerCase()]: 'raw-token' })
    assert.equal(buildRequestHeaders({}, {}, 'Bearer explicit-token', '', auth)[name.toLowerCase()], 'Bearer explicit-token')
  }
})

test('query API keys are encoded in the target URL without an Authorization header', () => {
  const auth = getTokenAuthentication(documentWith({ type: 'apiKey', in: 'query', name: 'api_key' }))
  const url = new URL(buildRequestUrl('https://api.test', '/items/{id}', { query: [{ name: 'q' }] },
    { path_id: 'one', query_q: 'filter' }, 'a+b/& token', auth))
  assert.equal(url.pathname, '/items/one')
  assert.equal(url.searchParams.get('q'), 'filter')
  assert.equal(url.searchParams.get('api_key'), 'a+b/& token')
  assert.deepEqual(buildRequestHeaders({}, {}, 'a+b/& token', '', auth), {})
})

test('Bearer credentials get exactly one prefix, while documents without schemes remain compatible', () => {
  const auth = getTokenAuthentication(documentWith({ type: 'http', scheme: 'bearer' }))
  assert.equal(buildRequestHeaders({}, {}, 'token', '', auth).authorization, 'Bearer token')
  assert.equal(buildRequestHeaders({}, {}, 'Bearer token', '', auth).authorization, 'Bearer token')
  assert.equal(buildRequestHeaders({}, {}, 'token', '', getTokenAuthentication({})).authorization, 'Bearer token')
})

test('operation authentication overrides global settings and explicit public operations omit credentials', () => {
  const document = documentWith({ type: 'apiKey', in: 'header', name: 'X-API-Key' })
  document.components.securitySchemes.BearerAuth = { type: 'http', scheme: 'bearer' }
  const auth = getTokenAuthentication(document, { security: [{ BearerAuth: [] }] })
  assert.equal(buildRequestHeaders({}, {}, 'token', '', auth).authorization, 'Bearer token')
  assert.deepEqual(buildRequestHeaders({}, {}, 'token', '', getTokenAuthentication(document, { security: [] })), {})
  assert.deepEqual(buildRequestHeaders({}, {}, 'token', '', getTokenAuthentication(document, { security: [{}] })), {})
})

test('Swagger 2.0 API keys survive document normalization and support references', () => {
  const document = normalizeDocument({
    swagger: '2.0', info: { title: 'Legacy', version: '1' },
    securityDefinitions: { CustomTokenAuth: { type: 'apiKey', in: 'header', name: 'Authorization' } },
    security: [{ CustomTokenAuth: [] }], paths: { '/items': { get: { responses: { 200: { description: 'OK' } } } } },
  })
  const auth = getTokenAuthentication(document, document.paths['/items'].get)
  assert.equal(buildRequestHeaders({}, {}, 'legacy-token', '', auth).authorization, 'legacy-token')
  document.components.securitySchemes.Alias = { $ref: '#/components/securitySchemes/CustomTokenAuth' }
  assert.equal(getTokenAuthentication(document, { security: [{ Alias: [] }] }).name, 'Authorization')
})

test('unsupported or unresolved schemes do not accidentally turn into Bearer credentials', () => {
  for (const scheme of [{ type: 'http', scheme: 'basic' }, { $ref: '#/components/securitySchemes/Missing' }]) {
    const auth = getTokenAuthentication(documentWith(scheme))
    assert.equal(auth, null)
    assert.deepEqual(buildRequestHeaders({}, {}, 'token', '', auth), {})
  }
})
