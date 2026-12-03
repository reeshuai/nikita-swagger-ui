import { useState, useEffect, useCallback } from 'react'
import { readStorage, writeStorage } from '../utils/aggregator'

export function useEndpointParams(method, path, defaultRequestBody = '', scope = '') {
  const storageKey = `aggregator.params:${scope}:${method}:${path}`
  const [stored] = useState(() => readStorage(storageKey, {}))
  const [paramValues, setParamValues] = useState(() => stored.paramValues || {})
  const [requestBody, setRequestBody] = useState(() => stored.requestBody ?? defaultRequestBody)
  useEffect(() => {
    if (!method || !path) return
    // File objects cannot be restored after a reload.
    const serializable = Object.fromEntries(Object.entries(paramValues).filter(([, value]) =>
      !(value instanceof File) && !(Array.isArray(value) && value.some(item => item instanceof File))))
    writeStorage(storageKey, { paramValues: serializable, requestBody })
  }, [storageKey, method, path, paramValues, requestBody])
  const updateParamValue = useCallback((type, name, value) => {
    setParamValues(previous => ({ ...previous, [`${type}_${name}`]: value }))
  }, [])
  return { paramValues, requestBody, setParamValues, setRequestBody, updateParamValue }
}

export default useEndpointParams
