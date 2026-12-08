import { randomBytes, randomInt } from 'node:crypto'
import { CONFIG_PROPERTY_VERSION, DEFAULT_SERVICE_CONFIG, DEFAULT_STYLE_CONFIG, DEFAULT_UI_CONFIG } from '../shared/config.js'

export function createAdminAccount() {
  return `admin${String(randomInt(100000)).padStart(5, '0')}`
}

export function createDefaultConfig() {
  return {
    configPropertyVersion: CONFIG_PROPERTY_VERSION,
    allowLogin: true,
    lastSavedAt: new Date().toISOString(),
    ...DEFAULT_UI_CONFIG,
    styles: DEFAULT_STYLE_CONFIG,
    logDirectory: './logs',
    logRetentionDays: 7,
    adminAccount: createAdminAccount(),
    adminToken: randomBytes(12).toString('base64url'),
    spes: [
      ['product-api', '产品服务-product-api', '192.168.0.1:8000'],
      ['order-api', '订单服务-order-api', '192.168.0.1:8001'],
    ].map(([id, name, host]) => ({
      id, name, apiBaseUrl: `http://${host}`, swaggerJsonUrl: `http://${host}/swagger/v1/swagger.json`, ...DEFAULT_SERVICE_CONFIG,
    })),
  }
}
