import { useState, useEffect, useRef } from 'react'
import { X, RefreshCw, Save } from 'lucide-react'
import { swaggerDocumentUrl } from '../../../shared/config.js'
import './SettingsModal.scss'

function SettingsModal({ isOpen, onClose, token, onSaveToken, spec, mode, onReloadConfig }) {
  const [inputToken, setInputToken] = useState(token || '')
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
            <dt>服务基础地址</dt><dd>{spec?.baseUrl || '—'}</dd>
            <dt>文档地址</dt><dd>{spec ? swaggerDocumentUrl(spec) : '—'}</dd>
          </dl>
          <div className="setting-item">
            <label className="setting-label" htmlFor="auth-token">Bearer Token</label>
            <input id="auth-token" type="password" className="setting-input" value={inputToken} onChange={event => setInputToken(event.target.value)} autoComplete="off" disabled={!spec} />
          </div>
        </div>
        <div className="modal-footer settings-footer">
          <button type="button" className="modal-btn modal-btn-cancel" onClick={onReloadConfig}><RefreshCw size={14} />重载配置</button>
          <button type="submit" className="modal-btn modal-btn-save" disabled={!spec}><Save size={14} />保存</button>
        </div>
      </form>
    </dialog>
  )
}

export default SettingsModal
