import { randomBytes } from 'node:crypto'
import { DEFAULT_STYLE_CONFIG, DEFAULT_UI_CONFIG } from '../shared/config.js'

export function createDefaultConfig() {
  return {
    mode: 'proxy',
    ...DEFAULT_UI_CONFIG,
    styles: DEFAULT_STYLE_CONFIG,
    logDirectory: './logs',
    logRetentionDays: 7,
    adminToken: randomBytes(12).toString('base64url'),
    spes: [
      ['visa-api', '10060-入境签证-visa-api', '192.168.10.52:10060'],
      ['product-api', '10040-产品服务-product-api', '192.168.10.52:10040'],
      ['order-api', '10020-订单服务-order-api', '192.168.10.52:10020'],
      ['report-api', '10030-报表服务-report-api', '192.168.10.52:10030'],
      ['user-api', '10010-用户服务-user-api', '192.168.10.52:10010'],
      ['bill-api', '10009-账单服务-bill-api', '192.168.10.52:10009'],
      ['other-gds-api', 'other-gds-api', '192.168.10.2:10500'],
    ].map(([id, name, host]) => ({ id, name, baseUrl: `http://${host}`, swaggerJsonPath: '/swagger/v1/swagger.json' })),
  }
}
