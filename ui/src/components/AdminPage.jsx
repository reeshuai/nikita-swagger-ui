import { useState, useEffect, useCallback, useRef } from 'react'
import { ArrowLeft, ArrowUp, ArrowDown, ChevronDown, ChevronRight, ChevronUp, GripVertical, Pencil, Plus, Trash2, Save, RefreshCw, Terminal, CheckCircle2, AlertCircle, List, Code, Moon, Sun, LogIn, LogOut, X, FileJson } from 'lucide-react'
import { AGGREGATOR_PATH, DEFAULT_PROXY_TIMEOUT_MS, DEFAULT_STYLE_CONFIG, DEFAULT_UI_CONFIG, MAX_PROXY_TIMEOUT_MS, MIN_SIDEBAR_WIDTH, normalizeConfig } from '../../../shared/config.js'
import { readStorage, writeStorage } from '../utils/aggregator'
import './AdminPage.scss'

async function fetchAdminConfig(signal) {
  const response = await fetch(`${AGGREGATOR_PATH}/admin/config`, {
    signal, cache: 'no-store', credentials: 'same-origin',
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
      const threshold = toolbar.getBoundingClientRect().bottom + 12
      content.style.setProperty('--admin-toolbar-height', `${toolbar.offsetHeight}px`)
      const sections = ADMIN_SECTIONS.map(({ id }) => content.querySelector(`#admin-${id}`))
      // Keep the last section reachable below the sticky bars, even with collapsed cards.
      content.style.setProperty('--admin-anchor-space', `${Math.max(0, window.innerHeight - threshold - sections.at(-1).offsetHeight)}px`)
      let current = ADMIN_SECTIONS[0].id
      for (const section of sections) {
        if (section.getBoundingClientRect().top <= threshold + 1) current = section.id.replace('admin-', '')
      }
      setActive(current)
    }
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(update)
    }
    const observer = new ResizeObserver(schedule)
    observer.observe(content)
    observer.observe(toolbar)
    for (const { id } of ADMIN_SECTIONS) observer.observe(content.querySelector(`#admin-${id}`))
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

function formatSavedAt(value) {
  const date = new Date(value)
  return Number.isFinite(date.getTime())
    ? new Intl.DateTimeFormat('zh-CN', { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false }).format(date)
    : '暂无保存记录'
}

function moveItem(items, from, to) {
  const next = [...items]
  const [item] = next.splice(from, 1)
  next.splice(to, 0, item)
  return next
}

function useDragSort(count, onMove) {
  const source = useRef(null)
  const [dragging, setDragging] = useState(null)
  const [over, setOver] = useState(null)
  const clear = () => { source.current = null; setDragging(null); setOver(null) }
  return {
    itemProps: (index, className) => ({
      className: `${className}${dragging === index ? ' is-dragging' : ''}${over === index && dragging !== index ? ' is-drop-target' : ''}`,
      onDragOver: event => {
        if (source.current === null) return
        event.preventDefault()
        event.stopPropagation()
        event.dataTransfer.dropEffect = 'move'
        setOver(index)
      },
      onDragLeave: event => {
        if (!event.currentTarget.contains(event.relatedTarget)) setOver(current => current === index ? null : current)
      },
      onDrop: event => {
        if (source.current === null) return
        event.preventDefault()
        event.stopPropagation()
        if (source.current !== index) onMove(source.current, index)
        clear()
      },
    }),
    handleProps: index => ({
      type: 'button',
      className: 'icon-button admin-sort-handle',
      draggable: count > 1,
      disabled: count < 2,
      title: '拖动排序，也可聚焦后按方向键调整',
      onDragStart: event => {
        event.stopPropagation()
        source.current = index
        event.dataTransfer.effectAllowed = 'move'
        event.dataTransfer.setData('text/plain', String(index))
        const item = event.currentTarget.closest('.admin-service-env-url, .admin-service-row')
        event.dataTransfer.setDragImage(item, 15, 15)
        setDragging(index)
        setOver(index)
      },
      onDragEnd: event => { event.stopPropagation(); clear() },
      onKeyDown: event => {
        const offset = { ArrowUp: -1, ArrowLeft: -1, ArrowDown: 1, ArrowRight: 1 }[event.key]
        if (!offset) return
        event.preventDefault()
        event.stopPropagation()
        const target = index + offset
        if (target >= 0 && target < count) {
          const list = event.currentTarget.closest('.admin-service-env-urls, .admin-service-list')
          onMove(index, target)
          requestAnimationFrame(() => {
            const item = list.children[target]
            const handle = item?.querySelector('.admin-sort-handle')
            handle?.focus()
          })
        }
      },
    }),
  }
}

function ServiceApiAddresses({ service, index, apiEnvs, onChange }) {
  const [adding, setAdding] = useState(false)
  const addresses = service.apiBaseUrls || {}
  const available = apiEnvs.filter(env => !Object.hasOwn(addresses, env))
  const entries = Object.entries(addresses)
  const sorting = useDragSort(entries.length, (from, to) => onChange(Object.fromEntries(moveItem(entries, from, to))))
  return <div className="admin-service-address-editor">
    <div className="admin-service-address-heading"><strong>接口请求地址</strong></div>
    <div className="admin-service-env-urls">
      {Object.keys(addresses).map((env, envIndex) => <div key={env} {...sorting.itemProps(envIndex, 'admin-service-env-url')}>
        <div className="admin-service-env-url-heading"><div className="admin-service-env-url-title"><button {...sorting.handleProps(envIndex)} aria-label={`拖动接口地址 ${env} ${index + 1}`}><GripVertical size={14} /></button><label htmlFor={`api-url-${index}-${env}`} title={env}>{env}</label></div>
        <input id={`api-url-${index}-${env}`} aria-label={`接口请求地址 ${env} ${index + 1}`} type="url" value={addresses[env] || ''} onChange={event => onChange({ ...addresses, [env]: event.target.value })} placeholder={`https://${env}.api.example.com/gateway`} />
        <span>
          <button type="button" className="icon-button danger" title="移除地址" aria-label={`移除接口地址 ${env} ${index + 1}`} onClick={() => onChange(Object.fromEntries(Object.entries(addresses).filter(([key]) => key !== env)))}><Trash2 size={13} /></button>
        </span></div>
      </div>)}
    </div>
    {!Object.keys(addresses).length && <small className="admin-service-address-empty">点击＋添加环境地址</small>}
    {available.length > 0 && <div className="admin-service-address-add">
      <button type="button" className="admin-button" aria-label={`添加接口请求地址 ${index + 1}`} onClick={() => setAdding(value => !value)}><Plus size={14} />添加地址</button>
      {adding && <select className="admin-service-address-picker" aria-label={`选择地址环境 ${index + 1}`} value="" onChange={event => {
        if (event.target.value) { onChange({ ...addresses, [event.target.value]: '' }); setAdding(false) }
      }}><option value="" disabled>选择要添加的环境</option>{available.map(env => <option key={env} value={env}>{env}</option>)}</select>}
    </div>}
  </div>
}

function ServiceDrawer({ title, children, error, notice, uploading, onClose, onConfirm }) {
  const dialogRef = useRef(null)
  const bodyRef = useRef(null)
  useEffect(() => {
    if (error || notice) bodyRef.current?.scrollTo({ top: 0 })
  }, [error, notice])
  useEffect(() => {
    const dialog = dialogRef.current
    const opener = document.activeElement
    const overflow = document.body.style.overflow
    dialog.showModal()
    document.body.style.overflow = 'hidden'
    return () => {
      dialog.close()
      document.body.style.overflow = overflow
      if (opener?.isConnected) opener.focus({ preventScroll: true })
    }
  }, [])
  return <dialog ref={dialogRef} className="admin-service-drawer" aria-labelledby="service-drawer-title" onCancel={event => { event.preventDefault(); onClose() }} onClick={event => {
    if (event.target !== event.currentTarget) return
    const bounds = event.currentTarget.getBoundingClientRect()
    if (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom) onClose()
  }}>
    <form className="admin-main admin-service-drawer-form" onSubmit={event => { event.preventDefault(); onConfirm() }}>
      <header className="admin-service-drawer-header"><div><h2 id="service-drawer-title">{title}</h2><p>配置服务来源、环境地址及请求方式</p></div><button type="button" className="icon-button" aria-label="关闭服务抽屉" onClick={onClose}><X size={18} /></button></header>
      <div className="admin-service-drawer-body" ref={bodyRef}>
        {error && <div className="admin-message error" role="alert"><AlertCircle size={16} /><span>{error}</span></div>}
        {notice && <div className="admin-message success" role="status"><CheckCircle2 size={16} /><span>{notice}</span></div>}
        <fieldset disabled={uploading}>{children}</fieldset>
      </div>
      <footer className="admin-service-drawer-footer"><small>确认后，点击“保存配置”生效</small><div><button type="button" className="admin-button" onClick={onClose}>取消</button><button type="submit" className="admin-button primary" disabled={uploading}><CheckCircle2 size={15} />{uploading ? '上传中…' : '确认服务'}</button></div></footer>
    </form>
  </dialog>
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
  const [loginDisabled, setLoginDisabled] = useState(false)
  const [account, setAccount] = useState('')
  const [password, setPassword] = useState('')
  const [view, setView] = useState('list')
  const [json, setJson] = useState('')
  const [message, setMessage] = useState(null)
  const [collapsedServiceCards, setCollapsedServiceCards] = useState(() => {
    const stored = readStorage('aggregator.admin.collapsedServiceCards', [])
    return new Set(Array.isArray(stored) ? stored.filter(id => typeof id === 'string') : [])
  })
  const [stylesCollapsed, setStylesCollapsed] = useState(() => readStorage('aggregator.admin.stylesCollapsed', false) === true)
  const [apiEnvDraft, setApiEnvDraft] = useState('')
  const [serviceEditor, setServiceEditor] = useState(null)
  const uploadController = useRef(null)
  useEffect(() => () => uploadController.current?.abort(), [])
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
  useEffect(() => {
    writeStorage('aggregator.admin.stylesCollapsed', stylesCollapsed)
  }, [stylesCollapsed])
  useEffect(() => {
    writeStorage('aggregator.admin.collapsedServiceCards', [...collapsedServiceCards])
  }, [collapsedServiceCards])

  const applySnapshot = useCallback(data => {
    setConfig(data.config)
    setSavedConfig(data.config)
    setJson(JSON.stringify(data.config, null, 2))
    setRevision(data.revision)
    setRequiresAuth(data.requiresAuth)
    setApiEnvDraft('')
    setLocked(false)
    setLoginDisabled(false)
  }, [])
  const handleLoadError = useCallback((error, attemptedLogin = false) => {
    if (error.status === 403) {
      setLocked(true)
      setLoginDisabled(true)
      setSavedConfig(null)
      setConfig({ mode: 'proxy', spes: [] })
      setJson('')
    }
    if (error.status === 401) {
      setLocked(true)
      setLoginDisabled(false)
      setSavedConfig(null)
      setConfig({ mode: 'proxy', spes: [] })
      setJson('')
    }
    if (error.status !== 401 || attemptedLogin) setMessage({ error: true, text: `${attemptedLogin ? '登录失败' : '配置加载失败'}：${error.message}` })
  }, [])
  const loadConfig = useCallback(async signal => {
    try {
      const data = await fetchAdminConfig(signal)
      if (signal?.aborted) return
      applySnapshot(data)
      setAccount('')
      setPassword('')
    } catch (error) {
      if (signal?.aborted) return
      handleLoadError(error)
    } finally {
      if (!signal?.aborted) setLoading(false)
    }
  }, [applySnapshot, handleLoadError])
  useEffect(() => {
    const controller = new AbortController()
    fetchAdminConfig(controller.signal).then(data => {
      if (!controller.signal.aborted) applySnapshot(data)
    }).catch(error => {
      if (!controller.signal.aborted) handleLoadError(error)
    }).finally(() => {
      if (!controller.signal.aborted) setLoading(false)
    })
    return () => controller.abort()
  }, [applySnapshot, handleLoadError])

  const login = async event => {
    event.preventDefault()
    setLoading(true)
    setMessage(null)
    try {
      const response = await fetch(`${AGGREGATOR_PATH}/admin/login`, {
        method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ account: account.trim(), password }),
      })
      const data = await response.json()
      if (!response.ok) throw Object.assign(new Error(data.error || `HTTP ${response.status}`), { status: response.status })
      await loadConfig()
    } catch (error) {
      handleLoadError(error, true)
    } finally {
      setPassword('')
      setLoading(false)
    }
  }
  const logout = async () => {
    if (!confirmDiscardChanges()) return
    setLoading(true)
    try {
      const response = await fetch(`${AGGREGATOR_PATH}/admin/logout`, { method: 'POST', credentials: 'same-origin' })
      if (!response.ok) {
        const data = await response.json()
        throw new Error(data.error || `HTTP ${response.status}`)
      }
      setLocked(true); setAccount(''); setPassword(''); setSavedConfig(null); setConfig({ spes: [] }); setJson(''); setMessage(null); setApiEnvDraft('')
    } catch (error) {
      setMessage({ error: true, text: `退出登录失败：${error.message}` })
    } finally {
      setLoading(false)
    }
  }

  const openServiceEditor = index => {
    setMessage(null)
    const draft = index === null
      ? { id: '', name: '', apiBaseUrls: {}, swaggerJsonUrl: '', swaggerJsonSource: 'url', mode: 'direct', proxyTimeoutMs: DEFAULT_PROXY_TIMEOUT_MS, enableTryPanel: false }
      : structuredClone(config.spes[index])
    setServiceEditor({ index, draft, initialDraft: JSON.stringify(draft), error: '', notice: '', uploading: false })
  }
  const closeServiceEditor = () => {
    uploadController.current?.abort()
    setServiceEditor(null)
  }
  const updateServiceDraft = (field, value) => {
    setServiceEditor(previous => previous ? { ...previous, error: '', notice: '', draft: {
      ...previous.draft, [field]: value,
      ...(field === 'apiBaseUrls' && !Object.values(value).some(Boolean) ? { enableTryPanel: false } : {}),
    } } : previous)
  }
  const confirmServiceEditor = () => {
    if (!serviceEditor || serviceEditor.uploading) return
    try {
      const service = normalizeConfig({ apiEnvs: config.apiEnvs, spes: [serviceEditor.draft] }).spes[0]
      if (config.spes.some((entry, index) => index !== serviceEditor.index && entry.id === service.id)) throw new Error('服务 ID 已存在，请使用不同的 ID。')
      setConfig(previous => ({ ...previous, spes: serviceEditor.index === null ? [...previous.spes, service]
        : previous.spes.map((entry, index) => index === serviceEditor.index ? service : entry) }))
      const oldId = config.spes[serviceEditor.index]?.id
      if (oldId && oldId !== service.id) setCollapsedServiceCards(previous => {
        if (!previous.has(oldId)) return previous
        const next = new Set(previous)
        next.delete(oldId)
        next.add(service.id)
        return next
      })
      setServiceEditor(null)
      setMessage(null)
    } catch (error) {
      setServiceEditor(previous => ({ ...previous, error: error.message }))
    }
  }
  const uploadSwaggerJson = async file => {
    if (!file) return
    const service = serviceEditor.draft
    if (!/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,99}$/.test(service?.id || '')) {
      setServiceEditor(previous => ({ ...previous, error: '请先填写有效的服务 ID，再上传 Swagger JSON。' }))
      return
    }
    uploadController.current?.abort()
    const controller = new AbortController()
    uploadController.current = controller
    setServiceEditor(previous => ({ ...previous, uploading: true, error: '', notice: '' }))
    try {
      const document = JSON.parse(await file.text())
      const response = await fetch(`${AGGREGATOR_PATH}/admin/specs/${encodeURIComponent(service.id)}/swagger-json`, {
        signal: controller.signal,
        method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ document, fileName: file.name }),
      })
      const data = await response.json()
      if (!response.ok) throw new Error(data.error || `HTTP ${response.status}`)
      if (controller.signal.aborted) return
      setServiceEditor(previous => previous ? { ...previous, uploading: false,
        draft: { ...previous.draft, swaggerJsonFile: true, swaggerJsonFileId: data.fileId, swaggerJsonFileName: file.name, swaggerJsonSource: 'file' },
        notice: `已上传 ${file.name}。确认服务并保存配置后生效。`,
      } : previous)
    } catch (error) {
      if (!controller.signal.aborted) setServiceEditor(previous => previous ? { ...previous, uploading: false, error: `Swagger JSON 上传失败：${error.message}` } : previous)
    }
  }
  const moveServiceTo = (index, target) => {
    setMessage(null)
    setConfig(previous => {
      if (target < 0 || target >= previous.spes.length) return previous
      return { ...previous, spes: moveItem(previous.spes, index, target) }
    })
  }
  const serviceSorting = useDragSort(config.spes.length, moveServiceTo)
  const moveService = (index, direction) => moveServiceTo(index, index + direction)
  const addApiEnv = () => {
    const env = apiEnvDraft.trim()
    if (config.apiEnvs.length >= 32) {
      setMessage({ error: true, text: '最多支持 32 个 API 环境。' })
      return
    }
    if (!/^[\p{L}\p{N}][\p{L}\p{N}._-]{0,31}$/u.test(env) || ['__proto__', 'constructor', 'prototype'].includes(env.toLowerCase())) {
      setMessage({ error: true, text: '环境名称需以字母或数字开头，只能包含字母、数字、点、下划线或短横线，最多 32 个字符。' })
      return
    }
    if (config.apiEnvs.some(item => item.toLocaleLowerCase() === env.toLocaleLowerCase())) {
      setMessage({ error: true, text: `API 环境 ${env} 已存在。` })
      return
    }
    setConfig(previous => ({
      ...previous,
      apiEnvs: [...previous.apiEnvs, env],
    }))
    setApiEnvDraft('')
    setMessage(null)
  }
  const removeApiEnv = env => {
    if (config.apiEnvs.length <= 1) return
    const hasAddresses = config.spes.some(service => service.apiBaseUrls?.[env]?.trim())
    if (hasAddresses && !window.confirm(`删除环境 ${env} 会同时移除所有服务在该环境下的接口请求地址，确定继续吗？`)) return
    setConfig(previous => ({
      ...previous,
      apiEnvs: previous.apiEnvs.filter(item => item !== env),
      spes: previous.spes.map(service => {
        const apiBaseUrls = { ...service.apiBaseUrls }
        delete apiBaseUrls[env]
        return { ...service, apiBaseUrls, enableTryPanel: Object.values(apiBaseUrls).some(Boolean) ? service.enableTryPanel : false }
      }),
    }))
    setMessage(null)
  }
  const renameApiEnv = (env, input) => {
    const name = input.value.trim()
    if (name === env) { input.value = env; return }
    if (!/^[\p{L}\p{N}][\p{L}\p{N}._-]{0,31}$/u.test(name)
      || ['__proto__', 'constructor', 'prototype'].includes(name.toLowerCase())
      || config.apiEnvs.some(item => item !== env && item.toLowerCase() === name.toLowerCase())) {
      input.value = env
      setMessage({ error: true, text: '环境名称无效或与其他环境重复。' })
      return
    }
    setConfig(previous => ({
      ...previous,
      apiEnvs: previous.apiEnvs.map(item => item === env ? name : item),
      spes: previous.spes.map(service => ({ ...service, apiBaseUrls: Object.fromEntries(
        Object.entries(service.apiBaseUrls || {}).map(([key, value]) => [key === env ? name : key, value]),
      ) })),
    }))
    setMessage(null)
  }
  const toggleServiceCard = index => setCollapsedServiceCards(previous => {
    const id = config.spes[index].id
    const next = new Set(previous)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    return next
  })
  const allServiceCardsCollapsed = config.spes.length > 0 && config.spes.every(service => collapsedServiceCards.has(service.id))
  const toggleAllServiceCards = () => setCollapsedServiceCards(allServiceCardsCollapsed
    ? new Set()
    : new Set(config.spes.map(service => service.id)))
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
      if (next === 'list') {
        const parsed = JSON.parse(json)
        if (parsed.configPropertyVersion !== savedConfig?.configPropertyVersion) {
          throw new Error('configPropertyVersion 由程序管理，不能在 JSON 中修改。')
        }
        setConfig(normalizeConfig(parsed))
      }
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
      const source = view === 'json' ? JSON.parse(json) : config
      if (source.configPropertyVersion !== savedConfig?.configPropertyVersion) {
        throw new Error('configPropertyVersion 由程序管理，不能在 JSON 中修改。')
      }
      settings = normalizeConfig(source)
    } catch (error) {
      setMessage({ error: true, text: `配置校验失败：${error.message}` })
      return
    }
    if (settings.allowLogin === false && savedConfig?.allowLogin !== false
      && !window.confirm('关闭管理登录后，管理配置、Swagger 文件上传和保存操作都会被禁止。需要手动编辑配置文件将 allowLogin 改回 true 才能恢复。仍要关闭吗？')) return
    setSaving(true)
    try {
      const response = await fetch(`${AGGREGATOR_PATH}/config`, {
        method: 'PUT', credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json', 'If-Match': revision,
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
        }
        throw new Error(data.error || `HTTP ${response.status}`)
      }
      setConfig(data.config)
      setSavedConfig(data.config)
      setJson(JSON.stringify(data.config, null, 2))
      setRevision(data.revision)
      if (data.config.allowLogin === false) {
        setLocked(true)
        setLoginDisabled(true)
        setSavedConfig(null)
        setConfig({ mode: 'proxy', spes: [] })
        setJson('')
        return
      }
      setMessage({ error: false, text: '配置已保存并生效' })
      const channel = new BroadcastChannel('swagger-aggregator-config')
      channel.postMessage('updated')
      channel.close()
    } catch (error) {
      setMessage({ error: true, text: `保存失败：${error.message}` })
    } finally { setSaving(false) }
  }
  const renderServiceFields = (service, index) => (
    <div className="admin-service-card-body">
      <div className="admin-service-card-fields">
        <label><span>服务 ID</span><input aria-label={`服务 ID ${index + 1}`} value={service.id} onChange={event => updateServiceDraft('id', event.target.value)} required disabled={serviceEditor.uploading} pattern="[a-zA-Z0-9][a-zA-Z0-9_-]{0,99}" /></label>
        <label><span>显示名称</span><input aria-label={`显示名称 ${index + 1}`} value={service.name} onChange={event => updateServiceDraft('name', event.target.value)} /></label>
      </div>
      <ServiceApiAddresses service={service} index={index} apiEnvs={config.apiEnvs} onChange={value => updateServiceDraft('apiBaseUrls', value)} />
      <div className="admin-swagger-editor">
        <div className="admin-swagger-editor-heading">
          <span>Swagger JSON 来源</span>
          <div className="admin-swagger-source-switch" role="radiogroup" aria-label={`Swagger JSON 来源 ${index + 1}`}>
            <label className={(service.swaggerJsonSource || (service.swaggerJsonFile ? 'file' : 'url')) === 'url' ? 'selected' : ''}><input type="radio" name={`swagger-source-${index}`} value="url" checked={(service.swaggerJsonSource || (service.swaggerJsonFile ? 'file' : 'url')) === 'url'} onChange={() => updateServiceDraft('swaggerJsonSource', 'url')} /><span>URL</span></label>
            <label className={(service.swaggerJsonSource || (service.swaggerJsonFile ? 'file' : 'url')) === 'file' ? 'selected' : ''}><input type="radio" name={`swagger-source-${index}`} value="file" checked={(service.swaggerJsonSource || (service.swaggerJsonFile ? 'file' : 'url')) === 'file'} onChange={() => updateServiceDraft('swaggerJsonSource', 'file')} /><span>文件</span></label>
          </div>
        </div>
        {(service.swaggerJsonSource || (service.swaggerJsonFile ? 'file' : 'url')) === 'url' ? (
          <label className="admin-swagger-url-field"><span className="mobile-field-label">Swagger JSON 地址</span><input aria-label={`Swagger JSON 地址 ${index + 1}`} type="url" value={service.swaggerJsonUrl} onChange={event => updateServiceDraft('swaggerJsonUrl', event.target.value)} placeholder="https://docs.example.com/swagger/v1/swagger.json" required /></label>
        ) : (
          <div className="admin-swagger-file-field">
            <input aria-label={`上传 Swagger JSON ${index + 1}`} type="file" accept=".json,application/json" onChange={event => { uploadSwaggerJson(event.target.files?.[0]); event.target.value = '' }} />
            {service.swaggerJsonFile
              ? <span className="admin-swagger-current-file"><FileJson size={16} aria-hidden="true" /><strong>当前文件</strong><span title={service.swaggerJsonFileName || 'Swagger JSON'}>{service.swaggerJsonFileName || 'Swagger JSON'}</span></span>
              : <small>选择 Swagger / OpenAPI JSON 文件上传</small>}
          </div>
        )}
      </div>
      <div className="admin-service-options">
        <div className="admin-service-option"><span>连接模式</span><div className="admin-mode-options" role="radiogroup" aria-label={`连接模式 ${index + 1}`}>
          {['direct', 'proxy'].map(mode => <label key={mode} className={(service.mode || 'direct') === mode ? 'selected' : ''}><input type="radio" name={`service-mode-${index}`} value={mode} checked={(service.mode || 'direct') === mode} disabled={view === 'json'} onChange={() => updateServiceDraft('mode', mode)} /><span>{mode === 'proxy' ? '代理模式' : '直连模式'}</span></label>)}
        </div></div>
        <label className="admin-service-option"><span>代理超时（毫秒）</span><input aria-label={`代理超时（毫秒） ${index + 1}`} type="number" min="1" max={MAX_PROXY_TIMEOUT_MS} step="1" required disabled={view === 'json'} value={service.proxyTimeoutMs ?? DEFAULT_PROXY_TIMEOUT_MS} onChange={event => updateServiceDraft('proxyTimeoutMs', Number(event.target.value))} /></label>
        <label className="admin-service-option admin-service-try-option"><span>测试面板</span><span><input aria-label={`启用测试面板 ${index + 1}`} type="checkbox" checked={Boolean(service.enableTryPanel && Object.values(service.apiBaseUrls || {}).some(Boolean))} disabled={view === 'json' || !Object.values(service.apiBaseUrls || {}).some(Boolean)} onChange={event => updateServiceDraft('enableTryPanel', event.target.checked)} />启用测试面板</span></label>
      </div>
    </div>
  )
  const dirty = savedConfig && (view === 'json'
    ? json !== JSON.stringify(savedConfig, null, 2)
    : JSON.stringify(config) !== JSON.stringify(savedConfig))
  const hasUnsavedChanges = Boolean(!locked && savedConfig && (dirty || apiEnvDraft.trim()
    || (serviceEditor && (serviceEditor.uploading || JSON.stringify(serviceEditor.draft) !== serviceEditor.initialDraft))))
  useEffect(() => {
    if (!hasUnsavedChanges) return
    const beforeUnload = event => {
      event.preventDefault()
      event.returnValue = ''
    }
    window.addEventListener('beforeunload', beforeUnload)
    return () => window.removeEventListener('beforeunload', beforeUnload)
  }, [hasUnsavedChanges])
  const confirmDiscardChanges = () => !hasUnsavedChanges || window.confirm('有未保存的配置，继续操作将丢失这些修改。确定继续吗？')
  return (
    <div className="admin-page">
      <header className="admin-header">
        <a className="admin-brand" href="/" title={config.logoText ?? DEFAULT_UI_CONFIG.logoText}><Terminal size={22} /><span>{config.logoText ?? DEFAULT_UI_CONFIG.logoText}</span></a>
        <div className="admin-header-actions">
          {requiresAuth && !locked && <button className="icon-button" title="退出登录" aria-label="退出登录" disabled={loading || saving} onClick={logout}><LogOut size={17} /></button>}
          <button className="icon-button" title="切换主题" aria-label="切换主题" onClick={() => setTheme(value => value === 'dark' ? 'light' : 'dark')}>{theme === 'dark' ? <Sun size={17} /> : <Moon size={17} />}</button>
          <a className="admin-back" href="/"><ArrowLeft size={15} />接口文档</a>
        </div>
      </header>
      {locked && loginDisabled ? (
        <div className="admin-main admin-login admin-login-disabled" role="status">
          <div className="admin-title-row"><h1>管理登录已关闭</h1></div>
          <div className="admin-login-warning"><AlertCircle size={19} /><span>当前配置禁止管理页登录。请手动编辑配置文件，将 <code>allowLogin</code> 改为 <code>true</code> 后重试。</span></div>
          <a className="admin-button" href="/"><ArrowLeft size={15} />返回文档</a>
        </div>
      ) : locked ? (
        <form className="admin-main admin-login" onSubmit={login}>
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
          <div className="admin-title-info"><h1>配置管理</h1><span className="admin-saved-time">最近保存：{formatSavedAt(savedConfig?.lastSavedAt)}</span></div>
          <div className="admin-actions">
            {dirty && <span className="unsaved-indicator">未保存</span>}
            <button type="button" className="admin-button" onClick={() => { if (!confirmDiscardChanges()) return; setApiEnvDraft(''); setLoading(true); setMessage(null); loadConfig() }} disabled={loading || saving}><RefreshCw size={15} className={loading ? 'spin' : ''} />重新加载</button>
            <button type="submit" className="admin-button primary" disabled={loading || saving || !savedConfig}><Save size={15} />{saving ? '保存中…' : '保存配置'}</button>
          </div>
        </div>
        {message && <div className={`admin-message ${message.error ? 'error' : 'success'}`} role={message.error ? 'alert' : 'status'}>
          {message.error ? <AlertCircle size={17} /> : <CheckCircle2 size={17} />}
          <span>{message.text}</span>
          <button type="button" className="icon-button admin-message-close" aria-label="关闭提示" title="关闭提示" onClick={() => setMessage(null)}><X size={15} /></button>
        </div>}
        <fieldset className="admin-fields" disabled={loading || saving}>
          <section className="admin-appearance-section" id="admin-appearance" aria-labelledby="admin-appearance-title">
            <h2 id="admin-appearance-title">界面设置</h2>
            <div className="admin-appearance-options">
              <label className="admin-logo-option"><input type="checkbox" checked={config.isShowLogo ?? false} disabled={view === 'json'} onChange={event => {
                setConfig(previous => ({ ...previous, isShowLogo: event.target.checked })); setMessage(null)
              }} />显示 Logo</label>
              <label className="admin-logo-text-option"><span>Logo 文字</span><input aria-label="Logo 文字" type="text" required maxLength={100} disabled={view === 'json'} value={config.logoText ?? DEFAULT_UI_CONFIG.logoText} onChange={event => {
                setConfig(previous => ({ ...previous, logoText: event.target.value })); setMessage(null)
              }} /></label>
              <label className="admin-width-option"><span>侧边栏最大宽度（px）</span><input type="number" min={MIN_SIDEBAR_WIDTH} step="1" required disabled={view === 'json'} value={Number.parseInt(config.sidebarMaxWidth, 10) || ''} onChange={event => {
                setConfig(previous => ({ ...previous, sidebarMaxWidth: `${event.target.value}px` })); setMessage(null)
              }} /></label>
              <label className="admin-login-option"><input type="checkbox" checked={config.allowLogin !== false} disabled={view === 'json'} onChange={event => {
                const allowLogin = event.target.checked
                setConfig(previous => ({ ...previous, allowLogin })); setMessage(null)
              }} />允许管理页登录</label>
              {config.allowLogin === false && <div className="admin-login-warning" role="alert"><AlertCircle size={18} /><span><strong>注意：保存后管理登录将立即关闭。</strong>此后不能通过管理页修改配置；需要手动编辑配置文件，将 <code>allowLogin</code> 改回 <code>true</code> 才能恢复。</span></div>}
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
              <div className="admin-styles-title-row"><h2 id="admin-styles-title">文档样式 <span className="admin-style-count">{Object.keys(DEFAULT_STYLE_CONFIG).length} 项</span></h2><button type="button" className="admin-button" aria-label={stylesCollapsed ? '展开文档样式' : '折叠文档样式'} aria-expanded={!stylesCollapsed} aria-controls="admin-style-grid" onClick={() => setStylesCollapsed(value => !value)}>{stylesCollapsed ? <ChevronDown size={14} /> : <ChevronUp size={14} />}{stylesCollapsed ? '展开' : '收起'}</button></div>
              {!stylesCollapsed && <div className="admin-style-heading"><span>元素</span><span>深色主题</span><span>浅色主题</span><span>字号</span><span>默认值</span></div>}
            </div>
            <div className="admin-style-grid" id="admin-style-grid" hidden={stylesCollapsed}>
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
                {view === 'list' && config.spes.length > 0 && <button className="admin-button" type="button" aria-label={allServiceCardsCollapsed ? '全部展开服务卡片' : '全部收起服务卡片'} onClick={toggleAllServiceCards}>
                  {allServiceCardsCollapsed ? <ChevronDown size={15} /> : <ChevronUp size={15} />}{allServiceCardsCollapsed ? '全部展开' : '全部收起'}
                </button>}
                {view === 'list' && <button className="admin-button" type="button" onClick={() => openServiceEditor(null)}><Plus size={15} />添加服务</button>}
              </div>
            </div>
            {view === 'list' && <div className="admin-api-envs-editor">
              <div className="admin-api-envs-heading"><strong>API 环境</strong><small>每个服务可独立排序地址，默认选用第一个已配置地址的环境。</small></div>
              <div className="admin-api-env-list">
                {config.apiEnvs.map((env, index) => <div className="admin-api-env-chip" key={env}>
                  <input aria-label={`API 环境名称 ${index + 1}`} defaultValue={env} maxLength={32} onBlur={event => renameApiEnv(env, event.target)} onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); event.target.blur() } }} />
                  <button type="button" className="icon-button danger" title={`删除 ${env}`} aria-label={`删除 API 环境 ${env}`} disabled={config.apiEnvs.length <= 1} onClick={() => removeApiEnv(env)}><Trash2 size={13} /></button>
                </div>)}
                <div className="admin-api-env-add">
                  <input aria-label="新 API 环境名称" value={apiEnvDraft} maxLength={32} placeholder="例如 qa" onChange={event => setApiEnvDraft(event.target.value)} onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); addApiEnv() } }} />
                  <button type="button" className="admin-button" onClick={addApiEnv}><Plus size={14} />添加环境</button>
                </div>
              </div>
            </div>}
            {view === 'json' ? (
              <><p className="admin-json-note">配置版本 <code>{savedConfig?.configPropertyVersion ?? config.configPropertyVersion}</code> 由程序管理，修改后无法切换或保存。</p><textarea className="admin-json" aria-label="JSON 配置" spellCheck={false} value={json} onChange={event => { setJson(event.target.value); setMessage(null) }} /></>
            ) : (
              <div className="admin-service-list">
                {config.spes.map((service, index) => (
                  <div key={index} {...serviceSorting.itemProps(index, `admin-service-row${collapsedServiceCards.has(service.id) ? ' collapsed' : ''}`)}>
                    <div className="admin-service-card-header">
                      <button {...serviceSorting.handleProps(index)} aria-label={`拖动服务 ${index + 1}`}><GripVertical size={16} /></button>
                      <div className="admin-service-card-title"><strong title={service.name || `服务 ${index + 1}`}>{service.name || `服务 ${index + 1}`}</strong><code title={service.id}>{service.id || '未填写服务 ID'}</code></div>
                      <div className="admin-service-row-actions">
                        <button className="icon-button" type="button" title="编辑服务" aria-label={`编辑服务 ${index + 1}`} onClick={() => openServiceEditor(index)}><Pencil size={15} /></button>
                        <button className="icon-button" type="button" title={collapsedServiceCards.has(service.id) ? '展开服务卡片' : '折叠服务卡片'} aria-label={`${collapsedServiceCards.has(service.id) ? '展开' : '折叠'}服务卡片 ${index + 1}`} aria-expanded={!collapsedServiceCards.has(service.id)} onClick={() => toggleServiceCard(index)}>
                          {collapsedServiceCards.has(service.id) ? <ChevronRight size={15} /> : <ChevronDown size={15} />}
                        </button>
                        <button className="icon-button" type="button" title="上移" aria-label={`上移服务 ${index + 1}`} disabled={index === 0} onClick={() => moveService(index, -1)}><ArrowUp size={15} /></button>
                        <button className="icon-button" type="button" title="下移" aria-label={`下移服务 ${index + 1}`} disabled={index === config.spes.length - 1} onClick={() => moveService(index, 1)}><ArrowDown size={15} /></button>
                        <button className="icon-button danger" type="button" title="删除服务" aria-label={`删除服务 ${index + 1}`} onClick={() => {
                          setConfig(previous => ({ ...previous, spes: previous.spes.filter((_, position) => position !== index) }))
                          setCollapsedServiceCards(previous => new Set([...previous].filter(id => id !== service.id)))
                          setMessage(null)
                        }}><Trash2 size={16} /></button>
                      </div>
                    </div>
                    {!collapsedServiceCards.has(service.id) && <div className="admin-service-summary">
                      <div className="admin-service-summary-status"><span>{service.mode === 'proxy' ? '代理模式' : '直连模式'}</span><span>超时 {service.proxyTimeoutMs} ms</span><span>测试面板{service.enableTryPanel ? '已启用' : '已关闭'}</span></div>
                      {Object.entries(service.apiBaseUrls || {}).filter(([, url]) => url).map(([env, url]) => <div className="admin-service-summary-address" key={env}><span title={env}>{env}</span><span title={url}>{url}</span></div>)}
                      <div className="admin-service-summary-source"><FileJson size={14} /><span title={service.swaggerJsonSource === 'file' ? service.swaggerJsonFileName : service.swaggerJsonUrl}>{service.swaggerJsonSource === 'file' ? service.swaggerJsonFileName : service.swaggerJsonUrl}</span></div>
                    </div>}
                  </div>
                ))}
                {!config.spes.length && <div className="admin-empty">{loading ? '加载配置…' : '暂无服务'}</div>}
              </div>
            )}
          </section>
        </fieldset>
        </form>
      </div>}
      {serviceEditor && !locked && <ServiceDrawer title={serviceEditor.index === null ? '新增服务' : '编辑服务'} error={serviceEditor.error} notice={serviceEditor.notice} uploading={serviceEditor.uploading} onClose={closeServiceEditor} onConfirm={confirmServiceEditor}>
        {renderServiceFields(serviceEditor.draft, serviceEditor.index ?? config.spes.length)}
      </ServiceDrawer>}
    </div>
  )
}

export default AdminPage
