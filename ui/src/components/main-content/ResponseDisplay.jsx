import React, { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Check, Copy, Download, Maximize2, Minimize2 } from 'lucide-react'
import hljs from 'highlight.js/lib/core'
import json from 'highlight.js/lib/languages/json'
import { readStorage, writeStorage } from '../../utils/aggregator'
import './ResponseDisplay.scss'
import '../CopyButton.scss'

hljs.registerLanguage('json', json)

const RESPONSE_DISPLAY_HEIGHT_KEY = 'aggregator.responseDisplayHeight'
const DEFAULT_RESPONSE_DISPLAY_HEIGHT = 300
const MIN_RESPONSE_DISPLAY_HEIGHT = 120
const MAX_RESPONSE_DISPLAY_HEIGHT = 1000
const STREAM_STATUS = { receiving: '接收中', completed: '已结束', stopped: '已停止', error: '接收失败' }

function getResponseDisplayHeight() {
  const height = readStorage(RESPONSE_DISPLAY_HEIGHT_KEY, null)
  if (!Number.isFinite(height) || height === DEFAULT_RESPONSE_DISPLAY_HEIGHT) return null
  return Math.max(MIN_RESPONSE_DISPLAY_HEIGHT, Math.min(MAX_RESPONSE_DISPLAY_HEIGHT, height))
}

/**
 * 响应结果展示组件
 * 始终渲染占位，避免布局抖动
 */
function ResponseDisplay({ responseData, onCopy, copySuccess }) {
  const codeRef = useRef(null)
  const displayBoxRef = useRef(null)
  const expandButtonRef = useRef(null)
  const wasExpandedRef = useRef(false)
  const resizingRef = useRef(false)
  const followStreamRef = useRef(true)
  const [displayBoxHeight, setDisplayBoxHeight] = useState(getResponseDisplayHeight)
  const [isExpanded, setIsExpanded] = useState(false)

  const finishResize = useCallback(() => {
    const box = displayBoxRef.current
    if (!resizingRef.current || !box) return
    resizingRef.current = false
    const height = Math.round(box.getBoundingClientRect().height)
    if (height >= MIN_RESPONSE_DISPLAY_HEIGHT && height <= MAX_RESPONSE_DISPLAY_HEIGHT) {
      writeStorage(RESPONSE_DISPLAY_HEIGHT_KEY, height)
      setDisplayBoxHeight(height)
    }
  }, [])

  useEffect(() => {
    window.addEventListener('pointerup', finishResize)
    window.addEventListener('pointercancel', finishResize)
    return () => {
      window.removeEventListener('pointerup', finishResize)
      window.removeEventListener('pointercancel', finishResize)
    }
  }, [finishResize])

  useEffect(() => {
    if (!isExpanded) {
      if (wasExpandedRef.current) expandButtonRef.current?.focus()
      wasExpandedRef.current = false
      return undefined
    }
    wasExpandedRef.current = true
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const closeOnEscape = event => {
      if (event.key === 'Escape') setIsExpanded(false)
    }
    window.addEventListener('keydown', closeOnEscape)
    displayBoxRef.current?.focus()
    return () => {
      document.body.style.overflow = previousOverflow
      window.removeEventListener('keydown', closeOnEscape)
    }
  }, [isExpanded])

  const startResize = event => {
    const box = event.currentTarget.getBoundingClientRect()
    if (event.clientX >= box.right - 20 && event.clientY >= box.bottom - 20) resizingRef.current = true
  }

  useEffect(() => {
    const code = codeRef.current
    if (!responseData) followStreamRef.current = true
    if (!code || !responseData || responseData.error) return
    code.textContent = isExpanded ? responseData.text : responseData.preview
    code.removeAttribute('data-highlighted')
    code.className = responseData.highlight ? 'language-json' : 'language-plaintext'
    if (responseData.highlight) hljs.highlightElement(code)
    if (responseData.streamState && followStreamRef.current && displayBoxRef.current) {
      displayBoxRef.current.scrollTop = displayBoxRef.current.scrollHeight
    }
  }, [responseData, isExpanded])

  const downloadResponse = () => {
    const url = URL.createObjectURL(new Blob([responseData.text], { type: responseData.contentType || 'text/plain;charset=utf-8' }))
    const link = document.createElement('a')
    link.href = url
    link.download = /(?:\/|\+)json(?:\s*;|$)/i.test(responseData.contentType) ? 'response.json' : 'response.txt'
    link.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  // Keep the response preview in the panel, and portal the expanded viewer to the viewport.
  const display = (
    <div className={`response-display${isExpanded ? ' expanded' : ''}`} role={isExpanded ? 'dialog' : undefined} aria-modal={isExpanded ? 'true' : undefined} aria-label={isExpanded ? '完整响应内容' : undefined}>
      <div className="response-display-header">
        <div className="response-info">
          <span className="response-label">&gt; response</span>
          {responseData ? (
            responseData.error ? (
              <span className="status-badge error">Error</span>
            ) : (
              <span className={`status-badge ${responseData.status >= 200 && responseData.status < 300 ? 'success' : ''}`}>
                {responseData.status} {responseData.statusText}
              </span>
            )
          ) : (
            <span className="status-badge">waiting</span>
          )}
          {responseData?.streamState && <span className={`stream-status ${responseData.streamState}`} role="status">SSE · {STREAM_STATUS[responseData.streamState]}</span>}
        </div>
        <div className="response-actions">
        {(responseData?.truncated || responseData?.streamState) && <button type="button" className="response-download" aria-label="下载完整响应" title="下载完整响应" onClick={downloadResponse}><Download size={13} /></button>}
        {responseData && <button
          type="button"
          className="response-expand"
          aria-label={isExpanded ? '恢复响应区' : '展开完整响应'}
          aria-expanded={isExpanded}
          title={isExpanded ? '恢复响应区（Esc）' : '展开完整响应'}
          onClick={() => setIsExpanded(value => !value)}
          ref={expandButtonRef}
        >
          {isExpanded ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
        </button>}
        <button
          type="button"
          className="copy-button copy-btn"
          aria-label="复制响应"
          title={copySuccess ? '已复制' : '复制响应'}
          onClick={onCopy}
          disabled={!responseData}
          style={{ visibility: responseData ? 'visible' : 'hidden' }}
        >
          {copySuccess ? <Check size={12} aria-hidden="true" /> : <Copy size={12} aria-hidden="true" />}
        </button>
        </div>
      </div>
      {responseData?.streamError && <div className="response-stream-error" role="alert">{responseData.streamError}</div>}
      {responseData?.truncated && <div className="response-preview-notice" role="status">{isExpanded ? `已显示完整响应内容，共 ${responseData.text.length.toLocaleString()} 个字符。` : responseData.streamState ? '仅预览最新响应，可复制、下载、全屏展示完整内容。' : '仅预览部分响应，可复制、下载、全屏展示完整内容。'}</div>}
      <div className="response-display-box" ref={displayBoxRef} tabIndex={isExpanded ? 0 : undefined} onPointerDown={startResize} onScroll={event => {
        const box = event.currentTarget
        followStreamRef.current = box.scrollHeight - box.scrollTop - box.clientHeight < 40
      }} style={!isExpanded && displayBoxHeight ? { height: `${displayBoxHeight}px` } : undefined}>
        <pre className={`code-block${responseData?.truncated ? ' response-preview' : ''}`}>
          {responseData ? (
            responseData.error ? (
              responseData.message
            ) : (
              <code ref={codeRef} className="language-json" />
            )
          ) : (
            <span className="response-placeholder">Click "send request" to see the response</span>
          )}
        </pre>
      </div>
    </div>
  )

  return isExpanded ? createPortal(display, document.body) : display
}

export default ResponseDisplay
