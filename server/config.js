import { normalizeConfig } from '../shared/config.js'

export function normalizeStoredConfig(input) {
  const config = normalizeConfig(input)
  if (Object.hasOwn(input, 'adminToken')) {
    if (typeof input.adminToken !== 'string' || /[\r\n]/.test(input.adminToken)) {
      throw new Error('adminToken must be a string without line breaks')
    }
    config.adminToken = input.adminToken
  }
  return config
}
