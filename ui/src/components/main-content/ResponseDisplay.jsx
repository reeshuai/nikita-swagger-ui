import React, { useEffect, useRef } from 'react'
import { Check, Copy, Download } from 'lucide-react'
import hljs from 'highlight.js/lib/core'
import json from 'highlight.js/lib/languages/json'
import './ResponseDisplay.scss'
import '../CopyButton.scss'

hljs.registerLanguage('json', json)

/**
 * 响应结果展示组件
 * 始终渲染占位，避免布局抖动
 */
function ResponseDisplay({ responseData, onCopy, copySuccess }) {
  const codeRef = useRef(null)

  useEffect(() => {
    const code = codeRef.current
    if (!code || !responseData || responseData.error) return
    code.textContent = responseData.preview
    code.removeAttribute('data-highlighted')
    code.className = responseData.highlight ? 'language-json' : 'language-plaintext'
    if (responseData.highlight) hljs.highlightElement(code)
  }, [responseData])

  const downloadResponse = () => {
    const url = URL.createObjectURL(new Blob([responseData.text], { type: responseData.contentType || 'text/plain;charset=utf-8' }))
    const link = document.createElement('a')
    link.href = url
    link.download = /(?:\/|\+)json(?:\s*;|$)/i.test(responseData.contentType) ? 'response.json' : 'response.txt'
    link.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  // Always render the container to prevent layout shift
  return (
    <div className="response-display">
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
        </div>
        <div className="response-actions">
        {responseData?.truncated && <button type="button" className="response-download" aria-label="下载完整响应" title="下载完整响应" onClick={downloadResponse}><Download size={13} /></button>}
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
      {responseData?.truncated && <div className="response-preview-notice" role="status">仅预览部分响应，可复制或下载完整内容。</div>}
      <div className="response-display-box">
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
}

export default ResponseDisplay
