const FORMAT_LIMIT = 64 * 1024
const PREVIEW_LIMIT = 32 * 1024
const PREVIEW_LINES = 400
const HIGHLIGHT_LIMIT = 16 * 1024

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
  const preview = formatted.slice(0, PREVIEW_LIMIT).split('\n').slice(0, PREVIEW_LINES).join('\n')
  return {
    text: formatted,
    preview,
    truncated: preview.length < formatted.length,
    highlight: validJson && formatted.length <= HIGHLIGHT_LIMIT,
    contentType,
  }
}
