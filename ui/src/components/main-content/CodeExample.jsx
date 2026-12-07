import { useEffect, useId, useRef, useState } from 'react'
import { Check, ChevronDown, ChevronUp, Copy } from 'lucide-react'
import { readStorage, writeStorage } from '../../utils/aggregator'
import hljs from 'highlight.js/lib/core'
import bash from 'highlight.js/lib/languages/bash'
import javascript from 'highlight.js/lib/languages/javascript'
import python from 'highlight.js/lib/languages/python'
import java from 'highlight.js/lib/languages/java'
import go from 'highlight.js/lib/languages/go'
import './CodeExample.scss'
import '../CopyButton.scss'

hljs.registerLanguage('bash', bash)
hljs.registerLanguage('javascript', javascript)
hljs.registerLanguage('python', python)
hljs.registerLanguage('java', java)
hljs.registerLanguage('go', go)
const LANGUAGES = { curl: 'bash', java: 'java', go: 'go', python: 'python', nodejs: 'javascript' }

function CodeExample({ codeExamples, activeLang, onLangChange, onCopy, copySuccess }) {
  const codeRef = useRef(null)
  const codeId = useId()
  const [isCollapsed, setIsCollapsed] = useState(() => readStorage('aggregator.codeCollapsed', false) === true)
  const currentCode = codeExamples[activeLang] || ''
  useEffect(() => {
    writeStorage('aggregator.codeCollapsed', isCollapsed)
  }, [isCollapsed])
  useEffect(() => {
    if (isCollapsed || !codeRef.current) return
    codeRef.current.removeAttribute('data-highlighted')
    codeRef.current.className = `language-${LANGUAGES[activeLang]}`
    codeRef.current.textContent = currentCode
    hljs.highlightElement(codeRef.current)
  }, [activeLang, currentCode, isCollapsed])
  return (
    <div className="code-section">
      <div className="lang-tabs">
        {Object.keys(LANGUAGES).map(lang => <button key={lang} className={`lang-tab ${activeLang === lang ? 'active' : ''}`} onClick={() => onLangChange(lang)}>{lang}</button>)}
        <button type="button" className="copy-button code-collapse-button" aria-label={isCollapsed ? '展开代码示例' : '收起代码示例'}
          title={isCollapsed ? '展开代码示例' : '收起代码示例'} aria-expanded={!isCollapsed} aria-controls={codeId}
          onClick={() => setIsCollapsed(previous => !previous)}>
          {isCollapsed ? <ChevronDown size={14} aria-hidden="true" /> : <ChevronUp size={14} aria-hidden="true" />}
        </button>
      </div>
      <div className="code-box" id={codeId} hidden={isCollapsed}>
        <div className="code-header">
          <span className="code-label">&gt; {activeLang}</span>
          <button type="button" className="copy-button copy-btn" aria-label="复制代码" title={copySuccess ? '已复制' : '复制代码'} onClick={onCopy}>
            {copySuccess ? <Check size={12} aria-hidden="true" /> : <Copy size={12} aria-hidden="true" />}
          </button>
        </div>
        <pre className="code-block"><code ref={codeRef} className={`language-${LANGUAGES[activeLang]}`} /></pre>
      </div>
    </div>
  )
}

export default CodeExample
