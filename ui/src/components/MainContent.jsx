import { useState, useMemo, useEffect } from 'react'
import { AlertCircle, RefreshCw, Settings, Copy, Check } from 'lucide-react'
import { useSchemaResolver, useApiRequest, useEndpointParams } from '../hooks'
import { requestContentType } from '../utils/request'
import { DocPanel, TryItPanel } from './main-content'
import './MainContent.scss'

const EMPTY_PARAMETERS = []

function EndpointCopyButton({ text, label }) {
  const [status, setStatus] = useState('')
  useEffect(() => {
    if (!status) return
    const timer = setTimeout(() => setStatus(''), 1500)
    return () => clearTimeout(timer)
  }, [status])
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text)
      setStatus('copied')
    } catch {
      setStatus('failed')
    }
  }
  return (
    <button type="button" className="endpoint-copy" aria-label={label}
      title={status === 'copied' ? '已复制' : status === 'failed' ? '复制失败，请重试' : label} onClick={copy}>
      {status === 'copied' ? <Check size={12} /> : <Copy size={12} />}
    </button>
  )
}

function validateRequiredParams(values, parameters, body, bodySchema, formSchema, op) {
  const errors = []
  const empty = value => value === undefined || value === null || value === '' || (Array.isArray(value) && !value.length)
  for (const parameter of parameters) {
    if (!parameter.required) continue
    const prefix = `${parameter.in || 'query'}_${parameter.name}`
    if (parameter.resolvedSchema?.properties) {
      for (const name of parameter.resolvedSchema.required || []) {
        if (empty(values[`${prefix}.${name}`])) errors.push(`${parameter.name}.${name} 是必填项`)
      }
    } else if (empty(values[prefix])) errors.push(`${parameter.name} 是必填项`)
  }
  if (formSchema) {
    for (const name of formSchema.required || []) {
      if (empty(values[`body_${name}`])) errors.push(`${name} 是必填项`)
    }
  } else if (bodySchema) {
    if (!body.trim()) {
      if (op?.requestBody?.required) errors.push('请求体是必填项')
    } else {
      try {
        const parsed = JSON.parse(body)
        for (const name of bodySchema.required || []) {
          if (empty(parsed?.[name])) errors.push(`请求体中的 ${name} 是必填项`)
        }
      } catch { errors.push('请求体不是有效的 JSON') }
    }
  }
  return errors
}

function MainContent({ operation, apiData, spec, mode, styles, storageScope, theme, authToken, enableTryPanel, isTryPanelCollapsed, hasApiData, error, onRetry }) {
  const [collapsedSections, setCollapsedSections] = useState({ parameters: false, requestBody: false })
  const [responseCopySuccess, setResponseCopySuccess] = useState(false)
  const [validationError, setValidationError] = useState(null)
  const { resolveSchema, getSchemaExample } = useSchemaResolver(apiData)
  const { method, path, operation: op } = operation || {}
  const contentType = requestContentType(op)
  const requestBodySchema = useMemo(() => {
    if (!contentType || ['multipart/form-data', 'application/x-www-form-urlencoded'].includes(contentType)) return null
    return resolveSchema(op?.requestBody?.content?.[contentType]?.schema)
  }, [op, contentType, resolveSchema])
  const isMultipartRequest = ['multipart/form-data', 'application/x-www-form-urlencoded'].includes(contentType)
  const multipartSchema = useMemo(() => isMultipartRequest
    ? resolveSchema(op?.requestBody?.content?.[contentType]?.schema) : null,
  [isMultipartRequest, op, contentType, resolveSchema])
  const responses = useMemo(() => Object.entries(op?.responses || {}).map(([statusCode, response]) => {
    const media = response.content?.['application/json'] || Object.values(response.content || {})[0]
    return { statusCode, description: response.description, schema: resolveSchema(media?.schema) }
  }), [op, resolveSchema])
  const requestBodyExample = useMemo(() => requestBodySchema
    ? JSON.stringify(getSchemaExample(requestBodySchema) ?? {}, null, 2) : '',
  [requestBodySchema, getSchemaExample])
  const parameters = op?.parameters || EMPTY_PARAMETERS
  const resolvedParameters = useMemo(() => parameters.map(parameter => ({
    ...parameter, resolvedSchema: resolveSchema(parameter.schema),
  })), [parameters, resolveSchema])
  const groupedParams = useMemo(() => resolvedParameters.reduce((groups, parameter) => {
    ;(groups[parameter.in || 'query'] ||= []).push(parameter)
    return groups
  }, Object.create(null)), [resolvedParameters])
  const { paramValues, requestBody, setRequestBody, updateParamValue } = useEndpointParams(method, path, requestBodyExample, storageScope)
  const apiBaseUrl = spec?.apiBaseUrl || ''
  const { loading, responseData, sendRequest } = useApiRequest({ authToken, spec, mode, apiBaseUrl })
  const handleSendRequest = () => {
    if (!enableTryPanel) return
    const errors = validateRequiredParams(paramValues, resolvedParameters, requestBody, requestBodySchema, multipartSchema, op)
    setValidationError(errors.length ? errors.join('\n') : null)
    if (!errors.length) sendRequest({ method, path, paramValues, groupedParams, requestBodySchema, requestBody, op, multipartSchema })
  }
  const handleCopyResponse = async () => {
    if (!responseData) return
    const text = responseData.error ? responseData.message : typeof responseData.data === 'string'
      ? responseData.data : JSON.stringify(responseData.data, null, 2)
    await navigator.clipboard.writeText(text)
    setResponseCopySuccess(true)
    setTimeout(() => setResponseCopySuccess(false), 2000)
  }
  if (!hasApiData) {
    return (
      <main className="main-content">
        <div className="content-empty-state">
          <AlertCircle className="empty-icon-large" />
          <h2 className="empty-title">暂无接口文档</h2>
          <p className="empty-description">{error || '请选择服务'}</p>
          <div className="empty-state-actions">
            <button className="retry-button-small" onClick={onRetry}><RefreshCw size={15} />重试</button>
            <a className="retry-button-small" href="/admin"><Settings size={15} />配置管理</a>
          </div>
        </div>
      </main>
    )
  }
  if (!operation) {
    return <main className="main-content"><div className="content-empty-state"><p className="endpoint-desc">当前文档没有可用接口</p></div></main>
  }
  return (
    <main className="main-content">
      <div className="content-header">
        <div className="endpoint-header">
          <div className={`method-badge ${method.toLowerCase()}`}>{method}</div>
          <div className="endpoint-heading-field">
            <h1 className="endpoint-path">{path}</h1>
            <EndpointCopyButton text={path} label="复制接口路径" />
          </div>
          {op.summary && <div className="endpoint-heading-field">
            <span className="endpoint-summary">{op.summary}</span>
            <EndpointCopyButton text={op.summary} label="复制接口摘要" />
          </div>}
        </div>
        {op.description && <p className="endpoint-desc">{op.description}</p>}
        <div className="endpoint-meta">
          <span className="meta-label">server:</span><span className="meta-value request-server" title={apiBaseUrl}>{apiBaseUrl}</span>
        </div>
      </div>
      <div className={`content-body-split${!enableTryPanel || isTryPanelCollapsed ? ' try-panel-collapsed' : ''}`}>
        <DocPanel op={op} styles={styles} theme={theme} groupedParams={groupedParams} requestBodySchema={requestBodySchema} multipartSchema={multipartSchema}
          isMultipartRequest={isMultipartRequest} responses={responses} collapsedSections={collapsedSections}
          onToggleSection={section => setCollapsedSections(previous => ({ ...previous, [section]: !previous[section] }))} />
        {enableTryPanel && <TryItPanel isCollapsed={isTryPanelCollapsed} method={method} path={path} op={op} apiBaseUrl={apiBaseUrl} requestBodySchema={requestBodySchema}
          multipartSchema={multipartSchema} isMultipartRequest={isMultipartRequest} requestBody={requestBody} onRequestBodyChange={setRequestBody}
          groupedParams={groupedParams} paramValues={paramValues} onParamChange={updateParamValue} authToken={authToken} styles={styles} theme={theme}
          loading={loading} responseData={responseData} onSendRequest={handleSendRequest} onCopyResponse={handleCopyResponse}
          responseCopySuccess={responseCopySuccess} validationError={validationError} onClearValidationError={() => setValidationError(null)} />}
      </div>
    </main>
  )
}

export default MainContent
