import { useEffect, useRef } from 'react'
import hljs from 'highlight.js/lib/core'
import bash from 'highlight.js/lib/languages/bash'
import javascript from 'highlight.js/lib/languages/javascript'
import python from 'highlight.js/lib/languages/python'
import java from 'highlight.js/lib/languages/java'
import go from 'highlight.js/lib/languages/go'
import { ChevronRight } from 'lucide-react'
import './CodeExample.scss'

hljs.registerLanguage('bash', bash)
hljs.registerLanguage('javascript', javascript)
hljs.registerLanguage('python', python)
hljs.registerLanguage('java', java)
hljs.registerLanguage('go', go)
const LANGUAGES = { curl: 'bash', java: 'java', go: 'go', python: 'python', nodejs: 'javascript' }

function CodeExample({ codeExamples, activeLang, onLangChange, onCopy, copySuccess, onTogglePanel }) {
  const codeRef = useRef(null)
  const currentCode = codeExamples[activeLang] || ''
  useEffect(() => {
    if (!codeRef.current) return
    codeRef.current.removeAttribute('data-highlighted')
    codeRef.current.className = `language-${LANGUAGES[activeLang]}`
    codeRef.current.textContent = currentCode
    hljs.highlightElement(codeRef.current)
  }, [activeLang, currentCode])
  return (
    <div className="code-section">
      <div className="lang-tabs">
        {Object.keys(LANGUAGES).map(lang => <button key={lang} className={`lang-tab ${activeLang === lang ? 'active' : ''}`} onClick={() => onLangChange(lang)}>{lang}</button>)}
        <button
          type="button"
          className="try-panel-toggle"
          aria-label="收起测试面板"
          aria-expanded="true"
          title="收起测试面板"
          onClick={onTogglePanel}
        ><ChevronRight size={16} /></button>
      </div>
      <div className="code-box">
        <div className="code-header">
          <span className="code-label">&gt; {activeLang}</span>
          <button className="copy-btn" onClick={onCopy}>{copySuccess ? 'copied!' : 'copy'}</button>
        </div>
        <pre className="code-block"><code ref={codeRef} className={`language-${LANGUAGES[activeLang]}`} /></pre>
      </div>
    </div>
  )
}

export default CodeExample
