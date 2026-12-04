import { useEffect, useState } from 'react'
import { Check, FileJson, FileType2 } from 'lucide-react'
import { schemaToJson, schemaToTypeScript } from '../../utils/schemaExport'
import { copyText } from '../../utils/clipboard'

function SchemaCopyActions({ schema, tsSchema = schema, name, resolveRef }) {
  const [status, setStatus] = useState(null)
  useEffect(() => {
    if (!status) return
    const timer = setTimeout(() => setStatus(null), 1500)
    return () => clearTimeout(timer)
  }, [status])
  const copy = async kind => {
    try {
      const text = kind === 'json' ? schemaToJson(schema, resolveRef) : schemaToTypeScript(tsSchema, name, resolveRef)
      await copyText(text)
      setStatus({ kind, success: true })
    } catch {
      setStatus({ kind, success: false })
    }
  }
  return (
    <div className="schema-copy-actions" onClick={event => event.stopPropagation()}>
      {[['json', '复制 JSON（含类型和描述注释）', FileJson], ['ts', '复制 TS 接口（含描述注释）', FileType2]].map(([kind, label, Icon]) => (
        <button key={kind} type="button" className="schema-copy-button" aria-label={label} disabled={!schema}
          title={!schema ? '无结构可复制' : status?.kind === kind ? status.success ? '已复制' : '复制失败，请重试' : label}
          onClick={() => copy(kind)}>
          {status?.kind === kind && status.success ? <Check size={13} /> : <Icon size={13} />}
        </button>
      ))}
    </div>
  )
}

export default SchemaCopyActions
