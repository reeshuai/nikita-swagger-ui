import { useState, useCallback, useEffect, useRef } from 'react'
import { buildRequestUrl, buildRequestHeaders, formEntries, requestContentType } from '../utils/request'
import { proxyUrl } from '../utils/aggregator'
import { isEventStream, prepareResponse, readTextStream } from '../utils/response'

export function useApiRequest({ authToken, authentication, customHeaders, spec, mode, apiBaseUrl } = {}) {
  const [loading, setLoading] = useState(false)
  const [responseData, setResponseData] = useState(null)
  const activeRequest = useRef(null)
  useEffect(() => () => {
    const controller = activeRequest.current
    activeRequest.current = null
    controller?.abort()
  }, [])
  const sendRequest = useCallback(async ({ method, path, paramValues, groupedParams, requestBodySchema, requestBody, op, multipartSchema }) => {
    activeRequest.current?.abort()
    const controller = new AbortController()
    activeRequest.current = controller
    let timeout
    let updateTimer
    let streamMetadata
    let streamText = ''
    const resetTimeout = () => {
      clearTimeout(timeout)
      timeout = setTimeout(() => controller.abort(new DOMException('请求超时', 'TimeoutError')), 30000)
    }
    const publishStream = (streamState = 'receiving', streamError) => {
      if (activeRequest.current !== controller) return
      setResponseData({
        ...streamMetadata, ...prepareResponse(streamText, streamMetadata.contentType), streamState, streamError,
      })
    }
    resetTimeout()
    setLoading(true)
    setResponseData(null)
    try {
      const contentType = requestContentType(op)
      const multipart = contentType === 'multipart/form-data'
      const encoded = contentType === 'application/x-www-form-urlencoded'
      const headers = buildRequestHeaders(groupedParams, paramValues, authToken, contentType, authentication, customHeaders)
      if (!Object.keys(headers).some(name => name.toLowerCase() === 'accept')
        && Object.values(op?.responses || {}).some(response => response.content?.['text/event-stream'])) {
        headers.Accept = 'text/event-stream'
      }
      const options = { method, headers, signal: controller.signal, credentials: 'omit', redirect: 'error' }
      if (!['GET', 'HEAD'].includes(method)) {
        if (multipart || encoded) {
          const body = multipart ? new FormData() : new URLSearchParams()
          formEntries(multipartSchema, paramValues).forEach(({ key, value }) => body.append(key, value))
          options.body = body
        } else if (requestBodySchema && requestBody) {
          options.body = requestBody
        }
      }
      const target = buildRequestUrl(apiBaseUrl, path, groupedParams, paramValues, authToken, authentication)
      const response = await fetch(proxyUrl(spec, mode, target), options)
      const responseType = response.headers.get('content-type') || ''
      if (isEventStream(responseType)) {
        streamMetadata = { status: response.status, statusText: response.statusText, contentType: responseType }
        resetTimeout()
        publishStream()
        await readTextStream(response.body, { signal: controller.signal, onChunk: chunk => {
          resetTimeout()
          streamText += chunk
          // Batch fast streams so response rendering does not block the request controls.
          if (!updateTimer) updateTimer = setTimeout(() => {
            updateTimer = null
            publishStream()
          }, 100)
        } })
        publishStream('completed')
      } else {
        const text = await response.text()
        if (activeRequest.current === controller && !controller.signal.aborted) setResponseData({
          status: response.status, statusText: response.statusText,
          ...prepareResponse(text, responseType),
        })
      }
    } catch (error) {
      if (activeRequest.current !== controller) return
      const timedOut = controller.signal.reason?.name === 'TimeoutError'
      const stopped = controller.signal.aborted && !timedOut
      const message = timedOut ? '请求超时' : stopped ? '请求已停止' : error.message
      if (streamMetadata) publishStream(stopped ? 'stopped' : 'error', stopped ? undefined : message)
      else setResponseData({ error: true, message })
    } finally {
      clearTimeout(timeout)
      clearTimeout(updateTimer)
      if (activeRequest.current === controller) {
        activeRequest.current = null
        setLoading(false)
      }
    }
  }, [authToken, authentication, customHeaders, spec, mode, apiBaseUrl])
  const cancelRequest = useCallback(() => activeRequest.current?.abort(), [])
  const clearResponse = useCallback(() => setResponseData(null), [])
  return { loading, responseData, sendRequest, cancelRequest, clearResponse }
}

export default useApiRequest
