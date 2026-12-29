import React, { useState, useRef, useEffect, useMemo, useCallback } from 'react'
import hljs from 'highlight.js/lib/core'
import json from 'highlight.js/lib/languages/json'
import { RotateCcw, Square } from 'lucide-react'
import CodeExample from './CodeExample'
import { useCodeExamples } from '../../hooks/useCodeExamples'
import { copyText } from '../../utils/clipboard'
import { readStorage, writeStorage } from '../../utils/aggregator'
import { formatRequestParams } from '../../utils/request'
import CopyButton from '../CopyButton'
import ParamsInput from './ParamsInput'
import MultipartInput from './MultipartInput'
import ResponseDisplay from './ResponseDisplay'
import SendIcon from '../icons/SendIcon'
import './TryItPanel.scss'

hljs.registerLanguage('json', json)

const BODY_INPUT_HEIGHT_KEY = 'aggregator.bodyInputHeight'
const DEFAULT_BODY_INPUT_HEIGHT = 260
const MIN_BODY_INPUT_HEIGHT = 120
const MAX_BODY_INPUT_HEIGHT = 1000

function getBodyInputHeight() {
  const height = readStorage(BODY_INPUT_HEIGHT_KEY, DEFAULT_BODY_INPUT_HEIGHT)
  return Number.isFinite(height)
    ? Math.max(MIN_BODY_INPUT_HEIGHT, Math.min(MAX_BODY_INPUT_HEIGHT, height))
    : DEFAULT_BODY_INPUT_HEIGHT
}

/**
 * 右侧测试面板
 * 包含代码示例、参数输入和发送请求功能
 */
function TryItPanel({
  isCollapsed,
  method,
  path,
  op,
  apiEnv,
  apiBaseUrl,
  requestBodySchema,
  multipartSchema,
  isMultipartRequest,
  requestBody,
  onRequestBodyChange,
  groupedParams,
  paramValues,
  onParamChange,
  authToken,
  authentication,
  customHeaders,
  styles,
  theme,
  loading,
  responseData,
  onSendRequest,
  onCancelRequest,
  onCopyResponse,
  responseCopySuccess,
  validationError,
  onClearValidationError,
  onResetParams,
  resetRevision,
}) {
  const [activeLang, setActiveLang] = useState('curl')
  const [copySuccess, setCopySuccess] = useState(false)
  const [isEditingBody, setIsEditingBody] = useState(false)
  const textareaRef = useRef(null)
  const bodyInputWrapperRef = useRef(null)
  const highlightRef = useRef(null)
  const highlightPreRef = useRef(null)
  const [bodyInputHeight] = useState(getBodyInputHeight)

  // 判断 request body 是否为空
  // 支持对象 {} 和数组 [] 类型的空值判断
  const isRequestBodyEmpty = useMemo(() => {
    if (!requestBody) return true
    const trimmed = requestBody.trim()
    if (trimmed === '{}' || trimmed === '[]') return true
    // 尝试解析 JSON，检查是否为空对象或空数组
    try {
      const parsed = JSON.parse(trimmed)
      if (Array.isArray(parsed) && parsed.length === 0) return true
      if (typeof parsed === 'object' && parsed !== null && Object.keys(parsed).length === 0) return true
    } catch {
      // 解析失败，认为有内容
    }
    return false
  }, [requestBody])

  useEffect(() => {
    const wrapper = bodyInputWrapperRef.current
    if (!wrapper) return undefined
    const observer = new ResizeObserver(([entry]) => {
      const height = Math.round(entry.contentRect.height)
      if (height >= MIN_BODY_INPUT_HEIGHT && height <= MAX_BODY_INPUT_HEIGHT) {
        writeStorage(BODY_INPUT_HEIGHT_KEY, height)
      }
    })
    observer.observe(wrapper)
    return () => observer.disconnect()
  }, [isRequestBodyEmpty, isEditingBody])

  // JSON 语法高亮
  useEffect(() => {
    if (highlightRef.current && requestBody) {
      highlightRef.current.textContent = requestBody
      highlightRef.current.removeAttribute('data-highlighted')
      highlightRef.current.className = 'language-json'
      hljs.highlightElement(highlightRef.current)
    }
  }, [requestBody])

  // 同步滚动 - 同步 pre 元素的滚动
  const handleScroll = useCallback((e) => {
    if (highlightPreRef.current) {
      highlightPreRef.current.scrollTop = e.target.scrollTop
      highlightPreRef.current.scrollLeft = e.target.scrollLeft
    }
  }, [])

  // 当开始编辑时，聚焦 textarea
  useEffect(() => {
    if (isEditingBody && textareaRef.current) {
      textareaRef.current.focus()
    }
  }, [isEditingBody])

  // Generate code examples
  const codeExamples = useCodeExamples({
    method,
    path,
    requestBody,
    paramValues,
    groupedParams,
    apiBaseUrl,
    multipartSchema,
    requestBodySchema,
    op,
    authToken,
    authentication,
    customHeaders,
  })

  const handleCopyCode = async () => {
    try {
      await copyText(codeExamples[activeLang])
      setCopySuccess(true)
      setTimeout(() => setCopySuccess(false), 2000)
    } catch (err) {
      console.error('Failed to copy:', err)
    }
  }

  const resetButton = (
    <button type="button" className="copy-button reset-params-btn" disabled={loading} aria-label="还原默认"
      title="还原当前接口的默认参数和请求体，并清空已选文件" onClick={() => { onResetParams(); setIsEditingBody(false) }}>
      <RotateCcw size={12} aria-hidden="true" />
    </button>
  )
  const parameterActions = (
    <span className="request-input-actions">
      <CopyButton text={formatRequestParams(paramValues)} label="复制请求参数" />
      {!requestBodySchema && !isMultipartRequest && resetButton}
    </span>
  )
  const bodyActions = (
    <span className="request-input-actions">
      <CopyButton text={isMultipartRequest ? formatRequestParams(paramValues, 'body') : requestBody} label="复制请求体" />
      {resetButton}
    </span>
  )

  return (
    <div id="try-panel" className={`try-panel${isCollapsed ? ' collapsed' : ''}`} hidden={isCollapsed}>
      <div className="try-panel-content">
      {/* Code Example */}
      <CodeExample
        codeExamples={codeExamples}
        activeLang={activeLang}
        onLangChange={setActiveLang}
        onCopy={handleCopyCode}
        copySuccess={copySuccess}
      />

      {/* Parameters Input */}
      <ParamsInput
        key={`params-${resetRevision}`}
        groupedParams={groupedParams}
        paramValues={paramValues}
        onParamChange={onParamChange}
        styles={styles}
        theme={theme}
        headerAction={parameterActions}
      />

      {/* Multipart Form Data Input */}
      {isMultipartRequest && (
        <MultipartInput
          key={`form-${resetRevision}`}
          schema={multipartSchema}
          contentType={op?.requestBody?.content?.['multipart/form-data'] ? 'multipart/form-data' : 'application/x-www-form-urlencoded'}
          paramValues={paramValues}
          onParamChange={onParamChange}
          headerAction={bodyActions}
        />
      )}

      {/* Request Body Input (JSON) */}
      {requestBodySchema && !isMultipartRequest && (
        <div className="body-input-section">
          <div className="section-header">
            <span className="section-title">request body</span>
            {bodyActions}
          </div>
          {isRequestBodyEmpty && !isEditingBody ? (
            <div
              className="body-empty"
              onClick={() => setIsEditingBody(true)}
            >
              <span className="body-empty-text">No content</span>
            </div>
          ) : (
            <div className="body-input-wrapper" ref={bodyInputWrapperRef} style={{ height: `${bodyInputHeight}px` }}>
              <pre ref={highlightPreRef} className="body-highlight">
                <code ref={highlightRef} className="language-json" />
              </pre>
              <textarea
                aria-label="JSON request body"
                ref={textareaRef}
                className="body-input"
                value={requestBody}
                onChange={(e) => onRequestBodyChange(e.target.value)}
                onScroll={handleScroll}
                onBlur={() => {
                  if (isRequestBodyEmpty) {
                    setIsEditingBody(false)
                  }
                }}
              />
            </div>
          )}
        </div>
      )}

      {/* Validation Error */}
      {validationError && (
        <div className="validation-error">
          <div className="validation-error-header">
            <span className="validation-error-title">参数校验失败</span>
            <button
              className="validation-error-close"
              onClick={onClearValidationError}
            >
              ×
            </button>
          </div>
          <pre className="validation-error-message">{validationError}</pre>
        </div>
      )}

      {/* Send Button */}
      <div className="request-send-actions">
        <button className="send-btn" onClick={onSendRequest} disabled={loading || !apiBaseUrl} title={!apiBaseUrl ? `环境 ${apiEnv} 尚未配置接口请求地址` : undefined}>
          <SendIcon className="send-icon" />
          {loading ? 'sending...' : 'send request'}
        </button>
        {loading && <button type="button" className="request-cancel-button" aria-label="停止请求" title="停止请求" onClick={onCancelRequest}><Square size={14} /></button>}
      </div>

      {/* Response Display */}
      <ResponseDisplay
        responseData={responseData}
        onCopy={onCopyResponse}
        copySuccess={responseCopySuccess}
      />
      </div>
    </div>
  )
}

export default TryItPanel
