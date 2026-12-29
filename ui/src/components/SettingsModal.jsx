import { useState, useEffect, useRef } from 'react'
import { X, RefreshCw, Save, Trash2, Plus } from 'lucide-react'
import { normalizeCustomHeaders } from '../utils/request'
import './SettingsModal.scss'

function SettingsModal({ isOpen, onClose, token, customHeaders, onSave, spec, mode, apiEnv, apiBaseUrl, authentication, onReloadConfig, onClearCache }) {
  const [inputToken, setInputToken] = useState(token || '')
  const [headerRows, setHeaderRows] = useState(() =>
    (customHeaders?.length ? customHeaders : [{ key: '', value: '' }]).map((row, id) => ({ ...row, id })))
  const nextHeaderId = useRef(headerRows.length)
  const [headerError, setHeaderError] = useState('')
  const [cacheError, setCacheError] = useState('')
  const tokenLabel = authentication?.id === 'CustomTokenAuth' && authentication.type === 'apiKey'
    ? 'Token/ApiKey'
    : authentication?.id
    ? `${authentication.type}${authentication.scheme ? ` / ${authentication.scheme}` : ''} (${authentication.id})`
    : authentication ? 'Bearer Token' : 'Auth Token'
  const dialog = useRef(null)
  useEffect(() => {
    if (isOpen) dialog.current?.showModal()
    else dialog.current?.close()
  }, [isOpen])
  const updateHeader = (id, field, value) => {
    setHeaderRows(previous => previous.map(row => row.id === id ? { ...row, [field]: value } : row))
    setHeaderError('')
  }
  return (
    <dialog ref={dialog} className="settings-dialog modal-content" onCancel={onClose} aria-labelledby="settings-title">
      <form onSubmit={event => {
        event.preventDefault()
        try {
          const headers = normalizeCustomHeaders(headerRows)
          onSave({ token: inputToken.trim(), headers })
          onClose()
        } catch (error) { setHeaderError(error.message) }
      }}>
        <div className="modal-header">
          <h3 className="modal-title" id="settings-title">服务设置</h3>
          <button type="button" className="modal-close" title="关闭" aria-label="关闭设置" onClick={onClose}><X size={18} /></button>
        </div>
        <div className="modal-body">
          <dl className="settings-service-details">
            <dt>当前服务</dt><dd>{spec?.name || '暂无服务'}</dd>
            <dt>连接模式</dt><dd>{mode === 'proxy' ? '代理模式' : '直连模式'}</dd>
            <dt>API 环境</dt><dd>{apiEnv || '—'}</dd>
            <dt>接口请求地址</dt><dd>{apiBaseUrl || '当前环境未配置'}</dd>
            <dt>Swagger JSON 地址</dt><dd>{spec?.swaggerJsonUrl || '—'}</dd>
          </dl>
          <div className="setting-item">
            <label className="setting-label" htmlFor="auth-token">{tokenLabel}</label>
            <textarea id="auth-token" className="setting-input" rows={4} value={inputToken} onChange={event => setInputToken(event.target.value)} autoComplete="off" spellCheck={false} aria-describedby="auth-token-hint" disabled={!spec} />
            <p id="auth-token-hint" className="setting-hint">{authentication?.type === 'apiKey'
              ? `接口请求将原样发送到${authentication.in === 'header' ? '请求头' : '查询参数'} ${authentication.name}，不自动添加 Bearer 前缀。`
              : authentication ? '接口请求使用 Bearer 认证；已填写 Bearer 前缀时不会重复添加。' : '当前接口未声明支持的 Token 认证方式。'}</p>
          </div>
          <section className="setting-item" aria-labelledby="custom-headers-label">
            <div className="settings-headers-heading">
              <h4 id="custom-headers-label" className="setting-label">自定义 Header</h4>
              <button type="button" className="settings-header-action" title="添加 Header" aria-label="添加 Header" disabled={!spec}
                onClick={() => setHeaderRows(previous => [...previous, { id: nextHeaderId.current++, key: '', value: '' }])}><Plus size={16} /></button>
            </div>
            {headerRows.map((row, index) => (
              <div className="settings-header-row" key={row.id}>
                <input className="setting-input settings-header-input" aria-label={`Header key ${index + 1}`} placeholder="Header key"
                  value={row.key} onChange={event => updateHeader(row.id, 'key', event.target.value)}
                  autoComplete="off" spellCheck={false} disabled={!spec} aria-describedby={headerError ? 'custom-headers-error' : undefined} />
                <input className="setting-input settings-header-input" aria-label={`Header value ${index + 1}`} placeholder="Header value"
                  value={row.value} onChange={event => updateHeader(row.id, 'value', event.target.value)}
                  autoComplete="off" spellCheck={false} disabled={!spec} aria-describedby={headerError ? 'custom-headers-error' : undefined} />
                <button type="button" className="settings-header-action" title="删除 Header" aria-label={`删除 Header ${index + 1}`} disabled={!spec}
                  onClick={() => {
                    setHeaderRows(previous => previous.filter(item => item.id !== row.id))
                    setHeaderError('')
                  }}><Trash2 size={14} /></button>
              </div>
            ))}
            {headerError && <p id="custom-headers-error" className="setting-cache-error" role="alert">{headerError}</p>}
          </section>
          {cacheError && <p className="setting-cache-error" role="alert">{cacheError}</p>}
        </div>
        <div className="modal-footer settings-footer">
          <button type="button" className="modal-btn modal-btn-cancel" onClick={onReloadConfig}><RefreshCw size={14} />重载配置</button>
          <button type="button" className="modal-btn modal-btn-cancel settings-cache-clear"
            title="清除本应用所有服务的 Token、自定义 Header、请求参数及界面状态，并重新加载页面"
            onClick={() => {
              try { onClearCache() } catch { setCacheError('缓存清理失败，请检查浏览器存储权限后重试。') }
            }}><Trash2 size={14} />清除全部缓存</button>
          <button type="submit" className="modal-btn modal-btn-save" disabled={!spec}><Save size={14} />保存</button>
        </div>
      </form>
    </dialog>
  )
}

export default SettingsModal
