import { useEffect, useState } from 'react'
import { Check, Copy } from 'lucide-react'
import { copyText } from '../utils/clipboard'
import './CopyButton.scss'

function CopyButton({ text, label, className = '' }) {
  const [status, setStatus] = useState('')
  useEffect(() => {
    if (!status) return
    const timer = setTimeout(() => setStatus(''), 1500)
    return () => clearTimeout(timer)
  }, [status])
  const copy = async () => {
    try {
      await copyText(text)
      setStatus('copied')
    } catch {
      setStatus('failed')
    }
  }
  return (
    <button type="button" className={`copy-button ${className}`.trim()} aria-label={label}
      title={status === 'copied' ? '已复制' : status === 'failed' ? '复制失败，请重试' : label} onClick={copy}>
      {status === 'copied' ? <Check size={12} /> : <Copy size={12} />}
    </button>
  )
}

export default CopyButton
