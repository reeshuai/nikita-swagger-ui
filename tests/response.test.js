import test from 'node:test'
import assert from 'node:assert/strict'
import { prepareResponse } from '../ui/src/utils/response.js'

test('formats small JSON and keeps text, malformed JSON and empty responses intact', () => {
  const json = prepareResponse('{"id":1}', 'application/problem+json; charset=utf-8')
  assert.equal(json.text, '{\n  "id": 1\n}')
  assert.equal(json.preview, json.text)
  assert.equal(json.highlight, true)
  assert.equal(json.truncated, false)
  for (const [text, type] of [['hello\nworld', 'text/plain'], ['{"broken":', 'application/json'], ['', 'application/json']]) {
    const response = prepareResponse(text, type)
    assert.equal(response.text, text)
    assert.equal(response.preview, text)
    assert.equal(response.highlight, false)
    assert.equal(response.truncated, false)
  }
})

test('bounds large and many-line previews while keeping the full response for copying and downloading', () => {
  for (const text of [
    JSON.stringify(Array.from({ length: 3221 }, (_, id) => ({ id, name: 'Area'.repeat(60) }))),
    'very long line '.repeat(100000),
    'line\n'.repeat(100000),
  ]) {
    const response = prepareResponse(text, 'application/json')
    assert.equal(response.text, text)
    assert.ok(response.preview.length <= 32 * 1024)
    assert.ok(response.preview.split('\n').length <= 400)
    assert.equal(response.highlight, false)
    assert.equal(response.truncated, true)
  }
})

test('limits previews after JSON formatting expands the response', () => {
  const text = JSON.stringify(Array.from({ length: 5000 }, (_, id) => id))
  const response = prepareResponse(text, 'application/json')
  assert.deepEqual(JSON.parse(response.text), JSON.parse(text))
  assert.equal(response.highlight, false)
  assert.equal(response.truncated, true)
  assert.equal(response.preview.split('\n').length, 400)
})
