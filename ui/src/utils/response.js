const FORMAT_LIMIT = 64 * 1024
const PREVIEW_LIMIT = 32 * 1024
const PREVIEW_LINES = 400
const HIGHLIGHT_LIMIT = 16 * 1024

export function isEventStream(contentType = '') {
  return contentType.split(';')[0].trim().toLowerCase() === 'text/event-stream'
}

export async function readTextStream(body, { signal, onChunk }) {
  signal?.throwIfAborted()
  if (!body) return
  const reader = body.getReader()
  const decoder = new TextDecoder()
  const cancel = () => { reader.cancel(signal.reason).catch(() => {}) }
  signal?.addEventListener('abort', cancel, { once: true })
  let finished = false
  try {
    while (true) {
      signal?.throwIfAborted()
      const { done, value } = await reader.read()
      signal?.throwIfAborted()
      if (done) break
      onChunk(decoder.decode(value, { stream: true }))
    }
    const tail = decoder.decode()
    if (tail) onChunk(tail)
    finished = true
  } finally {
    signal?.removeEventListener('abort', cancel)
    if (!finished) await reader.cancel().catch(() => {})
    reader.releaseLock()
  }
}

export function prepareResponse(text, contentType = '') {
  const isJson = /(?:\/|\+)json(?:\s*;|$)/i.test(contentType)
  let formatted = text
  let validJson = false
  // Large payloads stay as text so parsing, formatting and highlighting cannot block the UI.
  if (isJson && text.length <= FORMAT_LIMIT && text.trim()) {
    try {
      formatted = JSON.stringify(JSON.parse(text), null, 2)
      validJson = true
    } catch { /* Preserve malformed JSON exactly as received. */ }
  }
  const preview = isEventStream(contentType)
    ? formatted.slice(-PREVIEW_LIMIT).split('\n').slice(-PREVIEW_LINES).join('\n')
    : formatted.slice(0, PREVIEW_LIMIT).split('\n').slice(0, PREVIEW_LINES).join('\n')
  return {
    text: formatted,
    preview,
    truncated: preview.length < formatted.length,
    highlight: validJson && formatted.length <= HIGHLIGHT_LIMIT,
    contentType,
  }
}
