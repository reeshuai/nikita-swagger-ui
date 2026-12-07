import { useState, useEffect, useCallback } from 'react'
import { readStorage, writeStorage } from '../utils/aggregator'

export function useEndpointParams(method, path, defaultRequestBody = '', scope = '', defaultValues = {}) {
  const storageKey = `aggregator.params:${scope}:${method}:${path}`
  const [stored] = useState(() => readStorage(storageKey, {}))
  const [paramValues, setParamValues] = useState(() => stored.paramValues || { ...defaultValues })
  const [requestBody, setRequestBody] = useState(() => stored.requestBody ?? defaultRequestBody)
  const [resetRevision, setResetRevision] = useState(0)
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
  const resetParams = useCallback(() => {
    setParamValues({ ...defaultValues })
    setRequestBody(defaultRequestBody)
    setResetRevision(previous => previous + 1)
  }, [defaultValues, defaultRequestBody])
  return { paramValues, requestBody, setParamValues, setRequestBody, updateParamValue, resetParams, resetRevision }
}

export default useEndpointParams
