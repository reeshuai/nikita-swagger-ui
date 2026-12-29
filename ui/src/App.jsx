import { useState, useEffect, useMemo, useRef } from 'react'
import { PanelLeft, ChevronLeft, ChevronRight, PanelRightClose, PanelRightOpen, RefreshCw, Network, Radio, LoaderCircle, Lock, Sun, Moon, Settings, Download, GripVertical } from 'lucide-react'
import { AGGREGATOR_PATH, DEFAULT_UI_CONFIG, MIN_SIDEBAR_WIDTH, normalizeConfig } from '../../shared/config.js'
import { clearAppCache, documentUrl, parseEndpoints, readStorage, writeStorage } from './utils/aggregator'
import { normalizeDocument } from './utils/document'
import { getTokenAuthentication } from './utils/auth'
import { normalizeCustomHeaders } from './utils/request'
import Sidebar from './components/Sidebar'
import MainContent from './components/MainContent'
import SettingsModal from './components/SettingsModal'
import ExportModal from './components/ExportModal'
import CopyButton from './components/CopyButton'
import './components/App.scss'

const initialParams = new URLSearchParams(window.location.search)

function App() {
  const [configState, setConfigState] = useState({ loading: true, config: null, error: null })
  const [configRevision, setConfigRevision] = useState(0)
  const [documentRevision, setDocumentRevision] = useState(0)
  const [selectedId, setSelectedId] = useState(() => initialParams.get('service') || readStorage('aggregator.service', ''))
  const [selectedEndpoints, setSelectedEndpoints] = useState(() => readStorage('aggregator.endpoints', {}))
  const [tokens, setTokens] = useState(() => readStorage('aggregator.tokens', {}))
  const [serviceHeaders, setServiceHeaders] = useState(() => readStorage('aggregator.headers', {}))
  const [theme, setTheme] = useState(() => readStorage('aggregator.theme', 'light'))
  const [tryPanelCollapsed, setTryPanelCollapsed] = useState(() => readStorage('aggregator.tryPanelCollapsed', false) === true)
  const [selectedApiEnv, setSelectedApiEnv] = useState(() => readStorage('aggregator.apiEnv', ''))
  const [sidebarWidth, setSidebarWidth] = useState(() => {
    const value = Number(readStorage('aggregator.sidebarWidth', 340))
    return Number.isFinite(value) ? Math.max(MIN_SIDEBAR_WIDTH, value) : 340
  })
  const [sidebarOpen, setSidebarOpen] = useState(false)
  const [sidebarCollapsed, setSidebarCollapsed] = useState(() => readStorage('aggregator.sidebarCollapsed', false) === true)
  const [isDragging, setIsDragging] = useState(false)
  const [isSettingsOpen, setIsSettingsOpen] = useState(false)
  const [isExportOpen, setIsExportOpen] = useState(false)
  const [documentState, setDocumentState] = useState({ key: '', data: null, error: null, loading: true })
  const drag = useRef(null)
  const config = configState.config
  const sidebarMaxWidth = Number.parseInt(config?.sidebarMaxWidth ?? DEFAULT_UI_CONFIG.sidebarMaxWidth, 10)
  const effectiveSidebarWidth = Math.max(MIN_SIDEBAR_WIDTH, Math.min(sidebarMaxWidth, sidebarWidth))
  const spec = config?.spes.find(item => item.id === selectedId) || config?.spes[0] || null
  const apiEnvs = Object.keys(spec?.apiBaseUrls || {}).filter(env => Boolean(spec.apiBaseUrls[env]))
  const apiEnv = apiEnvs.includes(selectedApiEnv) ? selectedApiEnv : apiEnvs[0] || ''
  const mode = spec?.mode || 'direct'
  const apiBaseUrl = spec?.apiBaseUrls?.[apiEnv] || ''
  const hasApiBaseUrl = Object.values(spec?.apiBaseUrls || {}).some(Boolean)
  const enableTryPanel = spec?.enableTryPanel === true && hasApiBaseUrl
  const source = spec?.swaggerJsonUrl || ''
  const scope = spec ? `${spec.id}:${spec.swaggerJsonSource === 'file' ? `file:${spec.swaggerJsonFileId || 'uploaded'}` : source}` : ''
  const authToken = tokens[scope] || ''
  const customHeaders = useMemo(() => {
    try { return normalizeCustomHeaders(serviceHeaders?.[scope]) } catch { return [] }
  }, [serviceHeaders, scope])
  const documentKey = `${scope}:${mode}:${documentRevision}:${authToken}`
  const documentLabel = spec?.swaggerJsonSource === 'file' ? `本地文件：${spec.swaggerJsonFileName || 'Swagger JSON'}` : source || '服务文档聚合'
  const activeDocument = documentState.key === documentKey ? documentState : { data: null, error: null, loading: true }
  const apiData = activeDocument.data
  const endpoints = useMemo(() => parseEndpoints(apiData), [apiData])
  const initialEndpoint = (!initialParams.get('service') || initialParams.get('service') === spec?.id) ? initialParams.get('endpoint') : null
  const candidate = selectedEndpoints[scope] ?? initialEndpoint
  const selectedOperation = endpoints.find(item => `${item.method} ${item.path}` === candidate) || endpoints[0] || null
  const selectedEndpoint = selectedOperation ? `${selectedOperation.method} ${selectedOperation.path}` : null
  const authentication = useMemo(() => getTokenAuthentication(apiData, selectedOperation?.operation), [apiData, selectedOperation])
  const loading = configState.loading || (!!spec && activeDocument.loading)
  const error = configState.error || activeDocument.error

  useEffect(() => {
    const controller = new AbortController()
    let pending = false
    async function loadConfig() {
      if (pending) return
      pending = true
      try {
        const response = await fetch(`${AGGREGATOR_PATH}/config`, { signal: controller.signal, cache: 'no-store' })
        if (!response.ok) throw new Error(`HTTP ${response.status}`)
        const settings = normalizeConfig(await response.json())
        if (!controller.signal.aborted) setConfigState(previous =>
          JSON.stringify(previous.config) === JSON.stringify(settings) && !previous.error
            ? previous : { config: settings, loading: false, error: null })
      } catch (cause) {
        if (!controller.signal.aborted) setConfigState(previous =>
          previous.config ? previous : { config: null, loading: false, error: `配置加载失败：${cause.message}` })
      } finally {
        pending = false
      }
    }
    loadConfig()
    const channel = new BroadcastChannel('swagger-aggregator-config')
    channel.onmessage = loadConfig
    return () => { controller.abort(); channel.close() }
  }, [configRevision])

  useEffect(() => {
    if (!spec) return
    const controller = new AbortController()
    const timeout = setTimeout(() => controller.abort(new DOMException('请求超时', 'TimeoutError')), 20000)
    async function loadDocument() {
      setDocumentState({ key: documentKey, data: null, loading: true, error: null })
      try {
        const response = await fetch(documentUrl(spec, mode), {
          headers: authToken ? { Authorization: `Bearer ${authToken}` } : {},
          signal: controller.signal, cache: 'no-store', credentials: 'omit', redirect: 'error',
        })
        if (!response.ok) throw new Error(`HTTP ${response.status} ${response.statusText}`)
        const data = normalizeDocument(await response.json())
        if (!controller.signal.aborted) setDocumentState({ key: documentKey, data, loading: false, error: null })
      } catch (cause) {
        if (controller.signal.aborted && controller.signal.reason?.name !== 'TimeoutError') return
        const detail = controller.signal.reason?.name === 'TimeoutError' ? '请求超时' : cause.message
        const hint = mode === 'direct' ? '请检查服务地址、跨域设置和 HTTPS 混合内容限制。' : '请检查 Node 服务能否访问该地址。'
        setDocumentState({ key: documentKey, data: null, loading: false, error: `文档加载失败：${detail}。${hint}` })
      } finally { clearTimeout(timeout) }
    }
    loadDocument()
    return () => { clearTimeout(timeout); controller.abort() }
  }, [spec, mode, authToken, documentKey])

  useEffect(() => {
    document.title = config?.logoText ?? DEFAULT_UI_CONFIG.logoText
  }, [config?.logoText])
  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme)
    writeStorage('aggregator.theme', theme)
  }, [theme])
  useEffect(() => { writeStorage('aggregator.tryPanelCollapsed', tryPanelCollapsed) }, [tryPanelCollapsed])
  useEffect(() => { writeStorage('aggregator.sidebarCollapsed', sidebarCollapsed) }, [sidebarCollapsed])
  useEffect(() => {
    if (!spec) return
    writeStorage('aggregator.service', spec.id)
    const params = new URLSearchParams(window.location.search)
    params.set('service', spec.id)
    if (apiData) {
      if (selectedEndpoint) params.set('endpoint', selectedEndpoint)
      else params.delete('endpoint')
    }
    window.history.replaceState(null, '', `${window.location.pathname}?${params}${window.location.hash}`)
  }, [spec, selectedEndpoint, apiData])
  useEffect(() => { writeStorage('aggregator.tokens', tokens) }, [tokens])
  useEffect(() => { writeStorage('aggregator.headers', serviceHeaders) }, [serviceHeaders])
  useEffect(() => { writeStorage('aggregator.endpoints', selectedEndpoints) }, [selectedEndpoints])
  useEffect(() => { writeStorage('aggregator.sidebarWidth', effectiveSidebarWidth) }, [effectiveSidebarWidth])
  useEffect(() => { if (apiEnv) writeStorage('aggregator.apiEnv', apiEnv) }, [apiEnv])
  useEffect(() => {
    if (!isDragging) return
    const move = event => setSidebarWidth(Math.max(MIN_SIDEBAR_WIDTH, Math.min(sidebarMaxWidth, drag.current.width + event.clientX - drag.current.x)))
    const end = () => setIsDragging(false)
    window.addEventListener('mousemove', move)
    window.addEventListener('mouseup', end)
    return () => { window.removeEventListener('mousemove', move); window.removeEventListener('mouseup', end) }
  }, [isDragging, sidebarMaxWidth])

  const retry = () => {
    if (configState.error) setConfigRevision(value => value + 1)
    else setDocumentRevision(value => value + 1)
  }
  return (
    <div className={`app aggregator-app ${isDragging ? 'is-resizing' : ''} ${sidebarOpen ? 'sidebar-open' : ''} ${sidebarCollapsed ? 'sidebar-collapsed' : ''}`}>
      {sidebarOpen && <button className="sidebar-backdrop" aria-label="关闭导航" onClick={() => setSidebarOpen(false)} />}
      <Sidebar endpoints={endpoints} selectedEndpoint={selectedEndpoint} tags={apiData?.tags || []} styles={config?.styles} theme={theme}
        onSelectEndpoint={value => {
          setSelectedEndpoints(previous => ({ ...previous, [scope]: value }))
          setSidebarOpen(false)
        }}
        apiInfo={apiData?.info} width={effectiveSidebarWidth} isShowLogo={config?.isShowLogo ?? false} logoText={config?.logoText ?? DEFAULT_UI_CONFIG.logoText} specs={config?.spes || []} selectedSpec={spec}
        onSelectSpec={id => { setSelectedId(id); setIsExportOpen(false) }}
        loading={loading} configLoading={configState.loading} hasApiData={!!apiData} error={error} onRetry={retry} />
      <div className="sidebar-toggle-rail">
        <button type="button" className="sidebar-toggle" aria-label={sidebarCollapsed ? '展开侧边栏' : '收起侧边栏'}
          title={sidebarCollapsed ? '展开侧边栏' : '收起侧边栏'} aria-controls="service-sidebar" aria-expanded={!sidebarCollapsed}
          onClick={() => { setIsDragging(false); setSidebarCollapsed(previous => !previous) }}>
          {sidebarCollapsed ? <ChevronRight size={14} aria-hidden="true" /> : <ChevronLeft size={14} aria-hidden="true" />}
        </button>
      </div>
      <div className="resize-handle" role="separator" aria-orientation="vertical" aria-label="拖动调整侧边栏宽度" title="左右拖动调整侧边栏宽度" tabIndex={0}
        aria-valuenow={effectiveSidebarWidth} aria-valuemin={MIN_SIDEBAR_WIDTH} aria-valuemax={sidebarMaxWidth}
        onKeyDown={event => {
          if (!['ArrowLeft', 'ArrowRight'].includes(event.key)) return
          event.preventDefault()
          setSidebarWidth(Math.max(MIN_SIDEBAR_WIDTH, Math.min(sidebarMaxWidth, effectiveSidebarWidth + (event.key === 'ArrowRight' ? 20 : -20))))
        }} onMouseDown={event => {
        drag.current = { x: event.clientX, width: effectiveSidebarWidth }
        setIsDragging(true)
      }}><GripVertical size={14} strokeWidth={2} aria-hidden="true" /></div>
      <div className="workspace">
        <header className="workspace-header">
          <button className="icon-button mobile-navigation" title="服务与接口" aria-label="服务与接口" onClick={() => setSidebarOpen(true)}><PanelLeft size={18} /></button>
          <div className="workspace-service">
            <div className="workspace-service-information">
              <div className="workspace-service-addresses">
                {spec && <span className="workspace-service-address" title={apiBaseUrl ? `接口请求地址（${apiEnv}）：${apiBaseUrl}` : `环境 ${apiEnv} 尚未配置接口请求地址`} aria-label={`接口请求地址（${apiEnv}）`}>
                  {apiBaseUrl && <CopyButton key={apiBaseUrl} text={apiBaseUrl} label="复制接口请求地址" />}
                  {apiEnvs.length !== 1 && <select className="workspace-api-env-select" aria-label="API 环境" value={apiEnv} disabled={!apiEnvs.length} onChange={event => setSelectedApiEnv(event.target.value)}>
                    {!apiEnvs.length && <option value="">无可用环境</option>}
                    {apiEnvs.map(env => <option key={env} value={env}>{env}</option>)}
                  </select>}
                  <span className={`request-server${apiBaseUrl ? '' : ' missing'}`}>{apiBaseUrl || '当前环境未配置接口请求地址'}</span>
                </span>}
                <span className="workspace-service-address" title={spec?.swaggerJsonSource === 'file' ? documentLabel : source ? `Swagger JSON 地址：${source}` : documentLabel} aria-label="Swagger JSON 地址">
                  {spec?.swaggerJsonSource === 'file'
                    ? <a className="workspace-service-file-download" href={`${documentUrl(spec, mode)}&download=1`}
                      download={spec.swaggerJsonFileName || 'swagger.json'} aria-label="下载 Swagger JSON 文件" title="下载 Swagger JSON 文件"><Download size={12} aria-hidden="true" /></a>
                    : source && <CopyButton key={source} text={source} label="复制 Swagger JSON 地址" />}
                  <span className="workspace-service-url">{documentLabel}</span>
                </span>
              </div>
            </div>
            <div className="workspace-service-mode" title={mode === 'proxy' ? 'Node.js Proxy' : 'Browser Direct'}>
              <span className={`connection-mode ${mode}`}>{mode === 'proxy' ? <Network size={13} /> : <Radio size={13} />}{mode === 'proxy' ? '代理模式' : '直连模式'}</span>
            </div>
            <div className="workspace-service-actions" role="toolbar" aria-label="服务操作">
              <button className="icon-button" title="刷新文档" aria-label="刷新文档" onClick={retry} disabled={loading}><RefreshCw size={16} className={loading ? 'spin' : ''} /></button>
              <button className="icon-button" title="切换主题" aria-label="切换主题" onClick={() => setTheme(value => value === 'dark' ? 'light' : 'dark')}>{theme === 'dark' ? <Sun size={17} /> : <Moon size={17} />}</button>
              <button className="icon-button" title="导出文档" aria-label="导出文档" onClick={() => setIsExportOpen(true)} disabled={!apiData}><Download size={17} /></button>
              <button className="icon-button" title="服务设置" aria-label="服务设置" onClick={() => setIsSettingsOpen(true)} disabled={!spec}><Lock size={17} /></button>
              <a className="icon-button" href="/admin" title="配置管理" aria-label="配置管理"><Settings size={17} /></a>
              {enableTryPanel && <button className="icon-button" title={tryPanelCollapsed ? '展开测试面板' : '收起测试面板'} aria-label={tryPanelCollapsed ? '展开测试面板' : '收起测试面板'} aria-controls="try-panel" aria-expanded={!tryPanelCollapsed} disabled={!selectedOperation} onClick={() => setTryPanelCollapsed(value => !value)}>{tryPanelCollapsed ? <PanelRightOpen size={17} /> : <PanelRightClose size={17} />}</button>}
            </div>
          </div>
        </header>
        {loading ? (
          <div className="document-loading" role="status"><LoaderCircle className="spin" size={24} /><span>{configState.loading ? '加载服务配置…' : '加载接口文档…'}</span></div>
        ) : (
          <MainContent key={`${scope}:${selectedEndpoint}:${apiEnv}:${apiBaseUrl}`} operation={selectedOperation} apiData={apiData} spec={spec} apiEnv={apiEnv} apiBaseUrl={apiBaseUrl} mode={mode} styles={config?.styles} theme={theme} storageScope={scope}
            authToken={authToken} authentication={authentication} customHeaders={customHeaders} enableTryPanel={enableTryPanel} isTryPanelCollapsed={tryPanelCollapsed} hasApiData={!!apiData}
            error={error || (!spec ? '请通过管理页面添加服务。' : null)} onRetry={retry} />
        )}
      </div>
      {isSettingsOpen && <SettingsModal key={`${scope}:${apiEnv}`} isOpen onClose={() => setIsSettingsOpen(false)} token={authToken} authentication={authentication}
        customHeaders={customHeaders} onSave={({ token, headers }) => {
          setTokens(previous => ({ ...previous, [scope]: token }))
          setServiceHeaders(previous => ({ ...previous, [scope]: headers }))
        }} spec={spec} mode={mode} apiEnv={apiEnv} apiBaseUrl={apiBaseUrl}
        onClearCache={() => { clearAppCache(); window.location.replace(window.location.pathname) }}
        onReloadConfig={() => { setConfigRevision(value => value + 1); setIsSettingsOpen(false) }} />}
      {isExportOpen && apiData && <ExportModal isOpen onClose={() => setIsExportOpen(false)} apiData={apiData} />}
    </div>
  )
}

export default App
