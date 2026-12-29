import test from 'node:test'
import assert from 'node:assert/strict'
import { buildRequestHeaders, normalizeCustomHeaders } from '../ui/src/utils/request.js'

test('custom headers normalize whitespace, ignore blank rows and preserve empty values', () => {
  assert.deepEqual(normalizeCustomHeaders([
    { key: ' X-Tenant ', value: ' tenant "alpha"\\beta\'s ' },
    { key: '', value: ' ' },
    { key: 'X-Empty', value: '' },
    { key: 'X-Zero', value: 0 },
  ]), [
    { key: 'X-Tenant', value: 'tenant "alpha"\\beta\'s' },
    { key: 'X-Empty', value: '' },
    { key: 'X-Zero', value: '0' },
  ])
  assert.deepEqual(normalizeCustomHeaders(), [])
})

test('custom headers reject invalid names, duplicate names, browser-controlled headers and unsafe values', () => {
  for (const key of ['', 'Bad Name', 'Bad:Name', '中文', 'X-Tenant\nInjected']) {
    assert.throws(() => normalizeCustomHeaders([{ key, value: 'value' }]), /名称无效/)
  }
  for (const key of ['Host', 'Cookie', 'Content-Length', 'Origin', 'SEC-Fetch-Site', 'Proxy-Authorization']) {
    assert.throws(() => normalizeCustomHeaders([{ key, value: 'value' }]), /浏览器控制/)
  }
  for (const value of ['first\r\nX-Injected: yes', 'first\nsecond', 'null\0byte', '中文']) {
    assert.throws(() => normalizeCustomHeaders([{ key: 'X-Test', value }]), /值/)
  }
  assert.throws(() => normalizeCustomHeaders([
    { key: 'X-Tenant', value: 'one' }, { key: 'x-tenant', value: 'two' },
  ]), /名称重复/)
  assert.throws(() => normalizeCustomHeaders({}), /格式错误/)
})

test('custom headers override token and operation headers case-insensitively', () => {
  const headers = buildRequestHeaders(
    { header: [{ name: 'X-Tenant' }] }, { 'header_X-Tenant': 'operation' }, 'token', 'application/json',
    { type: 'http', scheme: 'bearer' }, [
      { key: 'AUTHORIZATION', value: 'ApiKey custom' },
      { key: 'x-tenant', value: 'custom' },
      { key: 'Accept', value: 'text/event-stream' },
      { key: 'X-Empty', value: '' },
    ],
  )
  assert.deepEqual(headers, {
    accept: 'text/event-stream', authorization: 'ApiKey custom', 'content-type': 'application/json',
    'x-empty': '', 'x-tenant': 'custom',
  })
})

test('multipart headers never override the runtime-generated boundary', () => {
  const headers = buildRequestHeaders(
    { header: [{ name: 'Content-Type' }] }, { 'header_Content-Type': 'invalid boundary' },
    '', 'multipart/form-data', null,
    [{ key: 'CONTENT-TYPE', value: 'application/json' }, { key: 'X-Tenant', value: 'custom' }],
  )
  assert.deepEqual(headers, { 'x-tenant': 'custom' })
  assert.equal(buildRequestHeaders({}, {}, '', 'application/json', null,
    [{ key: 'Content-Type', value: 'application/problem+json' }])['content-type'], 'application/problem+json')
})
