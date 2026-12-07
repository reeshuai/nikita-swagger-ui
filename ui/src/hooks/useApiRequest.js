import { useState, useCallback, useEffect, useRef } from 'react'
import { buildRequestUrl, buildRequestHeaders, formEntries, requestContentType } from '../utils/request'
import { proxyUrl } from '../utils/aggregator'
import { prepareResponse } from '../utils/response'

export function useApiRequest({ authToken, authentication, spec, mode, apiBaseUrl } = {}) {
  const [loading, setLoading] = useState(false)
  const [responseData, setResponseData] = useState(null)
  const activeRequest = useRef(null)
  useEffect(() => () => activeRequest.current?.abort(), [])
  const sendRequest = useCallback(async ({ method, path, paramValues, groupedParams, requestBodySchema, requestBody, op, multipartSchema }) => {
    activeRequest.current?.abort()
    const controller = new AbortController()
    activeRequest.current = controller
    const timeout = setTimeout(() => controller.abort(new DOMException('请求超时', 'TimeoutError')), 30000)
    setLoading(true)
    setResponseData(null)
    try {
      const contentType = requestContentType(op)
      const multipart = contentType === 'multipart/form-data'
      const encoded = contentType === 'application/x-www-form-urlencoded'
      const headers = buildRequestHeaders(groupedParams, paramValues, authToken, multipart ? '' : contentType, authentication)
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
      const text = await response.text()
      if (!controller.signal.aborted) setResponseData({
        status: response.status, statusText: response.statusText,
        ...prepareResponse(text, response.headers.get('content-type') || ''),
      })
    } catch (error) {
      if (!controller.signal.aborted || controller.signal.reason?.name === 'TimeoutError') {
        setResponseData({ error: true, message: controller.signal.reason?.name === 'TimeoutError' ? '请求超时' : error.message })
      }
    } finally {
      clearTimeout(timeout)
      if (activeRequest.current === controller) setLoading(false)
    }
  }, [authToken, authentication, spec, mode, apiBaseUrl])
  const clearResponse = useCallback(() => setResponseData(null), [])
  return { loading, responseData, sendRequest, clearResponse }
}

export default useApiRequest
