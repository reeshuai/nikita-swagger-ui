import { normalizeConfig } from '../shared/config.js'

export function normalizeStoredConfig(input) {
  const config = normalizeConfig(input)
  if (Object.hasOwn(input, 'adminAccount')) {
    if (typeof input.adminAccount !== 'string' || !input.adminAccount.trim()
      || input.adminAccount.length > 100 || /[:\r\n]/.test(input.adminAccount)) {
      throw new Error('adminAccount must be a non-empty string of at most 100 characters without colons or line breaks')
    }
    config.adminAccount = input.adminAccount.trim()
  }
  if (Object.hasOwn(input, 'adminToken')) {
    if (typeof input.adminToken !== 'string' || /[\r\n]/.test(input.adminToken)) {
      throw new Error('adminToken must be a string without line breaks')
    }
    config.adminToken = input.adminToken
  }
  return config
}
