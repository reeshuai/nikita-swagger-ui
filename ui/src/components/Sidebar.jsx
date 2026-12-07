import { useState, useMemo, useEffect, useRef } from 'react'
import { Terminal, Server, ChevronDown, Search, X, LoaderCircle, RefreshCw, AlertCircle, ChevronsDownUp, ChevronsUpDown, Copy, Check } from 'lucide-react'
import { configuredTextStyle } from '../utils/configuredStyle'
import { copyText } from '../utils/clipboard'
import CopyButton from './CopyButton'
import './Sidebar.scss'

function Sidebar({ endpoints, selectedEndpoint, onSelectEndpoint, apiInfo, width, isShowLogo, logoText, specs, selectedSpec, onSelectSpec, loading, configLoading, hasApiData, error, onRetry, tags = [], styles, theme }) {
  const [searchTerm, setSearchTerm] = useState('')
  const [collapsedGroups, setCollapsedGroups] = useState(() => new Set())
  const [serviceMenuOpen, setServiceMenuOpen] = useState(false)
  const [copiedPath, setCopiedPath] = useState('')
  const serviceSelectRef = useRef(null)
  useEffect(() => {
    const closeOnOutsideClick = event => {
      if (!serviceSelectRef.current?.contains(event.target)) setServiceMenuOpen(false)
    }
    const closeOnEscape = event => {
      if (event.key === 'Escape') setServiceMenuOpen(false)
    }
    document.addEventListener('pointerdown', closeOnOutsideClick)
    document.addEventListener('keydown', closeOnEscape)
    return () => {
      document.removeEventListener('pointerdown', closeOnOutsideClick)
      document.removeEventListener('keydown', closeOnEscape)
    }
  }, [])
  useEffect(() => {
    if (!copiedPath) return
    const timer = window.setTimeout(() => setCopiedPath(''), 1200)
    return () => window.clearTimeout(timer)
  }, [copiedPath])
  const copyPath = async path => {
    try {
      await copyText(path)
      setCopiedPath(path)
    } catch {
      setCopiedPath('')
    }
  }
  const filteredEndpoints = useMemo(() => {
    const term = searchTerm.trim().toLowerCase()
    return endpoints.filter(endpoint => !term || [
      endpoint.path, endpoint.method, endpoint.group, endpoint.operation.summary, endpoint.operation.description,
    ].some(value => value?.toLowerCase().includes(term)))
  }, [endpoints, searchTerm])
  const groupedEndpoints = useMemo(() => filteredEndpoints.reduce((groups, endpoint) => {
    ;(groups[endpoint.group] ||= []).push(endpoint)
    return groups
  }, Object.create(null)), [filteredEndpoints])
  const tagDescriptions = useMemo(() => new Map(tags.map(tag => [tag.name, tag.description]).filter(([, description]) => description)), [tags])
  const groupNames = Object.keys(groupedEndpoints)
  const allGroupsCollapsed = groupNames.length > 0 && groupNames.every(group => collapsedGroups.has(group))
  const toggleGroup = group => setCollapsedGroups(previous => {
    const next = new Set(previous)
    if (next.has(group)) next.delete(group)
    else next.add(group)
    return next
  })
  const setAllGroupsCollapsed = collapsed => setCollapsedGroups(collapsed ? new Set(groupNames) : new Set())
  return (
    <aside id="service-sidebar" className="sidebar" style={{ width }} aria-label="服务与接口导航">
      <div className="sidebar-header">
        {isShowLogo && <div className="logo-row">
          <div className="logo-left"><Terminal className="logo-icon" /><span className="logo-text" title={logoText}>{logoText}</span></div>
          <span className="service-count">{specs.length}</span>
        </div>}
        <div className="service-select-section">
          <label className="search-label" htmlFor="service-select">服务</label>
          <div className={`service-select-wrapper ${serviceMenuOpen ? 'open' : ''}`} ref={serviceSelectRef}>
            <button id="service-select" type="button" className="service-select-trigger" aria-label="服务" aria-haspopup="listbox" aria-expanded={serviceMenuOpen} disabled={configLoading || !specs.length} title={selectedSpec?.name || (configLoading ? '加载配置…' : '暂无服务')} onClick={() => setServiceMenuOpen(open => !open)}>
              <Server size={16} />
              <span>{selectedSpec?.name || (configLoading ? '加载配置…' : '暂无服务')}</span>
              <ChevronDown size={14} className="service-select-chevron" />
            </button>
            {serviceMenuOpen && <div className="service-select-menu" role="listbox" aria-label="选择服务">
              {specs.map(spec => <button key={spec.id} type="button" role="option" data-service-id={spec.id} aria-selected={spec.id === selectedSpec?.id} className="service-select-option" onClick={() => {
                onSelectSpec(spec.id)
                setSearchTerm('')
                setServiceMenuOpen(false)
              }} title={spec.name}>{spec.name}</button>)}
            </div>}
          </div>
        </div>
        <div className="service-information">
          <span className="subtitle" title={apiInfo?.title}>{apiInfo?.title || selectedSpec?.id || 'API documentation'}</span>
          {apiInfo?.version && <span className="api-version" title={`v${apiInfo.version}`}>v{apiInfo.version}</span>}
          <span className={`service-status ${loading ? 'loading' : error ? 'error' : hasApiData ? 'ready' : ''}`}>
            <span />{loading ? '连接中' : error ? '连接失败' : hasApiData ? `${endpoints.length} 个接口` : '未连接'}
          </span>
        </div>
      </div>
      <div className="search-section">
        <div className="search-box">
          <Search className="search-icon" />
          <input className="search-input" aria-label="搜索接口" placeholder="搜索路径、名称或标签" value={searchTerm} onChange={event => setSearchTerm(event.target.value)} />
          {searchTerm && <span className="search-count" title="匹配接口数" aria-live="polite">{filteredEndpoints.length}</span>}
          {searchTerm && <button className="search-clear" aria-label="清空搜索" title="清空搜索" onClick={() => setSearchTerm('')}><X size={14} /></button>}
        </div>
        {groupNames.length > 0 && <div className="nav-group-actions">
          <button type="button" aria-label="全部展开" title="全部展开" onClick={() => setAllGroupsCollapsed(false)} disabled={!allGroupsCollapsed}><ChevronsDownUp size={15} /></button>
          <button type="button" aria-label="全部收起" title="全部收起" onClick={() => setAllGroupsCollapsed(true)} disabled={allGroupsCollapsed}><ChevronsUpDown size={15} /></button>
        </div>}
      </div>
      <nav className="nav-section" aria-label="接口列表">
        <div className="nav-section-inner">
          {loading ? (
            <div className="api-empty-state"><LoaderCircle className="spin" size={22} /><p className="empty-text">加载接口文档…</p></div>
          ) : !hasApiData ? (
            <div className="api-empty-state"><AlertCircle size={30} /><p className="empty-text">{error || '暂无接口文档'}</p><button className="retry-button-small" onClick={onRetry}><RefreshCw size={14} />重试</button></div>
          ) : !filteredEndpoints.length ? (
            <div className="no-results">{searchTerm ? '没有匹配的接口' : '文档中暂无接口'}</div>
          ) : Object.entries(groupedEndpoints).map(([group, entries]) => (
            <div key={group} className={`nav-group${entries.some(endpoint => `${endpoint.method} ${endpoint.path}` === selectedEndpoint) ? ' has-active-endpoint' : ''}`}>
              <div className="nav-group-heading">
                <button type="button" className="nav-group-toggle" aria-expanded={!collapsedGroups.has(group)} onClick={() => toggleGroup(group)}>
                  <span className="group-label" title={group} style={configuredTextStyle(styles, 'group-label', theme)}>{group}</span>
                  {tagDescriptions.get(group) && <span className="tag-description" title={tagDescriptions.get(group)} style={configuredTextStyle(styles, 'tag-description', theme)}>{tagDescriptions.get(group)}</span>}
                  <span className="group-count">{entries.length}</span>
                  <ChevronDown size={14} className={`nav-group-chevron ${collapsedGroups.has(group) ? 'collapsed' : ''}`} />
                </button>
                <CopyButton className="nav-copy-tag" text={[group, tagDescriptions.get(group)].filter(Boolean).join('\n')} label={`复制标签及描述 ${group}`} />
              </div>
              {!collapsedGroups.has(group) && <div className="nav-group-content">
                {entries.map(endpoint => {
                const key = `${endpoint.method} ${endpoint.path}`
                return (
                  <div key={key} className={`nav-item ${selectedEndpoint === key ? 'active' : ''}`}>
                    <button type="button" className="nav-copy-path" aria-label={`复制路径 ${endpoint.path}`} title={copiedPath === endpoint.path ? '已复制路径' : '复制路径'} onClick={() => copyPath(endpoint.path)}>
                      {copiedPath === endpoint.path ? <Check size={13} /> : <Copy size={13} />}
                    </button>
                    <button type="button" className="nav-item-select" onClick={() => onSelectEndpoint(key)} title={`${key}${endpoint.operation.summary ? ` · ${endpoint.operation.summary}` : ''}`} aria-current={selectedEndpoint === key ? 'page' : undefined}>
                      <span className="nav-item-left"><span className={`method ${endpoint.method.toLowerCase()}`} style={{ fontSize: styles?.path?.['font-size'] }}>{endpoint.method}</span><span className="path" style={configuredTextStyle(styles, 'path', theme)}>{endpoint.path}</span></span>
                      {endpoint.operation.summary && <span className="nav-summary" style={configuredTextStyle(styles, 'nav-summary', theme)}>{endpoint.operation.summary}</span>}
                    </button>
                  </div>
                )
                })}
              </div>}
            </div>
          ))}
        </div>
      </nav>
    </aside>
  )
}

export default Sidebar
