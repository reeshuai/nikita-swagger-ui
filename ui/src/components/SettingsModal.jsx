import { useState, useEffect, useRef } from 'react'
import { X, RefreshCw, Save, Trash2 } from 'lucide-react'
import './SettingsModal.scss'

function SettingsModal({ isOpen, onClose, token, onSaveToken, spec, mode, apiEnv, apiBaseUrl, authentication, onReloadConfig, onClearCache }) {
  const [inputToken, setInputToken] = useState(token || '')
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
  return (
    <dialog ref={dialog} className="settings-dialog modal-content" onCancel={onClose} aria-labelledby="settings-title">
      <form onSubmit={event => { event.preventDefault(); onSaveToken(inputToken.trim()); onClose() }}>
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
          {cacheError && <p className="setting-cache-error" role="alert">{cacheError}</p>}
        </div>
        <div className="modal-footer settings-footer">
          <button type="button" className="modal-btn modal-btn-cancel" onClick={onReloadConfig}><RefreshCw size={14} />重载配置</button>
          <button type="button" className="modal-btn modal-btn-cancel settings-cache-clear"
            title="清除本应用所有服务的 Token、请求参数及界面状态，并重新加载页面"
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
