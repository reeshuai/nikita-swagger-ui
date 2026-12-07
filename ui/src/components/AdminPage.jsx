import { useState, useEffect, useCallback, useRef } from 'react'
import { ArrowLeft, ArrowUp, ArrowDown, Plus, Trash2, Save, RefreshCw, Terminal, CheckCircle2, AlertCircle, List, Code, Moon, Sun, LogIn, LogOut, X } from 'lucide-react'
import { AGGREGATOR_PATH, DEFAULT_PROXY_TIMEOUT_MS, DEFAULT_STYLE_CONFIG, DEFAULT_UI_CONFIG, MAX_PROXY_TIMEOUT_MS, MIN_SIDEBAR_WIDTH, normalizeConfig } from '../../../shared/config.js'
import { readStorage, writeStorage } from '../utils/aggregator'
import './AdminPage.scss'

function adminAuthorization(account, password) {
  const bytes = new TextEncoder().encode(`${account}:${password}`)
  return `Basic ${btoa(Array.from(bytes, byte => String.fromCharCode(byte)).join(''))}`
}

async function fetchAdminConfig(authorization, signal) {
  const response = await fetch(`${AGGREGATOR_PATH}/admin/config`, {
    signal, cache: 'no-store',
    headers: authorization ? { Authorization: authorization } : {},
  })
  const data = await response.json()
  if (!response.ok) throw Object.assign(new Error(data.error || `HTTP ${response.status}`), { status: response.status })
  return data
}

const STYLE_LABELS = {
  'group-label': '分组标题',
  'tag-description': 'Tag 描述',
  path: '接口路径',
  'nav-summary': '接口摘要',
  parameters: 'Parameters 标题',
  responses: 'Responses 标题',
  'param-name': '字段名称',
  'param-type': '字段类型',
}

const ADMIN_SECTIONS = [
  { id: 'connection', label: '连接模式' },
  { id: 'appearance', label: '界面设置' },
  { id: 'logs', label: '日志设置' },
  { id: 'styles', label: '文档样式' },
  { id: 'services', label: '服务配置' },
]

function AdminSectionNav({ contentRef, toolbarRef, enabled }) {
  const [active, setActive] = useState(ADMIN_SECTIONS[0].id)
  useEffect(() => {
    if (!enabled) return
    const content = contentRef.current
    const toolbar = toolbarRef.current
    let frame = 0
    const update = () => {
      frame = 0
      const threshold = toolbar.getBoundingClientRect().bottom + 16
      content.style.setProperty('--admin-toolbar-height', `${toolbar.offsetHeight}px`)
      let current = ADMIN_SECTIONS[0].id
      for (const { id } of ADMIN_SECTIONS) {
        if (content.querySelector(`#admin-${id}`).getBoundingClientRect().top <= threshold) current = id
      }
      // The last section can be too short to reach the sticky toolbar.
      if (window.scrollY > 0 && window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 2) {
        current = ADMIN_SECTIONS.at(-1).id
      }
      setActive(current)
    }
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(update)
    }
    const observer = new ResizeObserver(schedule)
    observer.observe(content)
    observer.observe(toolbar)
    window.addEventListener('scroll', schedule, { passive: true })
    window.addEventListener('resize', schedule)
    schedule()
    return () => {
      cancelAnimationFrame(frame)
      observer.disconnect()
      window.removeEventListener('scroll', schedule)
      window.removeEventListener('resize', schedule)
    }
  }, [contentRef, toolbarRef, enabled])

  return (
    <nav className="admin-nav" aria-label="配置导航">
      <span className="admin-nav-title">配置导航</span>
      <ol className="admin-nav-track">
        {ADMIN_SECTIONS.map(({ id, label }) => (
          <li key={id}>
            <a href={`#admin-${id}`} aria-current={active === id ? 'location' : undefined}>
              <span className="admin-nav-dot" aria-hidden="true" />
              {label}
            </a>
          </li>
        ))}
      </ol>
    </nav>
  )
}

function pickerColor(value) {
  if (/^#[\da-f]{6}$/i.test(value)) return value
  if (/^#[\da-f]{3}$/i.test(value)) return `#${[...value.slice(1)].map(char => char + char).join('')}`
  return '#000000'
}

function AdminPage() {
  const contentRef = useRef(null)
  const toolbarRef = useRef(null)
  const [config, setConfig] = useState(() => normalizeConfig({ spes: [] }))
  const [savedConfig, setSavedConfig] = useState(null)
  const [revision, setRevision] = useState('')
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [requiresAuth, setRequiresAuth] = useState(false)
  const [locked, setLocked] = useState(false)
  const [authorization, setAuthorization] = useState('')
  const [account, setAccount] = useState('')
  const [password, setPassword] = useState('')
  const [view, setView] = useState('list')
  const [json, setJson] = useState('')
  const [message, setMessage] = useState(null)
  const [theme, setTheme] = useState(() => readStorage('aggregator.theme', 'light'))
  useEffect(() => {
    document.title = savedConfig?.logoText ?? DEFAULT_UI_CONFIG.logoText
    if (!locked) return
    const controller = new AbortController()
    fetch(`${AGGREGATOR_PATH}/config`, { signal: controller.signal, cache: 'no-store' })
      .then(response => {
        if (!response.ok) throw new Error(`HTTP ${response.status}`)
        return response.json()
      })
      .then(settings => {
        if (!controller.signal.aborted) document.title = settings.logoText ?? DEFAULT_UI_CONFIG.logoText
      })
      .catch(() => {})
    return () => controller.abort()
  }, [savedConfig?.logoText, locked])
  useEffect(() => {
    if (!message || message.error) return
    const timer = setTimeout(() => setMessage(null), 5000)
    return () => clearTimeout(timer)
  }, [message])
  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme)
    writeStorage('aggregator.theme', theme)
  }, [theme])

  const applySnapshot = useCallback(data => {
    setConfig(data.config)
    setSavedConfig(data.config)
    setJson(JSON.stringify(data.config, null, 2))
    setRevision(data.revision)
    setRequiresAuth(data.requiresAuth)
    setLocked(false)
  }, [])
  const handleLoadError = useCallback((error, credential = '') => {
    if (error.status === 401) {
      setLocked(true)
      setSavedConfig(null)
      setConfig({ mode: 'proxy', spes: [] })
      setJson('')
    }
    if (error.status !== 401 || credential) setMessage({ error: true, text: `配置加载失败：${error.message}` })
  }, [])
  const loadConfig = useCallback(async (credential = '', signal) => {
    try {
      const data = await fetchAdminConfig(credential, signal)
      if (signal?.aborted) return
      applySnapshot(data)
      setAuthorization(credential)
      setPassword('')
    } catch (error) {
      if (signal?.aborted) return
      handleLoadError(error, credential)
    } finally {
      if (!signal?.aborted) setLoading(false)
    }
  }, [applySnapshot, handleLoadError])
  useEffect(() => {
    const controller = new AbortController()
    fetchAdminConfig('', controller.signal).then(data => {
      if (!controller.signal.aborted) applySnapshot(data)
    }).catch(error => {
      if (!controller.signal.aborted) handleLoadError(error)
    }).finally(() => {
      if (!controller.signal.aborted) setLoading(false)
    })
    return () => controller.abort()
  }, [applySnapshot, handleLoadError])

  const updateService = (index, field, value) => {
    setMessage(null)
    setConfig(previous => ({
      ...previous,
      spes: previous.spes.map((service, position) => position === index ? { ...service, [field]: value } : service),
    }))
  }
  const moveService = (index, direction) => {
    setMessage(null)
    setConfig(previous => {
      const target = index + direction
      if (target < 0 || target >= previous.spes.length) return previous
      const spes = [...previous.spes]
      const [service] = spes.splice(index, 1)
      spes.splice(target, 0, service)
      return { ...previous, spes }
    })
  }
  const updateStyle = (name, field, value, themeName) => {
    setMessage(null)
    setConfig(previous => {
      const currentStyle = previous.styles?.[name] ?? DEFAULT_STYLE_CONFIG[name]
      const nextStyle = field === 'color'
        ? { ...currentStyle, color: { ...currentStyle.color, [themeName]: value } }
        : { ...currentStyle, [field]: value }
      return { ...previous, styles: { ...previous.styles, [name]: nextStyle } }
    })
  }
  const restoreStyle = name => {
    setMessage(null)
    setConfig(previous => ({
      ...previous,
      styles: { ...previous.styles, [name]: DEFAULT_STYLE_CONFIG[name] },
    }))
  }
  const changeView = next => {
    if (next === view) return
    try {
      if (next === 'list') setConfig(normalizeConfig(JSON.parse(json)))
      else setJson(JSON.stringify(config, null, 2))
      setView(next)
      setMessage(null)
    } catch (error) {
      setMessage({ error: true, text: error.message })
    }
  }
  const save = async event => {
    event.preventDefault()
    setMessage(null)
    let settings
    try {
      settings = normalizeConfig(view === 'json' ? JSON.parse(json) : config)
    } catch (error) {
      setMessage({ error: true, text: `配置校验失败：${error.message}` })
      return
    }
    setSaving(true)
    try {
      const response = await fetch(`${AGGREGATOR_PATH}/config`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json', 'If-Match': revision,
          ...(authorization ? { Authorization: authorization } : {}),
        },
        body: JSON.stringify(settings),
      })
      const data = await response.json()
      if (!response.ok) {
        if (response.status === 401) {
          setLocked(true)
          setSavedConfig(null)
          setConfig({ mode: 'proxy', spes: [] })
          setJson('')
          setAuthorization('')
        }
        throw new Error(data.error || `HTTP ${response.status}`)
      }
      setConfig(data.config)
      setSavedConfig(data.config)
      setJson(JSON.stringify(data.config, null, 2))
      setRevision(data.revision)
      setMessage({ error: false, text: '配置已保存并生效' })
      const channel = new BroadcastChannel('swagger-aggregator-config')
      channel.postMessage('updated')
      channel.close()
    } catch (error) {
      setMessage({ error: true, text: `保存失败：${error.message}` })
    } finally { setSaving(false) }
  }
  const dirty = savedConfig && (view === 'json'
    ? json !== JSON.stringify(savedConfig, null, 2)
    : JSON.stringify(config) !== JSON.stringify(savedConfig))
  return (
    <div className="admin-page">
      <header className="admin-header">
        <a className="admin-brand" href="/" title={config.logoText ?? DEFAULT_UI_CONFIG.logoText}><Terminal size={22} /><span>{config.logoText ?? DEFAULT_UI_CONFIG.logoText}</span></a>
        <div className="admin-header-actions">
          {requiresAuth && !locked && <button className="icon-button" title="退出登录" aria-label="退出登录" onClick={() => {
            setLocked(true); setAuthorization(''); setAccount(''); setPassword(''); setSavedConfig(null); setConfig({ mode: 'proxy', spes: [] }); setJson(''); setMessage(null)
          }}><LogOut size={17} /></button>}
          <button className="icon-button" title="切换主题" aria-label="切换主题" onClick={() => setTheme(value => value === 'dark' ? 'light' : 'dark')}>{theme === 'dark' ? <Sun size={17} /> : <Moon size={17} />}</button>
          <a className="admin-back" href="/"><ArrowLeft size={15} />接口文档</a>
        </div>
      </header>
      {locked ? (
        <form className="admin-main admin-login" onSubmit={event => { event.preventDefault(); setLoading(true); setMessage(null); loadConfig(adminAuthorization(account.trim(), password)) }}>
          <div className="admin-title-row"><h1>管理登录</h1></div>
          {message && <div className="admin-message error" role="alert"><AlertCircle size={17} />{message.text}</div>}
          <div className="admin-auth"><label htmlFor="admin-account">管理账号</label><input id="admin-account" type="text" autoComplete="username" maxLength={100} value={account} onChange={event => setAccount(event.target.value)} required disabled={loading} /></div>
          <div className="admin-auth"><label htmlFor="admin-password">管理口令</label><input id="admin-password" type="password" autoComplete="current-password" value={password} onChange={event => setPassword(event.target.value)} required disabled={loading} /></div>
          <button type="submit" className="admin-button primary" disabled={loading}><LogIn size={15} />{loading ? '登录中…' : '登录'}</button>
        </form>
      ) : <div className="admin-layout">
        <AdminSectionNav contentRef={contentRef} toolbarRef={toolbarRef} enabled={!locked} />
        <form className="admin-main admin-config" ref={contentRef} onSubmit={save}>
        <div className="admin-title-row" ref={toolbarRef}>
          <h1>配置管理</h1>
          <div className="admin-actions">
            {dirty && <span className="unsaved-indicator">未保存</span>}
            <button type="button" className="admin-button" onClick={() => { setLoading(true); setMessage(null); loadConfig(authorization) }} disabled={loading || saving}><RefreshCw size={15} className={loading ? 'spin' : ''} />重新加载</button>
            <button type="submit" className="admin-button primary" disabled={loading || saving || !savedConfig}><Save size={15} />{saving ? '保存中…' : '保存配置'}</button>
          </div>
        </div>
        {message && <div className={`admin-message ${message.error ? 'error' : 'success'}`} role={message.error ? 'alert' : 'status'}>
          {message.error ? <AlertCircle size={17} /> : <CheckCircle2 size={17} />}
          <span>{message.text}</span>
          <button type="button" className="icon-button admin-message-close" aria-label="关闭提示" title="关闭提示" onClick={() => setMessage(null)}><X size={15} /></button>
        </div>}
        <fieldset className="admin-fields" disabled={loading || saving}>
          <section className="admin-mode-section" id="admin-connection" aria-labelledby="admin-connection-title">
            <h2 id="admin-connection-title">连接模式</h2>
            <div className="admin-connection-options">
              <div className="admin-mode-options" role="radiogroup" aria-label="连接模式">
                {['proxy', 'direct'].map(mode => <label key={mode} className={config.mode === mode ? 'selected' : ''}><input type="radio" name="mode" value={mode} checked={config.mode === mode} disabled={view === 'json'} onChange={() => { setConfig(previous => ({ ...previous, mode })); setMessage(null) }} /><span>{mode === 'proxy' ? '代理模式' : '直连模式'}</span><code>{mode}</code></label>)}
              </div>
              <label className="admin-width-option"><span>代理超时（毫秒）</span><input aria-label="代理超时（毫秒）" type="number" min="1" max={MAX_PROXY_TIMEOUT_MS} step="1" required disabled={view === 'json'} value={config.proxyTimeoutMs ?? DEFAULT_PROXY_TIMEOUT_MS} onChange={event => {
                setConfig(previous => ({ ...previous, proxyTimeoutMs: Number(event.target.value) })); setMessage(null)
              }} /></label>
            </div>
          </section>
          <section className="admin-appearance-section" id="admin-appearance" aria-labelledby="admin-appearance-title">
            <h2 id="admin-appearance-title">界面设置</h2>
            <div className="admin-appearance-options">
              <label className="admin-logo-option"><input type="checkbox" checked={config.isShowLogo ?? false} disabled={view === 'json'} onChange={event => {
                setConfig(previous => ({ ...previous, isShowLogo: event.target.checked })); setMessage(null)
              }} />显示 Logo</label>
              <label className="admin-logo-text-option"><span>Logo 文字</span><input aria-label="Logo 文字" type="text" required maxLength={100} disabled={view === 'json'} value={config.logoText ?? DEFAULT_UI_CONFIG.logoText} onChange={event => {
                setConfig(previous => ({ ...previous, logoText: event.target.value })); setMessage(null)
              }} /></label>
              <label className="admin-logo-option"><input type="checkbox" checked={config.enableTryPanel ?? false} disabled={view === 'json'} onChange={event => {
                setConfig(previous => ({ ...previous, enableTryPanel: event.target.checked })); setMessage(null)
              }} />启用测试面板</label>
              <label className="admin-width-option"><span>侧边栏最大宽度（px）</span><input type="number" min={MIN_SIDEBAR_WIDTH} step="1" required disabled={view === 'json'} value={Number.parseInt(config.sidebarMaxWidth, 10) || ''} onChange={event => {
                setConfig(previous => ({ ...previous, sidebarMaxWidth: `${event.target.value}px` })); setMessage(null)
              }} /></label>
            </div>
          </section>
          <section className="admin-logs-section" id="admin-logs" aria-labelledby="admin-logs-title">
            <h2 id="admin-logs-title">日志设置</h2>
            <div className="admin-logs-options">
              <label><span>输出目录（相对配置文件）</span><input aria-label="日志输出目录" disabled={view === 'json'} value={config.logDirectory ?? './logs'} onChange={event => {
                setConfig(previous => ({ ...previous, logDirectory: event.target.value })); setMessage(null)
              }} /></label>
              <label><span>保留天数</span><input aria-label="日志保留天数" type="number" min="1" max="3650" step="1" required disabled={view === 'json'} value={config.logRetentionDays ?? 7} onChange={event => {
                setConfig(previous => ({ ...previous, logRetentionDays: Number(event.target.value) })); setMessage(null)
              }} /></label>
            </div>
          </section>
          <section className="admin-styles-section" id="admin-styles" aria-labelledby="admin-styles-title">
            <div className="admin-styles-header">
              <h2 id="admin-styles-title">文档样式</h2>
              <div className="admin-style-heading"><span>元素</span><span>深色主题</span><span>浅色主题</span><span>字号</span><span>默认值</span></div>
            </div>
            <div className="admin-style-grid">
              {Object.entries(DEFAULT_STYLE_CONFIG).map(([name, defaults]) => {
                const style = config.styles?.[name] ?? defaults
                return (
                  <div className="admin-style-row" key={name}>
                    <div className="admin-style-name"><div><span>{STYLE_LABELS[name]}</span><code>{name}</code></div><small>{style.description}</small></div>
                    {['dark', 'light'].map(themeName => {
                      const color = style.color[themeName]
                      const label = `${STYLE_LABELS[name]} ${themeName === 'dark' ? '深色' : '浅色'}主题颜色`
                      return (
                        <label className="admin-style-color" key={themeName}>
                          <span className="admin-style-mobile-label">{themeName === 'dark' ? '深色主题' : '浅色主题'}</span>
                          <input type="color" aria-label={`${label}选择`} value={pickerColor(color)} disabled={view === 'json'} onChange={event => updateStyle(name, 'color', event.target.value, themeName)} />
                          <input type="text" aria-label={`${label}值`} value={color} disabled={view === 'json'} spellCheck={false} onChange={event => updateStyle(name, 'color', event.target.value, themeName)} />
                        </label>
                      )
                    })}
                    <label className="admin-style-size">
                      <span className="admin-style-mobile-label">字号</span>
                      <input type="text" aria-label={`${STYLE_LABELS[name]}字号`} value={style['font-size']} disabled={view === 'json'} onChange={event => updateStyle(name, 'font-size', event.target.value)} />
                    </label>
                    <div className="admin-style-default">
                      <span className="admin-style-default-values">
                        {['dark', 'light'].map(themeName => (
                          <span className="admin-style-default-color" key={themeName} title={`${themeName === 'dark' ? '深色' : '浅色'}主题默认颜色`}>
                            <span className="admin-style-swatch" style={{ backgroundColor: defaults.color[themeName] }} aria-hidden="true" />
                            {defaults.color[themeName]}
                          </span>
                        ))}
                        <span>{defaults['font-size']}</span>
                      </span>
                      <button type="button" className="admin-button" disabled={view === 'json'} onClick={() => restoreStyle(name)}>还原</button>
                    </div>
                  </div>
                )
              })}
            </div>
          </section>
          <section className="admin-services-section" id="admin-services" aria-labelledby="admin-services-title">
            <div className="admin-section-toolbar">
              <h2 id="admin-services-title">服务配置 <span>{config.spes.length}</span></h2>
              <div className="admin-services-actions">
                <div className="admin-view-switch" role="tablist" aria-label="配置编辑方式">
                  <button type="button" role="tab" aria-selected={view === 'list'} onClick={() => changeView('list')}><List size={15} />列表</button>
                  <button type="button" role="tab" aria-selected={view === 'json'} onClick={() => changeView('json')}><Code size={15} />JSON</button>
                </div>
                {view === 'list' && <button className="admin-button" type="button" onClick={() => {
                  setConfig(previous => ({ ...previous, spes: [...previous.spes, { id: '', name: '', apiBaseUrl: '', swaggerJsonUrl: '' }] }))
                  setMessage(null)
                }}><Plus size={15} />添加服务</button>}
              </div>
            </div>
            {view === 'json' ? (
              <textarea className="admin-json" aria-label="JSON 配置" spellCheck={false} value={json} onChange={event => { setJson(event.target.value); setMessage(null) }} />
            ) : (
              <div className="admin-service-list">
                <div className="admin-table-heading"><span>服务 ID</span><span>显示名称</span><span>接口请求地址</span><span>Swagger JSON 地址</span><span /></div>
                {config.spes.map((service, index) => (
                  <div className="admin-service-row" key={index}>
                    <label><span className="mobile-field-label">服务 ID</span><input aria-label={`服务 ID ${index + 1}`} value={service.id} onChange={event => updateService(index, 'id', event.target.value)} required pattern="[a-zA-Z0-9][a-zA-Z0-9_-]{0,99}" /></label>
                    <label><span className="mobile-field-label">显示名称</span><input aria-label={`显示名称 ${index + 1}`} value={service.name} onChange={event => updateService(index, 'name', event.target.value)} /></label>
                    <label><span className="mobile-field-label">接口请求地址</span><input aria-label={`接口请求地址 ${index + 1}`} type="url" value={service.apiBaseUrl} onChange={event => updateService(index, 'apiBaseUrl', event.target.value)} placeholder="https://api.example.com/gateway" required /></label>
                    <label><span className="mobile-field-label">Swagger JSON 地址</span><input aria-label={`Swagger JSON 地址 ${index + 1}`} type="url" value={service.swaggerJsonUrl} onChange={event => updateService(index, 'swaggerJsonUrl', event.target.value)} placeholder="https://docs.example.com/swagger/v1/swagger.json" required /></label>
                    <div className="admin-service-row-actions">
                      <button className="icon-button" type="button" title="上移" aria-label={`上移服务 ${index + 1}`} disabled={index === 0} onClick={() => moveService(index, -1)}><ArrowUp size={15} /></button>
                      <button className="icon-button" type="button" title="下移" aria-label={`下移服务 ${index + 1}`} disabled={index === config.spes.length - 1} onClick={() => moveService(index, 1)}><ArrowDown size={15} /></button>
                      <button className="icon-button danger" type="button" title="删除服务" aria-label={`删除服务 ${index + 1}`} onClick={() => { setConfig(previous => ({ ...previous, spes: previous.spes.filter((_, position) => position !== index) })); setMessage(null) }}><Trash2 size={16} /></button>
                    </div>
                  </div>
                ))}
                {!config.spes.length && <div className="admin-empty">{loading ? '加载配置…' : '暂无服务'}</div>}
              </div>
            )}
          </section>
        </fieldset>
        </form>
      </div>}
    </div>
  )
}

export default AdminPage
