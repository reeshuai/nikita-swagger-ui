import test from 'node:test'
import assert from 'node:assert/strict'
import { isEventStream, prepareResponse, readTextStream } from '../ui/src/utils/response.js'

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

test('recognizes SSE media types and previews the latest events without modifying the full stream', () => {
  assert.equal(isEventStream('Text/Event-Stream; charset=utf-8'), true)
  for (const type of ['', 'application/json', 'text/event-stream-extra']) assert.equal(isEventStream(type), false)
  const text = ': heartbeat\r\n\r\n' + Array.from({ length: 2000 }, (_, id) => `id: ${id}\ndata: {"text":"你好 ${id}"}\n\n`).join('')
  const response = prepareResponse(text, 'text/event-stream; charset=utf-8')
  assert.equal(response.text, text)
  assert.equal(response.highlight, false)
  assert.equal(response.truncated, true)
  assert.ok(response.preview.endsWith('id: 1999\ndata: {"text":"你好 1999"}\n\n'))
  assert.ok(response.preview.length <= 32 * 1024)
  assert.ok(response.preview.split('\n').length <= 400)
})

test('decodes SSE incrementally across UTF-8 boundaries and preserves all event fields', async () => {
  const text = ': 心跳\r\nid: 1\r\nevent: message\r\ndata: 你好 🌍\r\ndata: second line\r\n\r\ndata: [DONE]\n\n'
  const bytes = new TextEncoder().encode(text)
  const stream = new ReadableStream({
    start(controller) {
      for (const byte of bytes) controller.enqueue(Uint8Array.of(byte))
      controller.close()
    },
  })
  const chunks = []
  await readTextStream(stream, { onChunk: chunk => chunks.push(chunk) })
  assert.equal(chunks.join(''), text)
  assert.equal(chunks.join('').includes('\uFFFD'), false)
  assert.equal(stream.locked, false)
  const empty = []
  await readTextStream(null, { onChunk: chunk => empty.push(chunk) })
  assert.deepEqual(empty, [])
})

test('stopping a pending stream cancels its reader and keeps already decoded chunks', async () => {
  const controller = new AbortController()
  let cancelled = false
  const chunks = []
  const stream = new ReadableStream({
    start(source) { source.enqueue(new TextEncoder().encode('data: first\n\n')) },
    cancel() { cancelled = true },
  })
  const reading = readTextStream(stream, {
    signal: controller.signal,
    onChunk(chunk) { chunks.push(chunk); queueMicrotask(() => controller.abort()) },
  })
  await assert.rejects(reading, { name: 'AbortError' })
  assert.deepEqual(chunks, ['data: first\n\n'])
  assert.equal(cancelled, true)
  assert.equal(stream.locked, false)
})

test('stream read failures preserve received text and release the reader', async () => {
  let source
  const stream = new ReadableStream({ start(controller) { source = controller } })
  const chunks = []
  const reading = readTextStream(stream, { onChunk: chunk => {
    chunks.push(chunk)
    source.error(new Error('connection lost'))
  } })
  source.enqueue(new TextEncoder().encode('data: partial\n\n'))
  await assert.rejects(reading, /connection lost/)
  assert.deepEqual(chunks, ['data: partial\n\n'])
  assert.equal(stream.locked, false)
})
