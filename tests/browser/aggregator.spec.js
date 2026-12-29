import { test, expect } from '@playwright/test'

let baseline
async function selectService(page, id) {
  await page.getByRole('button', { name: '服务', exact: true }).click()
  await page.locator(`[role="option"][data-service-id="${id}"]`).click()
}

test.beforeEach(async ({ request }) => {
  const response = await request.get('/api/aggregator/admin/config')
  const snapshot = await response.json()
  baseline ||= snapshot.config
  const result = await request.put('/api/aggregator/config', {
    headers: { 'If-Match': snapshot.revision }, data: baseline,
  })
  expect(result.ok()).toBeTruthy()
})

test('sidebar and endpoint method badges share theme-aware colors and shape', async ({ page }) => {
  const methods = ['get', 'post', 'put', 'patch', 'delete', 'options', 'head', 'trace']
  await page.route(/\/document\?/, async route => {
    const response = await route.fetch()
    const document = await response.json()
    document.paths = Object.fromEntries(methods.map(method => [`/badge-${method}`, {
      [method]: { tags: ['Badges'], responses: { 200: { description: 'OK' } } },
    }]))
    await route.fulfill({ response, json: document })
  })
  await page.goto('/')
  const appearance = locator => locator.evaluate(element => {
    const style = getComputedStyle(element)
    return Object.fromEntries(['backgroundColor', 'color', 'borderRadius', 'height', 'fontWeight'].map(key => [key, style[key]]))
  })
  const backgrounds = []
  for (const theme of ['light', 'dark']) {
    if (theme === 'dark') await page.getByRole('button', { name: '切换主题', exact: true }).click()
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme)
    for (const method of methods) {
      const item = page.locator('.nav-item-select').filter({ has: page.locator(`.method.${method}`) })
      await item.click()
      const sidebar = await appearance(item.locator('.method'))
      expect(sidebar).toEqual(await appearance(page.locator('.method-badge')))
      await expect(item.locator('.method')).toHaveCSS('font-size', '11px')
      if (method === 'get') backgrounds.push(sidebar.backgroundColor)
    }
  }
  expect(backgrounds[0]).not.toBe(backgrounds[1])
})

test('request and response fields visibly distinguish nullable from optional and required', async ({ page }, testInfo) => {
  await page.route(/\/document\?/, async route => {
    const response = await route.fetch()
    const document = await response.json()
    const schema = {
      type: 'object',
      nullable: true,
      required: ['requiredNull'],
      properties: {
        requiredNull: { type: 'string', nullable: true, description: 'Required but accepts null' },
        optionalNull: { type: 'integer', nullable: true },
        notNull: { type: 'string', nullable: false },
        optional: { type: 'string' },
        metadata: { type: 'object', nullable: true, properties: { region: { type: 'string', nullable: true } } },
        tags: { type: 'array', nullable: true, items: { type: 'string' } },
        records: { type: 'array', nullable: true, items: { type: 'object', properties: { active: { type: 'boolean', nullable: true } } } },
        reference: { $ref: '#/components/schemas/NullableRecord', nullable: true },
        inherited: { $ref: '#/components/schemas/NullableValue' },
      },
    }
    document.components.schemas.NullableRecord = { type: 'object', properties: { value: { type: 'string' } } }
    document.components.schemas.NullableValue = { type: 'string', nullable: true }
    document.paths = {
      '/nullable': { post: {
        tags: ['Nullable'], summary: 'Nullable fields',
        requestBody: { content: { 'application/json': { schema } } },
        responses: { 200: { description: 'OK', content: { 'application/json': { schema } } } },
      } },
      '/nullable-form': { post: {
        tags: ['Nullable'],
        requestBody: { content: { 'multipart/form-data': { schema: {
          type: 'object', properties: {
            note: { type: 'string', nullable: true },
            file: { type: 'string', format: 'binary', nullable: false },
          },
        } } } },
        responses: { 204: { description: 'No content' } },
      } },
    }
    await route.fulfill({ response, json: document })
  })
  await page.goto('/?service=visa-api&endpoint=POST+%2Fnullable')
  const sections = page.locator('.doc-panel .params-section')
  await expect(sections).toHaveCount(2)
  const rowFor = (section, name) => section.locator('.param-row').filter({
    has: page.locator('.param-name').filter({ hasText: new RegExp(`^${name}\\??\\*?$`) }),
  }).first()
  const colors = []
  for (const theme of ['light', 'dark']) {
    if (theme === 'dark') await page.getByRole('button', { name: '切换主题', exact: true }).click()
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme)
    for (const section of await sections.all()) {
      await expect(section.locator('.params-header .param-nullable')).toHaveCount(0)
      await expect(section.locator('.param-type .param-nullable')).toHaveCount(0)
      for (const name of ['requiredNull', 'optionalNull', 'metadata', 'region', 'tags', 'records', 'active', 'reference', 'inherited']) {
        const badge = rowFor(section, name).locator('.param-name > .param-nullable')
        await expect(badge).toBeVisible()
        await expect(badge).toHaveText('?')
        await expect(badge).toHaveAttribute('title', '可空')
        await expect(badge).toHaveCSS('white-space', 'nowrap')
      }
      for (const name of ['notNull', 'optional', 'value']) {
        await expect(rowFor(section, name).locator('.param-nullable')).toHaveCount(0)
      }
      await expect(rowFor(section, 'requiredNull').locator('.required')).toHaveText('*')
      await expect(rowFor(section, 'requiredNull').locator('.param-name')).toHaveText('requiredNull?*')
      await expect(rowFor(section, 'optionalNull').locator('.param-name')).toHaveText('optionalNull?')
      await expect(rowFor(section, 'optionalNull').locator('.required')).toHaveCount(0)
      const nameBox = await rowFor(section, 'requiredNull').locator('.param-name').boundingBox()
      const badgeBox = await rowFor(section, 'requiredNull').locator('.param-nullable').boundingBox()
      expect(Math.abs(nameBox.y + nameBox.height / 2 - badgeBox.y - badgeBox.height / 2)).toBeLessThan(3)
    }
    const badge = rowFor(sections.first(), 'requiredNull').locator('.param-nullable')
    colors.push(await badge.evaluate(element => getComputedStyle(element).color))
    await page.screenshot({ path: testInfo.outputPath(`nullable-${theme}.png`) })
  }
  expect(colors[0]).not.toBe(colors[1])
  await sections.first().getByRole('button', { name: '折叠字段 metadata', exact: true }).click()
  await expect(rowFor(sections.first(), 'metadata').locator('.param-nullable')).toBeVisible()
  await expect(rowFor(sections.first(), 'region')).toHaveCount(0)
  await page.setViewportSize({ width: 390, height: 844 })
  await page.getByRole('button', { name: '收起测试面板', exact: true }).click()
  await expect(rowFor(sections.first(), 'requiredNull').locator('.param-nullable')).toBeVisible()
  await page.screenshot({ path: testInfo.outputPath('nullable-mobile.png'), fullPage: true })
  await page.setViewportSize({ width: 1440, height: 960 })
  await page.getByRole('button', { name: /POST.*\/nullable-form/ }).click()
  const formSection = page.locator('.doc-panel .params-section').first()
  await expect(rowFor(formSection, 'note').locator('.param-name')).toHaveText('note?')
  await expect(rowFor(formSection, 'note').locator('.param-nullable')).toHaveAttribute('title', '可空')
  await expect(rowFor(formSection, 'file').locator('.param-nullable')).toHaveCount(0)
})

test('service settings clear application caches across services and reload defaults', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('heading', { name: '/items/{id}' })).toBeVisible()
  const visaScope = `${baseline.spes[0].id}:${baseline.spes[0].swaggerJsonUrl}`
  const productScope = `${baseline.spes[1].id}:${baseline.spes[1].swaggerJsonUrl}`
  await page.evaluate(({ visaScope, productScope }) => {
    localStorage.setItem('aggregator.tokens', JSON.stringify({ [visaScope]: 'visa-token', [productScope]: 'product-token' }))
    localStorage.setItem('aggregator.headers', JSON.stringify({ [visaScope]: [{ key: 'X-Tenant', value: 'cached-tenant' }] }))
    localStorage.setItem(`aggregator.params:${visaScope}:GET:/items/{id}`, JSON.stringify({ paramValues: { path_id: 'cached-id' } }))
    localStorage.setItem(`aggregator.params:${productScope}:GET:/old-path`, JSON.stringify({ paramValues: { path_id: 'old-id' } }))
    localStorage.setItem('aggregator.theme', JSON.stringify('dark'))
    localStorage.setItem('aggregator.tryPanelCollapsed', 'true')
    localStorage.setItem('aggregator.codeCollapsed', 'true')
    localStorage.setItem('aggregator.sidebarWidth', '700')
    localStorage.setItem('unrelated-setting', 'keep')
    sessionStorage.setItem('aggregator.session', 'clear')
    sessionStorage.setItem('unrelated-session', 'keep')
  }, { visaScope, productScope })
  await page.goto('/?service=product-api&endpoint=GET+%2Fitems%2F%7Bid%7D#cached-location')
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  await page.getByRole('button', { name: '服务设置', exact: true }).click()
  const configRequests = []
  page.on('request', request => {
    if (request.method() !== 'GET' && request.url().includes('/api/aggregator/config')) configRequests.push(request.method())
  })
  await page.getByRole('button', { name: '清除全部缓存', exact: true }).click()
  await expect(page.getByRole('heading', { name: '/items/{id}' })).toBeVisible()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')
  await expect(page.locator('.try-panel')).toBeVisible()
  await expect(page.locator('.code-box')).toBeVisible()
  await expect(page.getByLabel('path id', { exact: true })).toHaveValue('')
  expect(new URL(page.url()).searchParams.get('service')).toBe('visa-api')
  expect(new URL(page.url()).hash).toBe('')
  expect(await page.evaluate(({ productScope }) => ({
    tokens: JSON.parse(localStorage.getItem('aggregator.tokens')),
    headers: JSON.parse(localStorage.getItem('aggregator.headers')),
    oldParams: localStorage.getItem(`aggregator.params:${productScope}:GET:/old-path`),
    appSession: sessionStorage.getItem('aggregator.session'),
    unrelated: localStorage.getItem('unrelated-setting'),
    unrelatedSession: sessionStorage.getItem('unrelated-session'),
  }), { productScope })).toEqual({ tokens: {}, headers: {}, oldParams: null, appSession: null, unrelated: 'keep', unrelatedSession: 'keep' })
  expect(configRequests).toEqual([])
  await page.getByRole('button', { name: '服务设置', exact: true }).click()
  await expect(page.getByLabel('Bearer Token', { exact: true })).toHaveValue('')
})

for (const mode of ['proxy', 'direct']) {
  test(`service custom headers persist, stay isolated and apply to requests and examples (${mode})`, async ({ page, request }) => {
    const saved = await request.put('/api/aggregator/config', { data: {
      ...baseline, spes: baseline.spes.map(service => ({ ...service, mode })),
    } })
    expect(saved.ok()).toBeTruthy()
    const errors = []
    const documentHeaders = []
    page.on('pageerror', error => errors.push(error.message))
    page.on('request', req => {
      if (new URL(req.url()).pathname.endsWith('/document') || req.url().includes('/visa/swagger.json')) {
        documentHeaders.push(req.headers())
      }
    })
    await page.goto('/')
    await page.getByLabel('path id', { exact: true }).fill('custom-headers')
    await page.getByLabel('header X-Tenant', { exact: true }).fill('endpoint-tenant')
    await page.getByRole('button', { name: '服务设置', exact: true }).click()
    await page.getByLabel('Bearer Token', { exact: true }).fill('base-token')
    const tenant = 'tenant "alpha"\\beta\'s'
    const headers = [
      ['X-Tenant', tenant], ['X-Trace-Id', 'trace-123'], ['Authorization', 'ApiKey custom'], ['X-Empty', ''],
    ]
    for (const [index, [key, value]] of headers.entries()) {
      if (index) await page.getByRole('button', { name: '添加 Header', exact: true }).click()
      await page.getByLabel(`Header key ${index + 1}`, { exact: true }).fill(key)
      await page.getByLabel(`Header value ${index + 1}`, { exact: true }).fill(value)
    }
    await page.getByRole('button', { name: '保存', exact: true }).click()
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await expect(page.locator('.code-box')).toContainText('x-trace-id: trace-123')
    for (const language of ['java', 'go', 'python', 'nodejs']) {
      await page.getByRole('button', { name: language, exact: true }).click()
      await expect(page.locator('.code-box')).toContainText(JSON.stringify(tenant))
      await expect(page.locator('.code-box')).toContainText('ApiKey custom')
      await expect(page.locator('.code-box')).toContainText('x-trace-id')
    }
    await page.getByRole('button', { name: 'send request', exact: true }).click()
    const response = page.locator('.response-display code')
    await expect(response).toContainText('"authorization": "ApiKey custom"')
    expect(JSON.parse(await response.textContent())).toMatchObject({
      tenant, headers: { 'x-trace-id': 'trace-123', 'x-empty': '' },
    })
    await page.reload()
    await page.getByRole('button', { name: '服务设置', exact: true }).click()
    await expect(page.getByLabel('Header value 1', { exact: true })).toHaveValue(tenant)
    await page.getByLabel('Header value 1', { exact: true }).fill('unsaved')
    await page.getByRole('button', { name: '关闭设置', exact: true }).click()
    await page.getByRole('button', { name: '服务设置', exact: true }).click()
    await expect(page.getByLabel('Header value 1', { exact: true })).toHaveValue(tenant)
    await page.getByRole('button', { name: '删除 Header 2', exact: true }).click()
    await page.getByRole('button', { name: '保存', exact: true }).click()
    await expect(page.locator('.code-box')).not.toContainText('trace-123')
    await page.getByRole('button', { name: 'send request', exact: true }).click()
    await expect(response).not.toContainText('trace-123')
    await selectService(page, 'product-api')
    await page.getByLabel('path id', { exact: true }).fill('other-service')
    await page.getByRole('button', { name: 'send request', exact: true }).click()
    await expect(response).toContainText('other-service')
    expect(JSON.parse(await response.textContent()).tenant).toBe('')
    await page.getByRole('button', { name: '服务设置', exact: true }).click()
    await expect(page.getByLabel('Header key 1', { exact: true })).toHaveValue('')
    await page.getByRole('button', { name: '关闭设置', exact: true }).click()
    await selectService(page, 'visa-api')
    await expect(page.locator('.code-box')).toContainText('ApiKey custom')
    expect(documentHeaders.length).toBeGreaterThan(0)
    for (const header of documentHeaders) {
      expect(header['x-tenant']).toBeUndefined()
      expect(header['x-trace-id']).toBeUndefined()
      expect(header.authorization).not.toBe('ApiKey custom')
    }
    expect(errors).toEqual([])
  })
}

test('custom header editor validates drafts and stays aligned in both themes and small screens', async ({ page }, testInfo) => {
  await page.goto('/')
  await page.getByRole('button', { name: '服务设置', exact: true }).click()
  await page.getByLabel('Header value 1', { exact: true }).fill('value')
  const save = page.getByRole('button', { name: '保存', exact: true })
  await save.click()
  await expect(page.getByRole('alert')).toContainText('名称无效')
  await page.getByLabel('Header key 1', { exact: true }).fill('Host')
  await save.click()
  await expect(page.getByRole('alert')).toContainText('浏览器控制')
  await page.getByLabel('Header key 1', { exact: true }).fill('X-Tenant')
  await page.getByRole('button', { name: '添加 Header', exact: true }).click()
  await page.getByLabel('Header key 2', { exact: true }).fill('x-tenant')
  await save.click()
  await expect(page.getByRole('alert')).toContainText('名称重复')
  await page.getByRole('button', { name: '删除 Header 2', exact: true }).click()
  for (const theme of ['light', 'dark']) {
    await page.evaluate(theme => document.documentElement.setAttribute('data-theme', theme), theme)
    for (const width of [1440, 390, 320]) {
      await page.setViewportSize({ width, height: 844 })
      const dialog = page.getByRole('dialog')
      expect(await dialog.evaluate(element => element.scrollWidth <= element.clientWidth)).toBeTruthy()
      const boxes = await page.locator('.settings-header-row').first().locator('input,button')
        .evaluateAll(elements => elements.map(element => {
          const box = element.getBoundingClientRect()
          return { x: box.x, right: box.right, center: box.y + box.height / 2 }
        }))
      expect(Math.max(...boxes.map(box => box.center)) - Math.min(...boxes.map(box => box.center))).toBeLessThan(1)
      expect(boxes[0].right).toBeLessThan(boxes[1].x)
      expect(boxes[1].right).toBeLessThan(boxes[2].x)
      await expect(save).toBeInViewport()
      await page.screenshot({ path: testInfo.outputPath(`custom-headers-${theme}-${width}.png`) })
    }
  }
  await save.click()
  await page.reload()
  await page.getByRole('button', { name: '服务设置', exact: true }).click()
  await expect(page.getByLabel('Header key 1', { exact: true })).toHaveValue('X-Tenant')
  await page.getByRole('button', { name: '删除 Header 1', exact: true }).click()
  await save.click()
  await page.getByRole('button', { name: '服务设置', exact: true }).click()
  await expect(page.getByLabel('Header key 1', { exact: true })).toHaveValue('')
})

test('custom headers preserve multipart boundaries and explicit SSE Accept headers', async ({ page, request }) => {
  await page.route(/\/document\?/, async route => {
    const response = await route.fetch()
    const document = await response.json()
    document.paths['/events/finite'] = { post: {
      tags: ['Streams'], responses: { 200: { description: 'Events', content: { 'text/event-stream': { schema: { type: 'string' } } } } },
    } }
    await route.fulfill({ response, json: document })
  })
  await page.goto('/')
  await page.getByRole('button', { name: '服务设置', exact: true }).click()
  for (const [index, [key, value]] of [
    ['Content-Type', 'application/json'], ['Accept', 'text/event-stream; custom=1'], ['X-Trace-Id', 'stream-trace'],
  ].entries()) {
    if (index) await page.getByRole('button', { name: '添加 Header', exact: true }).click()
    await page.getByLabel(`Header key ${index + 1}`, { exact: true }).fill(key)
    await page.getByLabel(`Header value ${index + 1}`, { exact: true }).fill(value)
  }
  await page.getByRole('button', { name: '保存', exact: true }).click()
  await page.getByRole('button', { name: /POST.*\/upload/ }).click()
  await page.locator('input[type="file"]').setInputFiles({ name: 'test.txt', mimeType: 'text/plain', buffer: Buffer.from('file contents') })
  await expect(page.locator('.code-box')).not.toContainText('content-type: application/json')
  await page.getByRole('button', { name: 'send request', exact: true }).click()
  const response = page.locator('.response-display code')
  await expect(response).toContainText('file contents')
  const uploaded = JSON.parse(await response.textContent())
  expect(uploaded.headers['content-type']).toMatch(/^multipart\/form-data; boundary=/)
  expect(uploaded.headers['x-trace-id']).toBe('stream-trace')
  await page.getByRole('button', { name: /POST.*\/events\/finite/ }).click()
  await page.getByRole('button', { name: 'send request', exact: true }).click()
  await expect(response).toContainText('data: [DONE]')
  const records = await (await request.get(`${baseline.spes[0].apiBaseUrls.dev}/__event-requests`)).json()
  expect(records.at(-1)).toMatchObject({
    accept: 'text/event-stream; custom=1', headers: { 'x-trace-id': 'stream-trace' },
  })
})

test('remembers code collapse across languages, endpoints, services and page reloads', async ({ page }) => {
  await page.goto('/')
  const code = page.locator('.code-box')
  const collapse = page.locator('.lang-tabs').getByRole('button', { name: '收起代码示例', exact: true })
  const expand = page.locator('.lang-tabs').getByRole('button', { name: '展开代码示例', exact: true })
  await expect(code).toBeVisible()
  await collapse.click()
  await expect(expand).toHaveAttribute('aria-expanded', 'false')
  await expect(code).toBeHidden()
  await expect(page.getByLabel('path id', { exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'send request', exact: true })).toBeVisible()
  await expect.poll(() => page.evaluate(() => localStorage.getItem('aggregator.codeCollapsed'))).toBe('true')
  await page.getByRole('button', { name: 'python', exact: true }).click()
  await expect(code).toBeHidden()
  await expand.click()
  await expect(code).toBeVisible()
  await expect(code).toContainText('import requests')
  await collapse.click()
  await page.getByRole('button', { name: /POST.*\/upload/ }).click()
  await expect(code).toBeHidden()
  await expect(expand).toBeVisible()
  await selectService(page, 'product-api')
  await expect(page.getByRole('heading', { name: '/items/{id}' })).toBeVisible()
  await expect(code).toBeHidden()
  await page.reload()
  await expect(expand).toBeVisible()
  await expect(code).toBeHidden()
  await page.getByRole('button', { name: '收起测试面板', exact: true }).click()
  await page.getByRole('button', { name: '展开测试面板', exact: true }).click()
  await expect(code).toBeHidden()
  await expand.click()
  await expect(collapse).toHaveAttribute('aria-expanded', 'true')
  await page.reload()
  await expect(code).toBeVisible()
  await expect(collapse).toBeVisible()
})

test('sidebar collapse preserves its width and state across reloads and mobile navigation', async ({ page }) => {
  await page.goto('/')
  const sidebar = page.locator('#service-sidebar')
  const collapse = page.getByRole('button', { name: '收起侧边栏', exact: true })
  const expand = page.getByRole('button', { name: '展开侧边栏', exact: true })
  await expect(sidebar).toBeVisible()
  const width = (await sidebar.boundingBox()).width
  const workspaceWidth = (await page.locator('.workspace').boundingBox()).width
  await page.getByLabel('path id', { exact: true }).fill('keep-parameter')
  await page.getByLabel('搜索接口', { exact: true }).fill('items')
  await collapse.click()
  await expect(sidebar).toBeHidden()
  await expect(page.locator('.resize-handle')).toBeHidden()
  await expect(expand).toHaveAttribute('aria-expanded', 'false')
  expect((await page.locator('.workspace').boundingBox()).width).toBeGreaterThan(workspaceWidth)
  await expect(page.getByLabel('path id', { exact: true })).toHaveValue('keep-parameter')
  await expand.click()
  await expect(sidebar).toBeVisible()
  expect((await sidebar.boundingBox()).width).toBe(width)
  await expect(page.getByLabel('搜索接口', { exact: true })).toHaveValue('items')
  await collapse.click()
  await page.reload()
  await expect(sidebar).toBeHidden()
  await expect(expand).toBeVisible()
  await page.setViewportSize({ width: 390, height: 844 })
  await page.getByRole('button', { name: '服务与接口', exact: true }).click()
  await expect(sidebar).toBeVisible()
  await page.getByRole('button', { name: /POST.*\/upload/ }).click()
  await expect(sidebar).toBeHidden()
  await page.setViewportSize({ width: 1440, height: 960 })
  await expect(expand).toBeVisible()
  await expand.click()
  await expect(collapse).toHaveAttribute('aria-expanded', 'true')
  await page.reload()
  await expect(sidebar).toBeVisible()
  await expect(collapse).toBeVisible()
})

for (const mode of ['proxy', 'direct']) {
  test(`API key tokens remain raw in ${mode} mode and use a multiline editor`, async ({ page, request }) => {
    const snapshot = await (await request.get('/api/aggregator/admin/config')).json()
    const saved = await request.put('/api/aggregator/config', {
      headers: { 'If-Match': snapshot.revision }, data: { ...baseline, mode },
    })
    expect(saved.ok()).toBeTruthy()
    await page.route(/\/document\?|\/visa\/swagger\.json/, async route => {
      const response = await route.fetch()
      const document = await response.json()
      document.components.securitySchemes = { CustomTokenAuth: { type: 'apiKey', in: 'header', name: 'Authorization' } }
      document.security = [{ CustomTokenAuth: [] }]
      await route.fulfill({ response, json: document })
    })
    await page.goto('/')
    await expect(page.getByRole('heading', { name: '/items/{id}' })).toBeVisible()
    await expect(page.locator('.code-box')).toContainText('authorization: <your_token>')
    await expect(page.locator('.code-box')).not.toContainText('Bearer')
    await page.getByRole('button', { name: '服务设置', exact: true }).click()
    const editor = page.getByLabel('Token/ApiKey', { exact: true })
    await expect(editor).toHaveJSProperty('tagName', 'TEXTAREA')
    await expect(editor).toHaveAttribute('rows', '4')
    await editor.fill('raw-custom-token')
    await page.getByRole('button', { name: '保存', exact: true }).click()
    await page.getByRole('textbox', { name: 'path id', exact: true }).fill('raw-auth')
    await expect(page.locator('.code-box')).toContainText('authorization: raw-custom-token')
    await page.getByRole('button', { name: 'send request', exact: true }).click()
    await expect(page.locator('.response-display')).toContainText('"authorization": "raw-custom-token"')
    await expect(page.locator('.response-display')).not.toContainText('Bearer')
    await page.reload()
    await page.getByRole('button', { name: '服务设置', exact: true }).click()
    await expect(page.getByLabel('Token/ApiKey', { exact: true })).toHaveValue('raw-custom-token')
  })
}

test('switches Swagger 2/3 sources and isolates parameters, headers and tokens', async ({ page, context }) => {
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  await page.goto('/')
  await expect(page.getByRole('heading', { name: '/items/{id}' })).toBeVisible()
  const serviceSelectBox = await page.locator('.service-select-trigger').boundingBox()
  const serviceInfoBox = await page.locator('.service-information').boundingBox()
  const serviceSelectCenter = serviceSelectBox.y + serviceSelectBox.height / 2
  const serviceInfoCenter = serviceInfoBox.y + serviceInfoBox.height / 2
  expect(Math.abs(serviceSelectCenter - serviceInfoCenter)).toBeLessThan(2)
  await expect(page.locator('.nav-item')).toHaveCount(2)
  const pathItem = page.locator('.nav-item').filter({ has: page.getByRole('button', { name: '复制路径 /items/{id}' }) })
  await expect(pathItem.locator('button').first()).toHaveClass(/nav-copy-path/)
  await expect(pathItem.locator('.method')).toHaveText('GET')
  await pathItem.getByRole('button', { name: '复制路径 /items/{id}' }).click()
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe('/items/{id}')
  await expect(pathItem.getByRole('button', { name: '复制路径 /items/{id}' })).toHaveAttribute('title', '已复制路径')
  const tryPanel = page.locator('.try-panel')
  const serviceToolbar = page.locator('.workspace-service')
  await serviceToolbar.getByRole('button', { name: '收起测试面板' }).click()
  await expect(tryPanel).toHaveClass(/collapsed/)
  await expect(tryPanel.locator('.code-box')).toBeHidden()
  await expect(tryPanel).toBeHidden()
  await expect.poll(() => page.evaluate(() => localStorage.getItem('aggregator.tryPanelCollapsed'))).toBe('true')
  await page.getByRole('button', { name: /POST.*\/upload/ }).click()
  await expect(page.getByRole('heading', { name: '/upload' })).toBeVisible()
  await expect(page.locator('.try-panel')).toHaveClass(/collapsed/)
  await page.getByRole('button', { name: /GET.*\/items/ }).click()
  await expect(page.getByRole('heading', { name: '/items/{id}' })).toBeVisible()
  await expect(page.locator('.try-panel')).toHaveClass(/collapsed/)
  await page.reload()
  await expect(page.getByRole('heading', { name: '/items/{id}' })).toBeVisible()
  await expect(tryPanel).toBeHidden()
  await serviceToolbar.getByRole('button', { name: '展开测试面板' }).click()
  await expect(tryPanel.locator('.code-box')).toBeVisible()
  await expect(page.locator('.nav-group').filter({ hasText: 'Items' })).toContainText('Operations for item resources.')
  await expect(page.locator('.group-label').first()).toHaveCSS('font-size', '14px')
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')
  await expect(page.locator('.path').first()).toHaveCSS('color', 'rgb(55, 65, 81)')
  await expect(page.locator('.nav-summary').first()).toHaveCSS('color', 'rgb(180, 83, 9)')
  await expect(page.locator('.params-title').first()).toHaveCSS('font-size', '14px')
  await expect(page.locator('.param-col-left').first()).toHaveCSS('flex-direction', 'row')
  const paramsSectionBox = await page.locator('.params-section').first().boundingBox()
  const codeTabsBox = await page.locator('.lang-tabs').boundingBox()
  expect(Math.abs(paramsSectionBox.y - codeTabsBox.y)).toBeLessThan(2)
  await expect(page.locator('.try-panel-title')).toHaveCount(0)
  const responseSection = page.locator('.params-section').filter({ hasText: '200' })
  const schemaAlignment = await responseSection.evaluate(section => {
    const names = [...section.querySelectorAll('.param-name')]
    const id = names.find(name => name.textContent.trim() === 'id')
    const metadata = names.find(name => name.textContent.trim() === 'metadata')
    const toggle = metadata?.closest('.param-row')?.querySelector('.param-expand')
    if (!id || !metadata || !toggle) return null
    const idBox = id.getBoundingClientRect()
    const metadataBox = metadata.getBoundingClientRect()
    const toggleBox = toggle.getBoundingClientRect()
    return {
      idX: idBox.x,
      metadataX: metadataBox.x,
      toggleCenter: toggleBox.y + toggleBox.height / 2,
      nameCenter: metadataBox.y + metadataBox.height / 2,
    }
  })
  expect(schemaAlignment).not.toBeNull()
  expect(schemaAlignment.idX).toBe(schemaAlignment.metadataX)
  expect(Math.abs(schemaAlignment.toggleCenter - schemaAlignment.nameCenter)).toBeLessThan(2)
  const paramDescription = page.locator('.param-desc').filter({ hasText: 'Unique identifier used to locate this resource' })
  await expect(paramDescription).toHaveCSS('white-space', 'normal')
  await expect(paramDescription).toContainText('Unique identifier used to locate this resource in the service.')
  await expect(page.getByText('region', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: '折叠字段 metadata' }).click()
  await expect(page.getByText('region', { exact: true })).toBeHidden()
  await page.getByRole('button', { name: '展开字段 metadata' }).click()
  await expect(page.getByText('region', { exact: true })).toBeVisible()
  const itemsGroup = page.locator('.nav-group').filter({ has: page.getByText('Items', { exact: true }) })
  await itemsGroup.locator('.nav-group-toggle').click()
  await expect(itemsGroup.locator('.nav-item')).toHaveCount(0)
  await expect(page.locator('.nav-group-actions button')).toHaveCount(1)
  await expect(page.locator('.nav-group-actions button')).toHaveAttribute('title', '全部收起')
  await page.getByRole('button', { name: '全部收起' }).click()
  await expect(page.locator('.nav-item')).toHaveCount(0)
  await expect(page.locator('.nav-group-actions button')).toHaveAttribute('title', '全部展开')
  await page.getByRole('button', { name: '全部展开' }).click()
  await expect(page.locator('.nav-item')).toHaveCount(2)
  await expect(page.locator('.nav-group-actions button')).toHaveAttribute('title', '全部收起')
  await page.getByRole('textbox', { name: 'path id', exact: true }).fill('visa-id')
  await page.getByRole('textbox', { name: 'query q', exact: true }).fill('visa query')
  await page.getByRole('textbox', { name: 'header X-Tenant', exact: true }).fill('visa-tenant')
  await page.getByRole('button', { name: '服务设置', exact: true }).click()
  await page.getByLabel('Bearer Token').fill('visa-token')
  await page.getByRole('button', { name: '保存', exact: true }).click()
  await expect(page.getByRole('heading', { name: '/items/{id}' })).toBeVisible()
  await page.getByRole('button', { name: 'send request', exact: true }).click()
  await expect(page.locator('.response-display')).toContainText('visa-token')
  await expect(page.locator('.response-display')).toContainText('visa-tenant')
  await expect(page.locator('.response-display')).toContainText('/items/visa-id?q=visa+query')
  await selectService(page, 'product-api')
  await expect(page.locator('.endpoint-summary')).toHaveText('Get product item')
  await expect(page.locator('.nav-item')).toHaveCount(1)
  await expect(page.getByRole('textbox', { name: 'path id', exact: true })).toHaveValue('')
  await page.getByRole('textbox', { name: 'path id', exact: true }).fill('product-id')
  await page.getByRole('button', { name: 'send request', exact: true }).click()
  await expect(page.locator('.response-display')).toContainText('/items/product-id')
  await expect(page.locator('.response-display')).not.toContainText('visa-token')
  await expect(page.locator('.code-box')).toContainText(`${baseline.spes[1].apiBaseUrls.dev}/items/product-id`)
  await selectService(page, 'visa-api')
  await expect(page.getByRole('textbox', { name: 'path id', exact: true })).toHaveValue('visa-id')
  await expect(page.getByRole('textbox', { name: 'query q', exact: true })).toHaveValue('visa query')
  await page.reload()
  await expect(page.getByRole('textbox', { name: 'path id', exact: true })).toHaveValue('visa-id')
  expect(errors).toEqual([])
})

test('workspace action controls the test panel without adding a divider toggle', async ({ page }) => {
  await page.goto('/')
  const tryPanel = page.locator('.try-panel')
  const workspaceToggle = page.locator('.workspace-service').getByRole('button', { name: '收起测试面板', exact: true })
  await expect(page.locator('.try-panel-split-toggle')).toHaveCount(0)
  await workspaceToggle.click()
  await expect(tryPanel).toBeHidden()
  const expandToggle = page.locator('.workspace-service').getByRole('button', { name: '展开测试面板', exact: true })
  await expect(expandToggle).toHaveAttribute('aria-expanded', 'false')
  await expandToggle.click()
  await expect(tryPanel).toBeVisible()
  await expect(page.locator('.workspace-service').getByRole('button', { name: '收起测试面板', exact: true })).toHaveAttribute('aria-expanded', 'true')
})

test('response display height can be resized and is restored from local storage', async ({ page }) => {
  await page.route(/\/api\/aggregator\/specs\/visa-api\/request/, route => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify(Object.fromEntries(Array.from({ length: 15 }, (_, index) => [`field${index}`, `value${index}`]))),
  }))
  await page.goto('/')
  const box = page.locator('.response-display-box')
  await page.getByLabel('path id', { exact: true }).fill('resize')
  await page.getByRole('button', { name: 'send request', exact: true }).click()
  await expect(page.locator('.response-display .status-badge')).toContainText('200')
  await expect.poll(() => box.evaluate(element => element.scrollHeight - element.clientHeight)).toBeLessThanOrEqual(1)
  await box.scrollIntoViewIfNeeded()
  const initial = await box.boundingBox()
  await page.mouse.move(initial.x + initial.width - 4, initial.y + initial.height - 4)
  await page.mouse.down()
  await page.mouse.move(initial.x + initial.width - 4, initial.y + initial.height + 76, { steps: 8 })
  await page.mouse.up()
  const height = await box.evaluate(element => Math.round(element.getBoundingClientRect().height))
  expect(height).toBeGreaterThan(initial.height + 60)
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('aggregator.responseDisplayHeight')))).toBe(height)
  await page.reload()
  await expect.poll(() => page.locator('.response-display-box').evaluate(element => Math.round(element.getBoundingClientRect().height))).toBe(height)
})

test('expanded response viewer fills the viewport and shows the complete truncated response', async ({ page }) => {
  const finalMarker = 'FINAL_RESPONSE_ITEM_MARKER'
  await page.route(/\/api\/aggregator\/specs\/visa-api\/request/, route => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({ payload: 'x'.repeat(36000), final: finalMarker }),
  }))
  await page.goto('/')
  await page.getByLabel('path id', { exact: true }).fill('expanded')
  await page.getByRole('button', { name: 'send request', exact: true }).click()
  await expect(page.locator('.response-preview-notice')).toContainText('仅预览部分响应')
  await expect(page.locator('.response-display-box code')).not.toContainText(finalMarker)
  await page.getByRole('button', { name: '展开完整响应', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: '完整响应内容' })
  await expect(dialog).toBeVisible()
  await expect(dialog.locator('.response-display-box code')).toContainText(finalMarker)
  const bounds = await dialog.boundingBox()
  expect(bounds.x).toBe(0)
  expect(bounds.y).toBe(0)
  expect(bounds.width).toBe(await page.evaluate(() => innerWidth))
  expect(bounds.height).toBe(await page.evaluate(() => innerHeight))
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
})

test('proxy API requests reuse ETags and cached bodies while isolating tokens and URLs', async ({ page, request }) => {
  const observations = async () => (await (await request.get(`${baseline.spes[0].apiBaseUrls.dev}/__cache-requests`)).json())
  const initial = (await observations()).length
  const send = async count => {
    await page.getByRole('button', { name: 'send request', exact: true }).click()
    await expect(page.locator('.response-display')).toContainText('cached API response')
    await expect.poll(async () => (await observations()).length).toBe(initial + count)
    await expect(page.locator('.response-display .status-badge')).toContainText('200')
  }
  await page.goto('/')
  await page.getByRole('textbox', { name: 'path id', exact: true }).fill('cached-etag')
  await send(1)
  await send(2)
  let requests = (await observations()).slice(initial)
  expect(requests.map(item => item.status)).toEqual([200, 304])
  expect(requests[1].ifNoneMatch).toBe(requests[0].etag)
  await page.getByRole('button', { name: '服务设置', exact: true }).click()
  await page.getByLabel('Bearer Token').fill('cache-user-b')
  await page.getByRole('button', { name: '保存', exact: true }).click()
  await send(3)
  await expect(page.locator('.response-display')).toContainText('cache-user-b')
  await send(4)
  requests = (await observations()).slice(initial)
  expect(requests.map(item => item.status)).toEqual([200, 304, 200, 304])
  expect(requests[2].authorization).toBe('Bearer cache-user-b')
  expect(requests[3].ifNoneMatch).toBe(requests[2].etag)
  expect(requests[2].etag).not.toBe(requests[0].etag)
  await page.getByRole('textbox', { name: 'query q', exact: true }).fill('different')
  await send(5)
  requests = (await observations()).slice(initial)
  expect(requests[4].status).toBe(200)
  expect(requests[4].ifNoneMatch).toBe('')
  await page.reload()
  await send(6)
  requests = (await observations()).slice(initial)
  expect(requests[5].status).toBe(304)
  expect(requests[5].ifNoneMatch).toBe(requests[4].etag)
  await expect(page.locator('.response-display')).toContainText('cache-user-b')
  await expect(page.locator('.response-display')).toContainText('different')
})

test('refreshes documents without polling configuration and reloads configuration on demand', async ({ page }) => {
  let configRequests = 0
  let documentRequests = 0
  page.on('request', request => {
    const path = new URL(request.url()).pathname
    if (request.method() === 'GET' && path === '/api/aggregator/config') configRequests++
    if (path === '/api/aggregator/specs/visa-api/document') documentRequests++
  })
  await page.clock.install()
  await page.goto('/')
  await expect(page.getByRole('heading', { name: '/items/{id}' })).toBeVisible()
  expect(configRequests).toBe(1)
  expect(documentRequests).toBe(1)
  await page.clock.fastForward(10000)
  expect(configRequests).toBe(1)
  expect(documentRequests).toBe(1)

  for (let index = 0; index < 3; index++) {
    await page.getByRole('button', { name: '刷新文档', exact: true }).click()
    await expect(page.getByRole('heading', { name: '/items/{id}' })).toBeVisible()
    expect(documentRequests).toBe(index + 2)
    expect(configRequests).toBe(1)
    await page.clock.fastForward(10000)
    expect(documentRequests).toBe(index + 2)
    expect(configRequests).toBe(1)
  }

  await page.getByRole('button', { name: '服务设置', exact: true }).click()
  await page.getByRole('button', { name: '重载配置', exact: true }).click()
  await expect.poll(() => configRequests).toBe(2)
  await expect(page.getByRole('heading', { name: '/items/{id}' })).toBeVisible()
  await page.clock.fastForward(10000)
  expect(configRequests).toBe(2)
  expect(documentRequests).toBe(4)
})

test('retries a failed initial configuration request without starting a polling loop', async ({ page }) => {
  let configRequests = 0
  await page.route(url => url.pathname === '/api/aggregator/config', async route => {
    configRequests++
    if (configRequests === 1) await route.fulfill({ status: 503, json: { error: 'Unavailable' } })
    else await route.continue()
  })
  await page.clock.install()
  await page.goto('/')
  await expect(page.locator('.main-content .empty-description')).toContainText('配置加载失败')
  await page.clock.fastForward(10000)
  expect(configRequests).toBe(1)
  await page.getByRole('button', { name: '刷新文档', exact: true }).click()
  await expect(page.getByRole('heading', { name: '/items/{id}' })).toBeVisible()
  expect(configRequests).toBe(2)
  await page.clock.fastForward(10000)
  expect(configRequests).toBe(2)
})

async function openServiceEditor(page, index = 1) {
  await page.getByRole('button', { name: `编辑服务 ${index}`, exact: true }).click()
  await expect(page.getByRole('dialog', { name: '编辑服务', exact: true })).toBeVisible()
}

async function confirmServiceEditor(page) {
  await page.getByRole('button', { name: '确认服务', exact: true }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
}

async function saveAdminConfig(page) {
  if (await page.getByRole('dialog').count()) await confirmServiceEditor(page)
  await page.getByRole('button', { name: '保存配置', exact: true }).click()
}

test('admin warns before leaving unsaved form settings and stops warning after a successful save', async ({ page }) => {
  await page.goto('/admin')
  await page.getByLabel('Logo 文字', { exact: true }).fill('Unsaved configuration')
  await page.getByRole('navigation', { name: '配置导航' }).getByRole('link', { name: '服务配置', exact: true }).click()
  const prompt = page.waitForEvent('dialog')
  const navigation = page.getByRole('link', { name: '接口文档', exact: true }).click()
  const dialog = await prompt
  expect(dialog.type()).toBe('beforeunload')
  await dialog.dismiss()
  await navigation
  await expect(page).toHaveURL(/\/admin/)
  await expect(page.getByLabel('Logo 文字', { exact: true })).toHaveValue('Unsaved configuration')
  await saveAdminConfig(page)
  await expect(page.getByRole('status')).toHaveText('配置已保存并生效')
  const prompts = []
  page.on('dialog', async dialog => { prompts.push(dialog.type()); await dialog.accept() })
  await page.getByRole('link', { name: '接口文档', exact: true }).click()
  await expect(page).toHaveURL(url => url.pathname === '/')
  expect(prompts).toEqual([])
})

test('admin protects invalid JSON on browser refresh and confirms discarding it', async ({ page }) => {
  await page.goto('/admin')
  await page.getByRole('tab', { name: 'JSON', exact: true }).click()
  await page.getByLabel('JSON 配置', { exact: true }).fill('{invalid draft')
  let prompt = page.waitForEvent('dialog')
  await page.evaluate(() => { setTimeout(() => window.location.reload(), 0) })
  let dialog = await prompt
  expect(dialog.type()).toBe('beforeunload')
  await dialog.dismiss()
  await expect(page.getByLabel('JSON 配置', { exact: true })).toHaveValue('{invalid draft')
  prompt = page.waitForEvent('dialog')
  await page.evaluate(() => { setTimeout(() => window.location.reload(), 0) })
  dialog = await prompt
  await dialog.accept()
  await expect(page.locator('.admin-service-card-title code').first()).toHaveText(baseline.spes[0].id)
  await expect(page.getByLabel('JSON 配置', { exact: true })).toHaveCount(0)
})

test('admin protects unconfirmed drawer edits and pending environment names while allowing discarded drafts', async ({ page }) => {
  await page.goto('/admin')
  await openServiceEditor(page)
  await page.getByLabel('显示名称 1', { exact: true }).fill('Unconfirmed drawer draft')
  let prompt = page.waitForEvent('dialog')
  await page.evaluate(() => { setTimeout(() => window.location.assign('/'), 0) })
  let dialog = await prompt
  expect(dialog.type()).toBe('beforeunload')
  await dialog.dismiss()
  await expect(page.getByLabel('显示名称 1', { exact: true })).toHaveValue('Unconfirmed drawer draft')
  page.once('dialog', dialog => dialog.accept())
  await page.getByRole('button', { name: '取消', exact: true }).click()
  await page.getByLabel('新 API 环境名称', { exact: true }).fill('pending-env')
  prompt = page.waitForEvent('dialog')
  const reload = page.getByRole('button', { name: '重新加载', exact: true }).click()
  dialog = await prompt
  expect(dialog.type()).toBe('confirm')
  expect(dialog.message()).toContain('未保存的配置')
  await dialog.dismiss()
  await reload
  await expect(page.getByLabel('新 API 环境名称', { exact: true })).toHaveValue('pending-env')
  await page.getByLabel('新 API 环境名称', { exact: true }).fill('')
  const prompts = []
  page.on('dialog', async dialog => { prompts.push(dialog.type()); await dialog.accept() })
  await page.getByRole('link', { name: '接口文档', exact: true }).click()
  await expect(page).toHaveURL(url => url.pathname === '/')
  expect(prompts).toEqual([])
})

test('service drawer ignores backdrop clicks and protects drafts on every explicit close action', async ({ page }) => {
  await page.goto('/admin')
  await openServiceEditor(page)
  const drawer = page.getByRole('dialog', { name: '编辑服务', exact: true })
  const prompts = []
  const cancelClose = async dialog => {
    prompts.push(dialog.message())
    expect(dialog.type()).toBe('confirm')
    expect(dialog.message()).toContain('未确认的修改')
    await dialog.dismiss()
  }
  page.on('dialog', cancelClose)
  await page.mouse.click(40, 300)
  await expect(drawer).toBeVisible()
  expect(prompts).toHaveLength(0)
  await page.getByLabel('显示名称 1', { exact: true }).fill('Keep this draft')
  await page.mouse.click(40, 300)
  await expect(drawer).toBeVisible()
  expect(prompts).toHaveLength(0)
  for (const close of [
    () => page.getByRole('button', { name: '关闭服务抽屉', exact: true }).click(),
    () => page.getByRole('button', { name: '取消', exact: true }).click(),
    () => page.keyboard.press('Escape'),
  ]) {
    await close()
    await expect(drawer).toBeVisible()
    await expect(page.getByLabel('显示名称 1', { exact: true })).toHaveValue('Keep this draft')
    await expect(page.locator('body')).toHaveCSS('overflow', 'hidden')
  }
  expect(prompts).toHaveLength(3)
  page.off('dialog', cancelClose)
  page.once('dialog', dialog => dialog.accept())
  await page.getByRole('button', { name: '关闭服务抽屉', exact: true }).click()
  await expect(drawer).toHaveCount(0)
  await expect(page.getByRole('button', { name: '编辑服务 1', exact: true })).toBeFocused()
  await expect(page.locator('body')).not.toHaveCSS('overflow', 'hidden')
  await openServiceEditor(page)
  await expect(page.getByLabel('显示名称 1', { exact: true })).toHaveValue(baseline.spes[0].name)
  await page.getByLabel('显示名称 1', { exact: true }).fill('Confirm this draft')
  await confirmServiceEditor(page)
  await expect(page.locator('.admin-service-row').first().locator('strong')).toHaveText('Confirm this draft')
  expect(prompts).toHaveLength(3)
})

test('service drawer isolates drafts, cancels new services and validates IDs before confirmation', async ({ page, request }) => {
  await page.goto('/admin')
  const cards = page.locator('.admin-service-row')
  await expect(cards).toHaveCount(baseline.spes.length)
  await expect(page.getByLabel('显示名称 1', { exact: true })).toHaveCount(0)
  await openServiceEditor(page)
  await page.getByLabel('显示名称 1', { exact: true }).fill('Discard this draft')
  page.once('dialog', dialog => dialog.accept())
  await page.getByRole('button', { name: '取消', exact: true }).click()
  await expect(cards.first().locator('strong')).toHaveText(baseline.spes[0].name)
  await expect(page.getByRole('button', { name: '编辑服务 1', exact: true })).toBeFocused()
  await openServiceEditor(page)
  await expect(page.getByLabel('显示名称 1', { exact: true })).toHaveValue(baseline.spes[0].name)
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page.locator('body')).not.toHaveCSS('overflow', 'hidden')
  await page.getByRole('button', { name: '添加服务', exact: true }).click()
  await expect(page.getByRole('dialog', { name: '新增服务', exact: true })).toBeVisible()
  await page.getByRole('button', { name: '关闭服务抽屉', exact: true }).click()
  await expect(cards).toHaveCount(baseline.spes.length)
  await page.getByRole('button', { name: '添加服务', exact: true }).click()
  const number = baseline.spes.length + 1
  await page.getByLabel(`服务 ID ${number}`, { exact: true }).fill(baseline.spes[0].id)
  await page.getByLabel(`显示名称 ${number}`, { exact: true }).fill('New drawer service')
  await page.getByLabel(`Swagger JSON 地址 ${number}`, { exact: true }).fill(baseline.spes[0].swaggerJsonUrl)
  await page.getByRole('button', { name: '确认服务', exact: true }).click()
  await expect(page.getByRole('dialog').getByRole('alert')).toContainText('服务 ID 已存在')
  await page.getByLabel(`服务 ID ${number}`, { exact: true }).fill('drawer-service')
  await addServiceAddress(page, 'stg', number)
  await page.getByLabel(`接口请求地址 stg ${number}`, { exact: true }).fill('https://stg.example.com')
  await confirmServiceEditor(page)
  await expect(cards).toHaveCount(number)
  expect((await (await request.get('/api/aggregator/config')).json()).spes).toHaveLength(baseline.spes.length)
  await saveAdminConfig(page)
  await expect(page.getByRole('status')).toHaveText('配置已保存并生效')
  await page.reload()
  await openServiceEditor(page, number)
  await expect(page.getByLabel(`服务 ID ${number}`, { exact: true })).toHaveValue('drawer-service')
  await expect(page.getByLabel(`接口请求地址 stg ${number}`, { exact: true })).toHaveValue('https://stg.example.com')
})

test('service drawer keeps controls accessible and address rows aligned across themes and screen sizes', async ({ page }) => {
  await page.goto('/admin')
  for (const theme of ['light', 'dark']) {
    if (theme === 'dark') await page.getByRole('button', { name: '切换主题', exact: true }).click()
    for (const width of [1440, 390, 320]) {
      await page.setViewportSize({ width, height: 780 })
      await openServiceEditor(page)
      await addServiceAddress(page, 'stg')
      const dialog = page.getByRole('dialog')
      expect(await dialog.evaluate(element => element.scrollWidth <= element.clientWidth)).toBeTruthy()
      const boxes = await dialog.locator('.admin-service-env-urls input').evaluateAll(inputs => inputs.map(input => input.getBoundingClientRect().toJSON()))
      expect(boxes[1].y).toBeGreaterThan(boxes[0].y + boxes[0].height)
      const row = dialog.locator('.admin-service-env-url').first()
      const controls = await row.locator('button, label, input').evaluateAll(elements => elements.map(element => { const box = element.getBoundingClientRect(); return box.y + box.height / 2 }))
      expect(Math.max(...controls) - Math.min(...controls)).toBeLessThan(2)
      await page.screenshot({ path: `test-results/admin-service-drawer-${theme}-${width}.png` })
      await expect(dialog.getByRole('button', { name: '确认服务', exact: true })).toBeInViewport()
      page.once('dialog', dialog => dialog.accept())
      await page.keyboard.press('Escape')
      await expect(page.getByRole('dialog')).toHaveCount(0)
    }
  }
})

test('closing the service drawer during an upload cannot overwrite the next service draft', async ({ page }) => {
  let releaseUpload
  const pending = new Promise(resolve => { releaseUpload = resolve })
  await page.route('**/admin/specs/*/swagger-json', async route => {
    await pending
    await route.fulfill({ json: { fileId: 'visa-api_old.json_1700000000000' } }).catch(() => {})
  })
  await page.goto('/admin')
  await openServiceEditor(page)
  await page.getByRole('radiogroup', { name: 'Swagger JSON 来源 1', exact: true }).getByRole('radio', { name: '文件', exact: true }).check()
  const uploaded = page.waitForRequest('**/admin/specs/visa-api/swagger-json')
  await page.getByLabel('上传 Swagger JSON 1', { exact: true }).setInputFiles({ name: 'old.json', mimeType: 'application/json', buffer: Buffer.from('{"openapi":"3.0.3"}') })
  await uploaded
  await expect(page.getByRole('button', { name: '上传中…', exact: true })).toBeDisabled()
  page.once('dialog', async dialog => {
    expect(dialog.message()).toContain('中断上传')
    await dialog.dismiss()
  })
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toBeVisible()
  await expect(page.getByRole('button', { name: '上传中…', exact: true })).toBeDisabled()
  page.once('dialog', dialog => dialog.accept())
  await page.keyboard.press('Escape')
  await openServiceEditor(page, 2)
  releaseUpload()
  await expect(page.getByLabel('服务 ID 2', { exact: true })).toHaveValue(baseline.spes[1].id)
  await expect(page.getByLabel('Swagger JSON 地址 2', { exact: true })).toHaveValue(baseline.spes[1].swaggerJsonUrl)
  await expect(page.getByRole('dialog').getByRole('status')).toHaveCount(0)
  await confirmServiceEditor(page)
  await openServiceEditor(page)
  await expect(page.getByLabel('Swagger JSON 地址 1', { exact: true })).toHaveValue(baseline.spes[0].swaggerJsonUrl)
  await expect(page.locator('.admin-swagger-current-file')).toHaveCount(0)
})

test('admin anchors track scrolling and style headings stay visible across themes and widths', async ({ page }) => {
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  await page.goto('/admin')
  await expect(page.locator('.admin-service-card-title code').first()).toHaveText('visa-api')
  await expect(page.locator('#admin-styles-title')).toContainText(`${Object.keys(baseline.styles).length} 项`)
  const nav = page.getByRole('navigation', { name: '配置导航' })
  await expect(nav.getByRole('link')).toHaveCount(4)
  for (const theme of ['light', 'dark']) {
    if (theme === 'dark') await page.getByRole('button', { name: '切换主题', exact: true }).click()
    for (const width of [1440, 1024, 390, 320]) {
      await page.setViewportSize({ width, height: 640 })
      await page.evaluate(() => window.scrollTo(0, 0))
      await expect(nav.getByRole('link', { name: '界面设置', exact: true })).toHaveAttribute('aria-current', 'location')
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBeTruthy()
      const fonts = await page.locator('.admin-appearance-options label').evaluateAll(
        labels => [...new Set(labels.map(label => getComputedStyle(label).fontSize))],
      )
      expect(fonts).toEqual(['13px'])
      await nav.getByRole('link', { name: '文档样式', exact: true }).click()
      await expect(nav.getByRole('link', { name: '文档样式', exact: true })).toHaveAttribute('aria-current', 'location')
      await page.evaluate(() => window.scrollBy(0, 100))
      const toolbar = await page.locator('.admin-config > .admin-title-row').boundingBox()
      const stylesHeader = await page.locator('.admin-styles-header').boundingBox()
      expect(Math.abs(stylesHeader.y - toolbar.y - toolbar.height)).toBeLessThan(2)
      await expect(page.getByRole('button', { name: '保存配置', exact: true })).toBeInViewport()
      await page.screenshot({ path: `test-results/admin-sticky-${theme}-${width}.png` })
      await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight))
      await expect(nav.getByRole('link', { name: '服务配置', exact: true })).toHaveAttribute('aria-current', 'location')
    }
  }
  await page.getByRole('tab', { name: 'JSON', exact: true }).click()
  await expect(page.getByLabel('JSON 配置')).toBeVisible()
  await expect(page.getByLabel('JSON 配置')).toHaveCSS('height', '320px')
  expect(errors).toEqual([])
})

test('admin navigation aligns every section with sticky bars when styles and service cards are collapsed', async ({ page }) => {
  await page.goto('/admin')
  const nav = page.getByRole('navigation', { name: '配置导航' })
  for (const width of [1440, 1024, 390, 320]) {
    await page.setViewportSize({ width, height: 960 })
    for (const collapsed of [false, true]) {
      const toggle = page.getByRole('button', { name: collapsed ? '折叠文档样式' : '展开文档样式', exact: true })
      if (await toggle.count()) await toggle.click()
      const cards = page.getByRole('button', { name: collapsed ? '全部收起服务卡片' : '全部展开服务卡片', exact: true })
      if (await cards.count()) await cards.click()
      for (const [id, label] of [['services', '服务配置'], ['logs', '日志设置'], ['styles', '文档样式'], ['appearance', '界面设置']]) {
        const link = nav.getByRole('link', { name: label, exact: true })
        await link.click()
        await expect(link).toHaveAttribute('aria-current', 'location')
        await expect.poll(async () => {
          const toolbar = await page.locator('.admin-config > .admin-title-row').boundingBox()
          const section = await page.locator(`#admin-${id}`).boundingBox()
          return Math.round(section.y - toolbar.y - toolbar.height)
        }).toBeGreaterThanOrEqual(0)
        const toolbar = await page.locator('.admin-config > .admin-title-row').boundingBox()
        const section = await page.locator(`#admin-${id}`).boundingBox()
        expect(section.y - toolbar.y - toolbar.height).toBeLessThanOrEqual(13)
      }
    }
  }
  await page.getByRole('tab', { name: 'JSON', exact: true }).click()
  await nav.getByRole('link', { name: '服务配置', exact: true }).click()
  await expect(nav.getByRole('link', { name: '服务配置', exact: true })).toHaveAttribute('aria-current', 'location')
})

test('admin saves change the open workspace immediately and direct mode reaches the upstream', async ({ page, context }) => {
  await page.goto('/')
  await expect(page.locator('.connection-mode')).toHaveText('代理模式')
  const admin = await context.newPage()
  await admin.goto('/admin')
  await expect(admin.getByRole('heading', { name: '配置管理' })).toBeVisible()
  await expect(admin.getByLabel('服务基础地址 1', { exact: true })).toHaveCount(0)
  await openServiceEditor(admin)
  const serviceFields = [
    admin.getByLabel('服务 ID 1', { exact: true }),
    admin.getByLabel('显示名称 1', { exact: true }),
  ]
  const fieldBoxes = await Promise.all(serviceFields.map(field => field.boundingBox()))
  expect(fieldBoxes.every(box => Math.abs(box.y - fieldBoxes[0].y) < 2)).toBeTruthy()
  await admin.getByLabel('显示名称 1', { exact: true }).fill('Updated visa service')
  await admin.getByRole('dialog').getByRole('radio', { name: '直连模式' }).check()
  await saveAdminConfig(admin)
  await expect(admin.getByRole('status')).toHaveText('配置已保存并生效')
  await expect(page.locator('.service-select-trigger')).toHaveText('Updated visa service')
  await expect(page.locator('.connection-mode')).toHaveText('直连模式')
  await page.getByRole('textbox', { name: 'path id', exact: true }).fill('direct-id')
  const target = new URL(baseline.spes[0].apiBaseUrls.dev).origin
  expect(new URL(baseline.spes[0].swaggerJsonUrl).origin).not.toBe(target)
  const request = page.waitForRequest(`${target}/items/direct-id`)
  await page.getByRole('button', { name: 'send request', exact: true }).click()
  await request
  await expect(page.locator('.response-display')).toContainText('/items/direct-id')
  await admin.reload()
  await openServiceEditor(admin)
  await expect(admin.getByLabel('显示名称 1', { exact: true })).toHaveValue('Updated visa service')
})

test('admin reorders complete services and persists their order in JSON and after reload', async ({ page }) => {
  await page.goto('/admin')
  const ids = page.locator('.admin-service-card-title code')
  await expect(ids).toHaveCount(baseline.spes.length)
  await expect(page.getByRole('button', { name: '上移服务 1', exact: true })).toBeDisabled()
  await expect(page.getByRole('button', { name: `下移服务 ${baseline.spes.length}`, exact: true })).toBeDisabled()
  await openServiceEditor(page)
  await page.getByLabel('显示名称 1', { exact: true }).fill('Reordered service')
  await confirmServiceEditor(page)
  await page.getByRole('button', { name: '下移服务 1', exact: true }).click()
  await expect(ids.nth(0)).toHaveText(baseline.spes[1].id)
  await expect(ids.nth(1)).toHaveText(baseline.spes[0].id)
  await openServiceEditor(page, 2)
  await expect(page.getByLabel('显示名称 2', { exact: true })).toHaveValue('Reordered service')
  await expect(page.getByLabel('接口请求地址 dev 2', { exact: true })).toHaveValue(baseline.spes[0].apiBaseUrls.dev)
  await expect(page.getByLabel('Swagger JSON 地址 2', { exact: true })).toHaveValue(baseline.spes[0].swaggerJsonUrl)
  await confirmServiceEditor(page)
  await page.setViewportSize({ width: 390, height: 844 })
  await page.getByRole('button', { name: '上移服务 2', exact: true }).click()
  await expect(ids.first()).toHaveText(baseline.spes[0].id)
  await page.getByRole('button', { name: '下移服务 1', exact: true }).click()
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBeTruthy()
  await page.getByRole('tab', { name: 'JSON', exact: true }).click()
  const config = JSON.parse(await page.getByLabel('JSON 配置').inputValue())
  expect(config.spes.map(service => service.id)).toEqual([baseline.spes[1].id, baseline.spes[0].id, ...baseline.spes.slice(2).map(service => service.id)])
  await saveAdminConfig(page)
  await expect(page.getByRole('status')).toHaveText('配置已保存并生效')
  await page.reload()
  await expect(ids.first()).toHaveText(baseline.spes[1].id)
  await expect(ids.nth(1)).toHaveText(baseline.spes[0].id)
  await openServiceEditor(page, 2)
  await expect(page.getByLabel('显示名称 2', { exact: true })).toHaveValue('Reordered service')
})

async function addServiceAddress(page, env, index = 1) {
  await page.getByRole('button', { name: `添加接口请求地址 ${index}`, exact: true }).click()
  await page.getByLabel(`选择地址环境 ${index}`, { exact: true }).selectOption(env)
}


test('admin drags services across multiple cards while preserving fields and collapse state', async ({ page, request }) => {
  await page.goto('/admin')
  await openServiceEditor(page)
  await page.getByLabel('显示名称 1', { exact: true }).fill('Dragged service')
  await confirmServiceEditor(page)
  await page.getByRole('button', { name: '全部收起服务卡片', exact: true }).click()
  const cards = page.locator('.admin-service-row')
  await cards.nth(2).scrollIntoViewIfNeeded()
  await page.getByRole('button', { name: '拖动服务 1', exact: true }).dragTo(cards.nth(2))
  await expect(cards.nth(2).locator('.admin-service-card-title strong')).toHaveText('Dragged service')
  await expect(page.locator('.admin-service-row.collapsed')).toHaveCount(baseline.spes.length)
  await page.getByRole('button', { name: '展开服务卡片 3', exact: true }).click()
  await openServiceEditor(page, 3)
  await expect(page.getByLabel('接口请求地址 dev 3', { exact: true })).toHaveValue(baseline.spes[0].apiBaseUrls.dev)
  await expect(page.getByLabel('Swagger JSON 地址 3', { exact: true })).toHaveValue(baseline.spes[0].swaggerJsonUrl)
  await confirmServiceEditor(page)
  await page.getByRole('button', { name: '拖动服务 3', exact: true }).focus()
  await page.keyboard.press('ArrowUp')
  await expect(cards.nth(1).locator('.admin-service-card-title strong')).toHaveText('Dragged service')
  await expect(page.getByRole('button', { name: '拖动服务 2', exact: true })).toBeFocused()
  await expect(cards.nth(0)).toHaveClass(/collapsed/)
  await expect(cards.nth(2)).toHaveClass(/collapsed/)
  await saveAdminConfig(page)
  await expect(page.getByRole('status')).toHaveText('配置已保存并生效')
  const saved = await (await request.get('/api/aggregator/config')).json()
  expect(saved.spes.map(service => service.id)).toEqual([baseline.spes[1].id, baseline.spes[0].id, ...baseline.spes.slice(2).map(service => service.id)])
  await page.reload()
  await openServiceEditor(page, 2)
  await expect(page.getByLabel('显示名称 2', { exact: true })).toHaveValue('Dragged service')
})

test('admin adds and renames environments while preserving service addresses', async ({ page, request }) => {
  await page.goto('/admin')
  await expect(page.getByLabel('API 环境名称 1', { exact: true })).toHaveValue('dev')
  await expect(page.getByRole('button', { name: /上移 API 环境|下移 API 环境/ })).toHaveCount(0)
  await expect(page.getByLabel('接口请求地址 stg 1', { exact: true })).toHaveCount(0)
  await openServiceEditor(page)
  await addServiceAddress(page, 'stg')
  await page.getByLabel('接口请求地址 stg 1', { exact: true }).fill('https://stg.example.com/api')
  await confirmServiceEditor(page)
  await page.getByLabel('新 API 环境名称', { exact: true }).fill('qa')
  await page.getByRole('button', { name: '添加环境', exact: true }).click()
  await expect(page.getByLabel('接口请求地址 qa 1', { exact: true })).toHaveCount(0)
  await openServiceEditor(page)
  await addServiceAddress(page, 'qa')
  await page.getByLabel('接口请求地址 qa 1', { exact: true }).fill('https://qa.example.com/api')
  await confirmServiceEditor(page)
  await page.getByLabel('API 环境名称 2', { exact: true }).fill('staging')
  await page.getByLabel('API 环境名称 2', { exact: true }).press('Enter')
  await openServiceEditor(page)
  await expect(page.getByLabel('接口请求地址 staging 1', { exact: true })).toHaveValue('https://stg.example.com/api')
  await page.getByRole('button', { name: '拖动接口地址 staging 1', exact: true }).press('ArrowLeft')
  await saveAdminConfig(page)
  await expect(page.getByRole('status')).toHaveText('配置已保存并生效')
  const config = await (await request.get('/api/aggregator/config')).json()
  expect(config.configPropertyVersion).toBe('v2.0')
  expect(config.apiEnvs).toEqual(['dev', 'staging', 'prod', 'local', 'qa'])
  expect(config.spes[0].apiBaseUrls).toMatchObject({ staging: 'https://stg.example.com/api', qa: 'https://qa.example.com/api' })
  expect(config.spes[0]).not.toHaveProperty('apiBaseUrl')
  await page.reload()
  await expect(page.getByLabel('API 环境名称 2', { exact: true })).toHaveValue('staging')
  await openServiceEditor(page)
  await expect(page.getByLabel('接口请求地址 qa 1', { exact: true })).toHaveValue('https://qa.example.com/api')
  await confirmServiceEditor(page)
  await page.screenshot({ path: 'test-results/admin-api-envs-light.png', fullPage: true })
  await page.getByRole('button', { name: '切换主题', exact: true }).click()
  await page.screenshot({ path: 'test-results/admin-api-envs-dark.png', fullPage: true })
  await page.setViewportSize({ width: 320, height: 780 })
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBeTruthy()
  await page.setViewportSize({ width: 1440, height: 960 })
  page.once('dialog', dialog => dialog.accept())
  await page.getByRole('button', { name: '删除 API 环境 qa', exact: true }).click()
  await expect(page.getByLabel('接口请求地址 qa 1', { exact: true })).toHaveCount(0)
  await saveAdminConfig(page)
  await expect(page.getByRole('status')).toHaveText('配置已保存并生效')
  await page.goto('/')
  await expect(page.getByLabel('API 环境', { exact: true })).toHaveValue('staging')
  await expect(page.locator('.request-server')).toHaveText('https://stg.example.com/api')
})

for (const mode of ['proxy', 'direct']) {
  test(`API environment selection changes target addresses, keeps inputs and clears responses (${mode})`, async ({ page, request }) => {
    const origin = baseline.spes[0].apiBaseUrls.dev
    const config = { ...baseline, spes: baseline.spes.map((service, index) => index === 0 ? {
      ...service, mode, apiBaseUrls: { dev: `${origin}/dev`, stg: `${origin}/stg`, prod: '', local: '' },
    } : service) }
    expect((await request.put('/api/aggregator/config', { data: config })).ok()).toBeTruthy()
    await page.goto('/')
    const envSelect = page.getByLabel('API 环境', { exact: true })
    await expect(envSelect).toHaveValue('dev')
    await page.getByLabel('path id', { exact: true }).fill('environment-check')
    await page.getByRole('button', { name: 'send request', exact: true }).click()
    await expect(page.locator('.response-display')).toContainText('/dev/items/environment-check')
    await envSelect.selectOption('stg')
    await expect(page.locator('.request-server')).toHaveText(`${origin}/stg`)
    await expect(page.getByLabel('path id', { exact: true })).toHaveValue('environment-check')
    await expect(page.locator('.response-display')).toContainText('waiting')
    await expect(page.locator('.code-box')).toContainText(`${origin}/stg/items/environment-check`)
    if (mode === 'proxy') await page.screenshot({ path: 'test-results/workspace-api-env.png' })
    await page.getByRole('button', { name: 'send request', exact: true }).click()
    await expect(page.locator('.response-display')).toContainText('/stg/items/environment-check')
    await page.reload()
    await expect(envSelect).toHaveValue('stg')
    await expect(envSelect.locator('option')).toHaveText(['dev', 'stg'])
    const apiCopy = await page.getByRole('button', { name: '复制接口请求地址', exact: true }).boundingBox()
    const swaggerCopy = await page.getByRole('button', { name: '复制 Swagger JSON 地址', exact: true }).boundingBox()
    expect(Math.abs(apiCopy.x - swaggerCopy.x)).toBeLessThan(1)
    await selectService(page, 'product-api')
    await expect(envSelect).toHaveCount(0)
    await expect(page.locator('.request-server')).toHaveText(baseline.spes[1].apiBaseUrls.dev)
  })
}

test('service address sorting persists and controls the filtered workspace environment list', async ({ page, request }) => {
  await page.goto('/admin')
  await openServiceEditor(page)
  await addServiceAddress(page, 'stg')
  await page.getByRole('button', { name: '移除接口地址 stg 1', exact: true }).click()
  await expect(page.getByLabel('接口请求地址 stg 1', { exact: true })).toHaveCount(0)
  await addServiceAddress(page, 'stg')
  await page.getByLabel('接口请求地址 stg 1', { exact: true }).fill('https://stg.example.com/api')
  await addServiceAddress(page, 'prod')
  const cards = page.locator('.admin-service-row')
  await page.getByRole('button', { name: '拖动接口地址 stg 1', exact: true }).dragTo(page.getByLabel('接口请求地址 dev 1', { exact: true }))
  await expect(page.getByRole('dialog').locator('.admin-service-env-url-heading label')).toHaveText(['stg', 'dev', 'prod'])
  await expect(cards.first().locator('.admin-service-card-title code')).toHaveText(baseline.spes[0].id)
  await expect(page.getByRole('button', { name: /上移接口地址|下移接口地址/ })).toHaveCount(0)
  await saveAdminConfig(page)
  await expect(page.getByRole('status')).toHaveText('配置已保存并生效')
  const saved = await (await request.get('/api/aggregator/config')).json()
  expect(Object.keys(saved.spes[0].apiBaseUrls)).toEqual(['stg', 'dev', 'prod'])
  expect(Object.keys(saved.spes[1].apiBaseUrls)).toEqual(['dev'])
  await page.reload()
  await openServiceEditor(page)
  await expect(page.getByRole('dialog').locator('.admin-service-env-url-heading label')).toHaveText(['stg', 'dev', 'prod'])
  await page.goto('/')
  const select = page.getByLabel('API 环境', { exact: true })
  await expect(select.locator('option')).toHaveText(['stg', 'dev'])
  await expect(select).toHaveValue('stg')
  await expect(page.locator('.request-server')).toHaveText('https://stg.example.com/api')
  expect((await request.put('/api/aggregator/config', { data: { ...saved, spes: saved.spes.map(service => ({ ...service, apiBaseUrls: Object.fromEntries(saved.apiEnvs.map(env => [env, ''])) })) } })).ok()).toBeTruthy()
  await page.reload()
  await expect(select).toBeDisabled()
  await expect(select.locator('option')).toHaveText(['无可用环境'])
})

test('admin test panel switch controls visibility and proxy access without changing collapse preference', async ({ page, context, request }) => {
  const disabled = await request.put('/api/aggregator/config', { data: { ...baseline, spes: baseline.spes.map((service, index) => index === 0 ? { ...service, enableTryPanel: false } : service) } })
  expect(disabled.ok()).toBeTruthy()
  await page.goto('/')
  await expect(page.getByRole('heading', { name: '/items/{id}' })).toBeVisible()
  await expect(page.locator('.try-panel')).toHaveCount(0)
  await expect(page.getByRole('button', { name: /展开测试面板|收起测试面板/ })).toHaveCount(0)
  const proxyUrl = `/api/aggregator/specs/visa-api/request?url=${encodeURIComponent(`${baseline.spes[0].apiBaseUrls.dev}/items/test`)}`
  expect((await request.get(proxyUrl)).status()).toBe(403)
  const admin = await context.newPage()
  await admin.goto('/admin')
  await openServiceEditor(admin)
  const toggle = admin.getByRole('checkbox', { name: '启用测试面板 1', exact: true })
  await expect(toggle).not.toBeChecked()
  await toggle.check()
  await saveAdminConfig(admin)
  await expect(admin.getByRole('status')).toHaveText('配置已保存并生效')
  await expect(page.locator('.try-panel')).toBeVisible()
  await page.getByRole('button', { name: '收起测试面板', exact: true }).click()
  await expect(page.locator('.try-panel')).toBeHidden()
  expect((await request.get(proxyUrl)).status()).toBe(200)

  for (const mode of ['proxy', 'direct']) {
    await openServiceEditor(admin)
    await admin.getByRole('dialog').getByRole('radio', { name: mode === 'proxy' ? '代理模式' : '直连模式' }).check()
    await toggle.uncheck()
    await saveAdminConfig(admin)
    await expect(admin.getByRole('status')).toHaveText('配置已保存并生效')
    await expect(page.locator('.connection-mode')).toHaveText(mode === 'proxy' ? '代理模式' : '直连模式')
    await expect(page.getByRole('heading', { name: '/items/{id}' })).toBeVisible()
    await expect(page.locator('.try-panel')).toHaveCount(0)
    await expect(page.getByRole('button', { name: /展开测试面板|收起测试面板/ })).toHaveCount(0)
    await page.reload()
    await expect(page.getByRole('heading', { name: '/items/{id}' })).toBeVisible()
    await expect(page.locator('.try-panel')).toHaveCount(0)
    await admin.reload()
    await openServiceEditor(admin)
    await expect(toggle).not.toBeChecked()
    await toggle.check()
    await saveAdminConfig(admin)
    await expect(admin.getByRole('status')).toHaveText('配置已保存并生效')
    await expect(page.locator('.try-panel')).toHaveCount(1)
    await expect(page.locator('.try-panel')).toBeHidden()
    await expect(page.getByRole('button', { name: '展开测试面板', exact: true })).toBeVisible()
  }
  await page.getByRole('button', { name: '展开测试面板', exact: true }).click()
  await expect(page.locator('.try-panel')).toBeVisible()
})

test('admin JSON validation and optimistic concurrency protect the saved configuration', async ({ page, context }) => {
  await page.goto('/admin')
  await expect(page.locator('.admin-service-card-title code').first()).toHaveText('visa-api')
  const other = await context.newPage()
  await other.goto('/admin')
  await expect(other.locator('.admin-service-card-title code').first()).toHaveText('visa-api')
  await page.getByRole('tab', { name: 'JSON', exact: true }).click()
  await page.getByLabel('JSON 配置').fill(JSON.stringify({ spes: [{ ...baseline.spes[0], mode: 'invalid' }] }))
  await saveAdminConfig(page)
  await expect(page.getByRole('alert')).toContainText('配置校验失败')
  await page.getByLabel('JSON 配置').fill(JSON.stringify({ ...baseline, spes: [] }, null, 2))
  await saveAdminConfig(page)
  await expect(page.getByRole('status')).toContainText('配置已保存并生效')
  await saveAdminConfig(other)
  await expect(other.getByRole('alert')).toContainText('配置已被其他页面修改')
  await page.goto('/')
  await expect(page.getByRole('heading', { name: '暂无接口文档' })).toBeVisible()
  await expect(page.getByRole('link', { name: '配置管理' }).first()).toBeVisible()
})

test('admin edits independent API and complete Swagger URLs in proxy and direct modes', async ({ page, context }) => {
  await page.goto('/')
  await expect(page.getByRole('heading', { name: '/items/{id}' })).toBeVisible()
  const admin = await context.newPage()
  await admin.goto('/admin')
  const apiBaseUrl = `${baseline.spes[0].apiBaseUrls.dev}/gateway`
  const swaggerJsonUrl = `${new URL(baseline.spes[0].swaggerJsonUrl).origin}/documents/swagger.json?revision=2`
  await openServiceEditor(admin)
  await admin.getByLabel('接口请求地址 dev 1', { exact: true }).fill(`${apiBaseUrl}/`)
  await admin.getByLabel('Swagger JSON 地址 1', { exact: true }).fill(swaggerJsonUrl)
  const proxied = page.waitForRequest(request => {
    const url = new URL(request.url())
    return url.pathname.endsWith('/document') && url.searchParams.get('source') === swaggerJsonUrl
  })
  await saveAdminConfig(admin)
  await expect(admin.getByRole('status')).toHaveText('配置已保存并生效')
  await proxied
  await expect(page.locator('.workspace-service-url')).toHaveText(swaggerJsonUrl)
  await expect(page.getByRole('heading', { name: '/items/{id}' })).toBeVisible()
  await expect(page.locator('.request-server')).toHaveText(apiBaseUrl)
  await page.getByRole('textbox', { name: 'path id', exact: true }).fill('prefix-id')
  await page.getByRole('button', { name: 'send request', exact: true }).click()
  await expect(page.locator('.response-display')).toContainText('/gateway/items/prefix-id')
  const direct = page.waitForRequest(swaggerJsonUrl)
  await openServiceEditor(admin)
  await admin.getByRole('dialog').getByRole('radio', { name: '直连模式' }).check()
  await saveAdminConfig(admin)
  await direct
  await expect(page.getByRole('heading', { name: '/items/{id}' })).toBeVisible()
  await expect(page.locator('.request-server')).toHaveText(apiBaseUrl)
  const directRequest = page.waitForRequest(`${apiBaseUrl}/items/prefix-id`)
  await page.getByRole('button', { name: 'send request', exact: true }).click()
  await directRequest
  await expect(page.locator('.response-display')).toContainText('/gateway/items/prefix-id')
  await admin.reload()
  await openServiceEditor(admin)
  await expect(admin.getByLabel('接口请求地址 dev 1', { exact: true })).toHaveValue(apiBaseUrl)
  await expect(admin.getByLabel('Swagger JSON 地址 1', { exact: true })).toHaveValue(swaggerJsonUrl)
  await confirmServiceEditor(admin)
  await admin.getByRole('tab', { name: 'JSON', exact: true }).click()
  const saved = JSON.parse(await admin.getByLabel('JSON 配置').inputValue())
  expect(saved.spes[0]).toMatchObject({ apiBaseUrls: { dev: apiBaseUrl }, swaggerJsonUrl })
  expect(saved.spes[0]).not.toHaveProperty('url')
  expect(saved.spes[0]).not.toHaveProperty('baseUrl')
  expect(saved.spes[0]).not.toHaveProperty('swaggerJsonPath')
})

test('logo visibility and sidebar drag limits follow live configuration and saved width', async ({ page, context }) => {
  async function dragTo(clientX) {
    const handle = await page.locator('.resize-handle').boundingBox()
    const x = handle.x + handle.width / 2
    const y = handle.y + 100
    await page.mouse.move(x, y)
    await page.mouse.down()
    await page.mouse.move(clientX, y, { steps: 8 })
    await page.mouse.up()
  }
  await page.goto('/')
  await expect(page.getByRole('heading', { name: '/items/{id}' })).toBeVisible()
  await expect(page.locator('.logo-row')).toHaveCount(0)
  await page.evaluate(() => localStorage.setItem('aggregator.sidebarWidth', '1200'))
  await page.reload()
  await expect(page.locator('.sidebar')).toHaveCSS('width', '900px')
  const resizeHandle = page.getByRole('separator', { name: '拖动调整侧边栏宽度', exact: true })
  await expect(resizeHandle.locator('svg')).toBeVisible()
  await resizeHandle.focus()
  await page.keyboard.press('ArrowLeft')
  await expect(page.locator('.sidebar')).toHaveCSS('width', '880px')
  await dragTo(1100)
  await expect(page.locator('.sidebar')).toHaveCSS('width', '900px')
  const admin = await context.newPage()
  await admin.goto('/admin')
  await expect(admin.getByRole('checkbox', { name: '显示 Logo', exact: true })).not.toBeChecked()
  await expect(admin.getByLabel('Logo 文字', { exact: true })).toHaveValue('Swagger Aggregator')
  await expect(admin.getByRole('spinbutton', { name: '侧边栏最大宽度（px）', exact: true })).toHaveValue('900')
  await admin.getByRole('checkbox', { name: '显示 Logo', exact: true }).check()
  await admin.getByLabel('Logo 文字', { exact: true }).fill('团队 API 文档')
  await admin.getByRole('spinbutton', { name: '侧边栏最大宽度（px）', exact: true }).fill('720')
  await saveAdminConfig(admin)
  await expect(admin.getByRole('status')).toHaveText('配置已保存并生效')
  await expect(page.locator('.logo-row')).toBeVisible()
  await expect(page.locator('.logo-text')).toHaveText('团队 API 文档')
  await expect(admin.locator('.admin-brand')).toHaveText('团队 API 文档')
  await dragTo(1100)
  await expect(page.locator('.sidebar')).toHaveCSS('width', '720px')
  await page.screenshot({ path: 'test-results/sidebar-logo-visible.png', fullPage: true })
  await admin.getByRole('checkbox', { name: '显示 Logo', exact: true }).uncheck()
  await admin.getByRole('spinbutton', { name: '侧边栏最大宽度（px）', exact: true }).fill('420')
  await saveAdminConfig(admin)
  await expect(page.locator('.logo-row')).toHaveCount(0)
  await expect(page.locator('.sidebar')).toHaveCSS('width', '420px')
  await page.reload()
  await expect(page.locator('.sidebar')).toHaveCSS('width', '420px')
  await expect(page.locator('.logo-row')).toHaveCount(0)
  await dragTo(1100)
  await expect(page.locator('.sidebar')).toHaveCSS('width', '420px')
  await dragTo(50)
  await expect(page.locator('.sidebar')).toHaveCSS('width', '260px')
  await admin.reload()
  await expect(admin.getByLabel('Logo 文字', { exact: true })).toHaveValue('团队 API 文档')
  await expect(admin.getByRole('checkbox', { name: '显示 Logo', exact: true })).not.toBeChecked()
  await expect(admin.getByRole('spinbutton', { name: '侧边栏最大宽度（px）', exact: true })).toHaveValue('420')
})

test('logo text controls tab titles even when the logo is hidden and before admin login', async ({ page, context, request }) => {
  await page.goto('/')
  await expect(page).toHaveTitle('Swagger Aggregator')
  const admin = await context.newPage()
  await admin.goto('/admin')
  await expect(admin).toHaveTitle('Swagger Aggregator')
  await admin.getByRole('tab', { name: 'JSON', exact: true }).click()
  const config = JSON.parse(await admin.getByLabel('JSON 配置').inputValue())
  await admin.getByLabel('JSON 配置').fill(JSON.stringify({ ...config, logoText: '团队 API <文档>', isShowLogo: false }))
  await saveAdminConfig(admin)
  await expect(admin.getByRole('status')).toHaveText('配置已保存并生效')
  await expect(admin).toHaveTitle('团队 API <文档>')
  await expect(page).toHaveTitle('团队 API <文档>')
  await expect(page.locator('.logo-row')).toHaveCount(0)
  await page.reload()
  await expect(page).toHaveTitle('团队 API <文档>')
  await admin.reload()
  await expect(admin).toHaveTitle('团队 API <文档>')
  const protectedUrl = 'http://127.0.0.1:4179'
  const headers = { Authorization: `Basic ${Buffer.from('管理员12345:browser-admin-secret').toString('base64')}` }
  const snapshot = await (await request.get(`${protectedUrl}/api/aggregator/admin/config`, { headers })).json()
  try {
    const saved = await request.put(`${protectedUrl}/api/aggregator/config`, {
      headers: { ...headers, 'If-Match': snapshot.revision }, data: { ...snapshot.config, logoText: 'Protected API' },
    })
    expect(saved.ok()).toBeTruthy()
    await admin.goto(`${protectedUrl}/admin`)
    await expect(admin.getByRole('heading', { name: '管理登录', exact: true })).toBeVisible()
    await expect(admin).toHaveTitle('Protected API')
  } finally {
    await request.put(`${protectedUrl}/api/aggregator/config`, { headers, data: snapshot.config })
  }
})

test('admin edits per-theme document colors and persists style changes', async ({ page }) => {
  await page.goto('/admin')
  const darkColor = page.getByLabel('接口路径 深色主题颜色值', { exact: true })
  const darkPicker = page.getByLabel('接口路径 深色主题颜色选择', { exact: true })
  const lightColor = page.getByLabel('接口路径 浅色主题颜色值', { exact: true })
  await expect(darkColor).toHaveValue(baseline.styles.path.color.dark)
  await darkColor.fill('#123456')
  await expect(darkPicker).toHaveValue('#123456')
  await lightColor.fill('#abcdef')
  await saveAdminConfig(page)
  await expect(page.getByRole('status')).toHaveText('配置已保存并生效')
  await page.reload()
  const restoredRow = page.locator('.admin-style-row').filter({ has: page.getByText('接口路径', { exact: true }) })
  await expect(page.getByLabel('接口路径 深色主题颜色值', { exact: true })).toHaveValue('#123456')
  await expect(page.getByLabel('接口路径 浅色主题颜色值', { exact: true })).toHaveValue('#abcdef')
  await expect(page.getByLabel('接口路径字号', { exact: true })).toHaveValue('13px')
  await page.getByLabel('接口路径字号', { exact: true }).fill('18px')
  await restoredRow.getByRole('button', { name: '还原', exact: true }).click()
  await expect(page.getByLabel('接口路径 深色主题颜色值', { exact: true })).toHaveValue(baseline.styles.path.color.dark)
  await expect(page.getByLabel('接口路径 浅色主题颜色值', { exact: true })).toHaveValue(baseline.styles.path.color.light)
  await expect(page.getByLabel('接口路径字号', { exact: true })).toHaveValue(baseline.styles.path['font-size'])
  await saveAdminConfig(page)
  await expect(page.getByRole('status')).toHaveText('配置已保存并生效')
})

test('admin updates the log directory and retention period', async ({ page }) => {
  await page.goto('/admin')
  await expect(page.getByLabel('日志输出目录')).toHaveValue('./logs')
  await expect(page.getByLabel('日志保留天数')).toHaveValue('7')
  await page.getByLabel('日志输出目录').fill('./test-logs')
  await page.getByLabel('日志保留天数').fill('14')
  await saveAdminConfig(page)
  await expect(page.getByRole('status')).toHaveText('配置已保存并生效')
  await expect(page.getByRole('status')).toHaveCSS('position', 'fixed')
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 640 })
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight))
    await expect(page.getByRole('status')).toBeInViewport()
    const notice = await page.getByRole('status').boundingBox()
    expect(notice.y).toBe(16)
    expect(Math.abs(notice.x + notice.width / 2 - width / 2)).toBeLessThan(1)
  }
  await page.getByRole('button', { name: '关闭提示', exact: true }).click()
  await expect(page.getByRole('status')).toHaveCount(0)
  await page.reload()
  await expect(page.getByLabel('日志输出目录')).toHaveValue('./test-logs')
  await expect(page.getByLabel('日志保留天数')).toHaveValue('14')
})

test('admin service cards can be collapsed individually and all together', async ({ page }) => {
  await page.goto('/admin')
  const services = page.locator('.admin-service-row')
  await expect(services.first().locator('.admin-service-summary')).toBeVisible()
  await page.getByRole('button', { name: '全部收起服务卡片', exact: true }).click()
  await expect(services.first().locator('.admin-service-summary')).toBeHidden()
  await expect(services.last().locator('.admin-service-summary')).toBeHidden()
  await page.getByRole('button', { name: '全部展开服务卡片', exact: true }).click()
  await expect(services.first().locator('.admin-service-summary')).toBeVisible()
  await page.getByRole('button', { name: '折叠服务卡片 1', exact: true }).click()
  await expect(services.first().locator('.admin-service-summary')).toBeHidden()
  await expect(services.nth(1).locator('.admin-service-summary')).toBeVisible()
  await page.getByRole('button', { name: '展开服务卡片 1', exact: true }).click()
  await expect(services.first().locator('.admin-service-summary')).toBeVisible()
})

test('admin warns before disabling login and protects the configuration version in JSON', async ({ page }) => {
  await page.goto('/admin')
  await page.getByLabel('允许管理页登录', { exact: true }).uncheck()
  const warning = page.getByRole('alert')
  await expect(warning).toContainText('保存后管理登录将立即关闭')
  const warningWidth = await warning.evaluate(element => element.getBoundingClientRect().width)
  const optionsWidth = await page.locator('.admin-appearance-options').evaluate(element => element.getBoundingClientRect().width)
  expect(warningWidth).toBeGreaterThan(optionsWidth - 2)
  let confirmation = ''
  page.once('dialog', async dialog => {
    confirmation = dialog.message()
    await dialog.dismiss()
  })
  await saveAdminConfig(page)
  await expect.poll(() => confirmation).toContain('手动编辑配置文件')
  await expect(page.getByRole('heading', { name: '配置管理' })).toBeVisible()

  await page.getByRole('tab', { name: 'JSON', exact: true }).click()
  const jsonEditor = page.getByLabel('JSON 配置', { exact: true })
  const config = JSON.parse(await jsonEditor.inputValue())
  config.configPropertyVersion = 'v9.9'
  await jsonEditor.fill(JSON.stringify(config, null, 2))
  await saveAdminConfig(page)
  await expect(page.locator('.admin-message[role="alert"]')).toContainText('configPropertyVersion 由程序管理')
})

test('admin edits and persists per-service proxy timeout in the form and JSON views', async ({ page }) => {
  await page.goto('/admin')
  await openServiceEditor(page)
  const timeout = page.getByLabel('代理超时（毫秒） 1', { exact: true })
  await expect(timeout).toHaveValue('15000')
  await timeout.fill('32000')
  await saveAdminConfig(page)
  await expect(page.getByRole('status')).toHaveText('配置已保存并生效')
  await page.reload()
  await openServiceEditor(page)
  await expect(timeout).toHaveValue('32000')
  await confirmServiceEditor(page)
  await page.getByRole('tab', { name: 'JSON', exact: true }).click()
  const json = page.getByLabel('JSON 配置')
  const config = JSON.parse(await json.inputValue())
  expect(config.spes[0].proxyTimeoutMs).toBe(32000)
  await json.fill(JSON.stringify({ ...config, spes: config.spes.map((service, index) => index === 0 ? { ...service, proxyTimeoutMs: 0 } : service) }))
  await saveAdminConfig(page)
  await expect(page.getByRole('alert')).toContainText('proxyTimeoutMs')
  await page.reload()
  await openServiceEditor(page)
  await expect(timeout).toHaveValue('32000')
})

test('service settings default to direct with testing enabled, and empty API address forces testing off', async ({ page, request }) => {
  const configured = await request.put('/api/aggregator/config', {
    data: { ...baseline, spes: baseline.spes.map((service, index) => index === 0 ? { ...service, mode: 'direct', enableTryPanel: true } : service) },
  })
  expect(configured.ok()).toBeTruthy()
  await page.goto('/admin')
  await openServiceEditor(page)
  const first = page.getByRole('dialog')
  await expect(first.getByRole('radio', { name: '直连模式' })).toBeChecked()
  await expect(first.getByLabel('代理超时（毫秒） 1', { exact: true })).toHaveValue('15000')
  await expect(first.getByLabel('启用测试面板 1', { exact: true })).toBeChecked()
  await first.getByLabel('接口请求地址 dev 1', { exact: true }).fill('')
  await expect(first.getByLabel('启用测试面板 1', { exact: true })).not.toBeChecked()
  await expect(first.getByLabel('启用测试面板 1', { exact: true })).toBeDisabled()
  await saveAdminConfig(page)
  await expect(page.getByRole('status')).toHaveText('配置已保存并生效')
  const config = await (await page.request.get('/api/aggregator/config')).json()
  expect(config.spes[0]).toMatchObject({ apiBaseUrls: { dev: '' }, enableTryPanel: false, mode: 'direct', proxyTimeoutMs: 15000 })
  const url = `/api/aggregator/specs/${config.spes[0].id}/request?url=${encodeURIComponent(`${baseline.spes[0].apiBaseUrls.dev}/blocked`)}`
  expect((await page.request.get(url)).status()).toBe(403)
})

test('admin uploads Swagger JSON files and serves them in either connection mode', async ({ page, request }) => {
  await page.goto('/admin')
  await openServiceEditor(page)
  const service = page.getByRole('dialog')
  await service.getByRole('radiogroup', { name: 'Swagger JSON 来源 1', exact: true }).getByRole('radio', { name: '文件', exact: true }).check()
  await service.getByLabel('上传 Swagger JSON 1', { exact: true }).setInputFiles({
    name: 'uploaded.json', mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify({
      openapi: '3.0.3', info: { title: 'Uploaded fixture', version: '1' },
      paths: { '/uploaded': { get: { tags: ['Uploaded'], responses: { 200: { description: 'OK' } } } } },
    })),
  })
  await expect(page.getByRole('status')).toContainText('已上传 uploaded.json')
  await expect(service.locator('.admin-swagger-current-file')).toContainText('uploaded.json')
  await expect(service.locator('.admin-swagger-current-file > span')).toHaveCSS('font-weight', '600')
  const sourceSwitch = service.getByRole('radiogroup', { name: 'Swagger JSON 来源 1', exact: true })
  await sourceSwitch.getByRole('radio', { name: 'URL', exact: true }).check()
  await expect(service.getByLabel('Swagger JSON 地址 1', { exact: true })).toHaveValue(baseline.spes[0].swaggerJsonUrl)
  await sourceSwitch.getByRole('radio', { name: '文件', exact: true }).check()
  await expect(service.locator('.admin-swagger-current-file')).toContainText('uploaded.json')
  await saveAdminConfig(page)
  await expect(page.getByRole('status')).toHaveText('配置已保存并生效')
  await page.goto('/')
  await expect(page.getByRole('heading', { name: '/uploaded' })).toBeVisible()
  await expect(page.locator('.workspace-service-url')).toHaveText('本地文件：uploaded.json')
  const downloadEvent = page.waitForEvent('download')
  await page.getByRole('link', { name: '下载 Swagger JSON 文件', exact: true }).click()
  const download = await downloadEvent
  expect(download.suggestedFilename()).toBe('uploaded.json')
  const stream = await download.createReadStream()
  const chunks = []
  for await (const chunk of stream) chunks.push(chunk)
  expect(JSON.parse(Buffer.concat(chunks).toString()).info.title).toBe('Uploaded fixture')
  const config = await (await request.get('/api/aggregator/config')).json()
  expect(config.spes[0].swaggerJsonUrl).toBe(baseline.spes[0].swaggerJsonUrl)
  expect(config.spes[0].swaggerJsonSource).toBe('file')
  for (const mode of ['proxy', 'direct']) {
    const serviceConfig = { ...config.spes[0], mode }
    const saved = await request.put('/api/aggregator/config', { data: { ...config, spes: [serviceConfig, ...config.spes.slice(1)] } })
    expect(saved.ok()).toBeTruthy()
    await page.reload()
    await expect(page.getByRole('heading', { name: '/uploaded' })).toBeVisible()
  }
})

test('failed and slow services do not block switching or overwrite a newer document', async ({ page }) => {
  await page.goto('/')
  await selectService(page, 'broken-api')
  await expect(page.getByRole('heading', { name: '暂无接口文档' })).toBeVisible()
  await selectService(page, 'slow-api')
  await expect(page.getByRole('status')).toContainText('加载接口文档')
  await selectService(page, 'product-api')
  await expect(page.locator('.endpoint-summary')).toHaveText('Get product item')
  await expect(page.locator('.endpoint-summary')).toHaveText('Get product item', { timeout: 2000 })
  await expect(page.locator('.service-select-trigger')).toHaveText('10040-产品服务-product-api')
})

async function checkSchemaCopies({ page, context, request: api }, mode, clipboardMode) {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  const saved = await api.put('/api/aggregator/config', { data: { ...baseline, mode } })
  expect(saved.ok()).toBeTruthy()
  await page.route(url => url.pathname.endsWith('/specs/visa-api/document') || url.pathname === '/visa/swagger.json', async route => {
    const response = await route.fetch()
    const document = await response.json()
    const operation = document.paths['/items/{id}'].get
    operation.requestBody = { content: { 'application/json': { schema: {
      type: 'object', required: ['name'], properties: {
        name: { type: 'string', description: 'Customer name', example: 'Alice' },
        items: { type: 'array', description: 'Order items', items: {
          type: 'object', properties: { count: { type: 'integer', description: 'Item quantity' } },
        } },
      },
    } } } }
    document.components.schemas.Item.properties.id.description = 'Resource identifier'
    operation.responses[204] = { description: 'No content' }
    await route.fulfill({ response, json: document })
  })
  await page.goto('/')
  await expect(page.locator('.connection-mode')).toHaveText(mode === 'direct' ? '直连模式' : '代理模式')
  const clipboard = await page.evaluateHandle(() => navigator.clipboard)
  const readClipboard = () => clipboard.evaluate(value => value.readText())
  if (clipboardMode !== 'native') {
    await page.evaluate(mode => {
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: mode === 'unavailable' ? undefined : {
          writeText: () => Promise.reject(new DOMException('Clipboard permission denied', 'NotAllowedError')),
        },
      })
    }, clipboardMode)
  }
  const headers = page.locator('.doc-panel .params-header')
  const request = headers.filter({ hasText: 'request body' })
  const response = headers.filter({ hasText: /responses\s*200/ })
  const copyJson = header => header.getByRole('button', { name: '复制 JSON（含类型和描述注释）', exact: true })
  const copyTs = header => header.getByRole('button', { name: '复制 TS 接口（含描述注释）', exact: true })
  await copyJson(request).click()
  await expect.poll(readClipboard).toContain('// string - Customer name')
  await expect(copyJson(request)).toBeFocused()
  let text = await readClipboard()
  expect(text).toContain('"name": "Alice"')
  expect(text).toContain('// integer - Item quantity')
  await expect(page.locator('.doc-panel').getByText('Customer name', { exact: true })).toBeVisible()
  await copyTs(request).click()
  await expect.poll(readClipboard).toContain('export interface RequestBody')
  text = await readClipboard()
  expect(text).toMatch(/\/\/ Customer name\r?\n  name: string;/)
  expect(text).toContain('items?: Array<{')
  await copyJson(response).click()
  await expect.poll(readClipboard).toContain('// string - Resource identifier')
  await copyTs(response).click()
  await expect.poll(readClipboard).toContain('export interface Item')
  expect(await readClipboard()).toContain('// Resource identifier')
  await copyTs(headers.filter({ hasText: 'parameters' })).click()
  await expect.poll(readClipboard).toContain('export interface RequestParameters')
  const empty = headers.filter({ hasText: /responses\s*204/ })
  await expect(copyJson(empty)).toBeDisabled()
  await expect(copyTs(empty)).toBeDisabled()
  await request.click()
  await expect(page.locator('.doc-panel').getByText('Customer name', { exact: true })).toBeHidden()
  await copyJson(request).click()
  await expect(page.locator('.doc-panel').getByText('Customer name', { exact: true })).toBeHidden()
  await expect(copyJson(request)).toHaveAttribute('title', '已复制')
  await page.setViewportSize({ width: 320, height: 844 })
  for (const button of await page.locator('.doc-panel .schema-copy-button').all()) {
    await expect(button).toBeVisible()
    const box = await button.boundingBox()
    expect(box.x).toBeGreaterThanOrEqual(0)
    expect(box.x + box.width).toBeLessThanOrEqual(320)
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBeTruthy()
  await page.screenshot({ path: 'test-results/schema-copy-mobile.png', fullPage: true })
  await clipboard.dispose()
}

for (const mode of ['proxy', 'direct']) {
  for (const clipboardMode of ['native', 'unavailable', 'denied']) {
    test(`copies annotated JSONC and TypeScript from request and response schemas without toggling sections (${mode}, ${clipboardMode})`, async ({ page, context, request }) => {
      await checkSchemaCopies({ page, context, request }, mode, clipboardMode)
    })
  }
}

test('TS copy keeps short component names for requests, nested models, responses and parameters', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  const ref = name => ({ $ref: `#/components/schemas/${name}` })
  await page.route(url => url.pathname.endsWith('/specs/visa-api/document'), async route => {
    const upstream = await route.fetch()
    const document = await upstream.json()
    const address = 'Company.Models.Address'
    const shipment = 'Company.Models.Shipment'
    const result = `Company.Result\`1[[${shipment}, Company.Models, Version=1.0.0.0, Culture=neutral]]`
    Object.assign(document.components.schemas, {
      [address]: { type: 'object', properties: { city: { type: 'string', description: 'City name' } } },
      [shipment]: { type: 'object', properties: {
        address: { ...ref(address), description: 'Destination' },
        previous: { type: 'array', items: ref(address) },
        opaque: ref('???'),
        unresolved: ref('Missing'),
      } },
      [result]: { type: 'object', properties: { data: ref(shipment) } },
      '???': { type: 'object', properties: { value: { type: 'string' } } },
    })
    const operation = document.paths['/items/{id}'].get
    operation.requestBody = { description: 'Shipment input', content: { 'application/json': { schema: ref(shipment) } } }
    operation.parameters.push({ in: 'query', name: 'address', schema: ref(address) })
    operation.responses[200].content['application/json'].schema = ref(result)
    await route.fulfill({ response: upstream, json: document })
  })
  await page.goto('/')
  const headers = page.locator('.doc-panel .params-header')
  const copyTs = header => header.getByRole('button', { name: '复制 TS 接口（含描述注释）', exact: true })
  await copyTs(headers.filter({ hasText: 'request body' })).click()
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toContain('export interface Shipment')
  let ts = await page.evaluate(() => navigator.clipboard.readText())
  expect(ts).toContain('// Shipment input')
  expect(ts).toMatch(/\/\/ Destination\r?\n  address\?: Address;/)
  expect(ts).toContain('previous?: Array<Address>;')
  expect(ts).toContain('opaque?: any;')
  expect(ts).toContain('unresolved?: any;')
  expect(ts.match(/export interface Address/g)).toHaveLength(1)
  expect(ts).toContain('// City name')
  expect(ts).not.toContain('Company')
  await copyTs(headers.filter({ hasText: /responses\s*200/ })).click()
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toContain('export interface ResultShipment')
  ts = await page.evaluate(() => navigator.clipboard.readText())
  expect(ts).toContain('data?: Shipment;')
  expect(ts.match(/export interface Address/g)).toHaveLength(1)
  expect(ts).not.toMatch(/Company|Version|Culture|Response200/)
  await copyTs(headers.filter({ hasText: 'parameters' })).click()
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toContain('export interface RequestParameters')
  ts = await page.evaluate(() => navigator.clipboard.readText())
  expect(ts).toContain('address?: Address;')
  expect(ts).toContain('export interface Address')
})

test('schema copy reports failure and restores focus when both clipboard methods fail', async ({ page }) => {
  await page.goto('/')
  const copy = page.locator('.doc-panel').getByRole('button', { name: '复制 TS 接口（含描述注释）', exact: true }).first()
  await expect(copy).toBeEnabled()
  const textareaCount = await page.locator('textarea').count()
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: undefined })
    document.execCommand = () => false
  })
  await copy.click()
  await expect(copy).toHaveAttribute('title', '复制失败，请重试')
  await expect(copy).toBeFocused()
  await expect(page.locator('textarea')).toHaveCount(textareaCount)
})

test('SSE inactivity timeout resets on heartbeats and preserves partial text on timeout', async ({ page }) => {
  await page.clock.install()
  await page.addInitScript(() => {
    const originalFetch = window.fetch
    window.fetch = (input, options) => {
      if (String(input).includes('/request?') && decodeURIComponent(String(input)).includes('/items/stream-idle')) {
        const body = new ReadableStream({
          start(controller) {
            window.pushTestHeartbeat = () => controller.enqueue(new TextEncoder().encode(': heartbeat\n\n'))
            controller.enqueue(new TextEncoder().encode('data: first\n\n'))
          },
          cancel() { window.testStreamCancelled = true },
        })
        return Promise.resolve(new Response(body, { headers: { 'Content-Type': 'text/event-stream' } }))
      }
      return originalFetch(input, options)
    }
  })
  await page.goto('/')
  await page.getByLabel('path id', { exact: true }).fill('stream-idle')
  await page.getByRole('button', { name: 'send request', exact: true }).click()
  const response = page.locator('.response-display')
  await expect(response.locator('.stream-status')).toHaveText('SSE · 接收中')
  await page.clock.fastForward(100)
  await expect(response.locator('code')).toContainText('data: first')
  await page.clock.fastForward(29000)
  await page.evaluate(() => window.pushTestHeartbeat())
  await page.clock.fastForward(100)
  await expect(response.locator('code')).toContainText(': heartbeat')
  await page.clock.fastForward(29000)
  await expect(response.locator('.stream-status')).toHaveText('SSE · 接收中')
  await page.clock.fastForward(1100)
  await expect(response.locator('.stream-status')).toHaveText('SSE · 接收失败')
  await expect(response.getByRole('alert')).toHaveText('请求超时')
  await expect(response.locator('code')).toContainText('data: first')
  await expect(response.locator('code')).toContainText(': heartbeat')
  await expect(page.getByRole('button', { name: 'send request', exact: true })).toBeEnabled()
  expect(await page.evaluate(() => window.testStreamCancelled)).toBe(true)
})

for (const mode of ['proxy', 'direct']) {
  test(`POST SSE streams update live, preserve partial responses and stop cleanly (${mode})`, async ({ page, context, request }, testInfo) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write'])
    const saved = await request.put('/api/aggregator/config', { data: {
      ...baseline, spes: baseline.spes.map(service => ({ ...service, mode })),
    } })
    expect(saved.ok()).toBeTruthy()
    await page.route(url => url.pathname.endsWith('/specs/visa-api/document') || url.pathname === '/visa/swagger.json', async route => {
      const response = await route.fetch()
      const document = await response.json()
      for (const name of ['finite', 'live', 'fail', 'burst']) {
        document.paths[`/events/${name}`] = { post: {
          tags: ['Streams'], summary: `SSE ${name}`,
          requestBody: { required: true, content: { 'application/json': { schema: {
            type: 'object', properties: { prompt: { type: 'string', example: '识别行程' } },
          } } } },
          responses: { 200: { description: 'Event stream', content: { 'text/event-stream': { schema: { type: 'string' } } } } },
        } }
      }
      await route.fulfill({ response, json: document })
    })
    const errors = []
    page.on('pageerror', error => errors.push(error.message))
    await page.goto('/?service=visa-api&endpoint=POST+%2Fevents%2Ffinite')
    await page.getByRole('button', { name: '服务设置', exact: true }).click()
    await page.getByLabel('Bearer Token', { exact: true }).fill('stream-token')
    await page.getByRole('button', { name: '保存', exact: true }).click()
    const response = page.locator('.response-display')
    const code = response.locator('code')
    const send = page.getByRole('button', { name: 'send request', exact: true })
    const stop = page.getByRole('button', { name: '停止请求', exact: true })
    const records = async () => (await request.get(`${baseline.spes[0].apiBaseUrls.dev}/__event-requests`)).json()
    await send.click()
    await expect(response.getByRole('status')).toHaveText('SSE · 接收中')
    await expect(code).toContainText('data: 你好 🌍')
    await expect(stop).toBeVisible()
    await expect(page.getByRole('button', { name: 'sending...', exact: true })).toBeDisabled()
    await response.getByRole('button', { name: '展开完整响应', exact: true }).click()
    await expect(page.getByRole('dialog', { name: '完整响应内容', exact: true }).locator('code')).toContainText('data: 你好 🌍')
    await page.keyboard.press('Escape')
    await expect(response.getByRole('status')).toHaveText('SSE · 已结束')
    await expect(code).toContainText('data: [DONE]')
    await expect(send).toBeEnabled()
    await expect(stop).toHaveCount(0)
    expect((await records()).at(-1)).toMatchObject({
      method: 'POST', authorization: 'Bearer stream-token', accept: 'text/event-stream',
    })
    expect(JSON.parse((await records()).at(-1).body)).toEqual({ prompt: '识别行程' })
    const text = await code.textContent()
    await response.getByRole('button', { name: '复制响应', exact: true }).click()
    await expect.poll(() => page.evaluate(async () => (await navigator.clipboard.readText()).replace(/\r\n/g, '\n'))).toBe(text)
    const downloadEvent = page.waitForEvent('download')
    await response.getByRole('button', { name: '下载完整响应', exact: true }).click()
    const download = await downloadEvent
    expect(download.suggestedFilename()).toBe('response.txt')
    const downloaded = []
    for await (const chunk of await download.createReadStream()) downloaded.push(chunk)
    expect(Buffer.concat(downloaded).toString()).toBe(text)
    await page.getByRole('button', { name: /POST.*\/events\/live/ }).click()
    await send.click()
    await expect(code).toContainText('data: chunk 1')
    const firstId = (await records()).at(-1).id
    await page.getByRole('button', { name: '切换主题', exact: true }).click()
    await response.scrollIntoViewIfNeeded()
    await page.screenshot({ path: testInfo.outputPath(`sse-${mode}.png`), fullPage: true })
    if (mode === 'direct') {
      await page.setViewportSize({ width: 390, height: 844 })
      await response.scrollIntoViewIfNeeded()
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
      await expect(stop).toBeVisible()
      await page.screenshot({ path: testInfo.outputPath('sse-mobile.png'), fullPage: true })
      await page.setViewportSize({ width: 1440, height: 960 })
    }
    await stop.click()
    await expect(response.getByRole('status')).toHaveText('SSE · 已停止')
    await expect(code).toContainText('data: 你好 🌍')
    await expect(code).toContainText('data: chunk 1')
    await expect.poll(async () => (await records()).find(record => record.id === firstId).closed).toBe(true)
    await send.click()
    await expect(response.getByRole('status')).toHaveText('SSE · 接收中')
    await expect(code).toContainText('data: 你好 🌍')
    await page.getByRole('button', { name: /GET.*\/items\/\{id\}/ }).click()
    await page.getByLabel('path id', { exact: true }).fill('normal')
    await send.click()
    await expect(code).toContainText('"url": "/items/normal"')
    await expect(response.locator('.stream-status')).toHaveCount(0)
    await expect.poll(async () => (await records()).filter(record => record.url === '/events/live').every(record => record.closed)).toBe(true)
    await page.getByRole('button', { name: /POST.*\/events\/fail/ }).click()
    await send.click()
    await expect(response.getByRole('status')).toHaveText('SSE · 接收失败')
    await expect(response.getByRole('alert')).toBeVisible()
    await expect(code).toContainText('data: 你好 🌍')
    await expect(send).toBeEnabled()
    await page.getByRole('button', { name: /POST.*\/events\/burst/ }).click()
    await send.click()
    await expect(response.locator('.stream-status')).toHaveText('SSE · 已结束')
    await expect(code).toContainText('data: [DONE]')
    expect((await code.textContent()).length).toBeLessThanOrEqual(32 * 1024)
    await expect(response.locator('.response-preview-notice')).toContainText('仅预览最新响应')
    await response.getByRole('button', { name: '展开完整响应', exact: true }).click()
    const full = page.getByRole('dialog', { name: '完整响应内容', exact: true }).locator('code')
    await expect(full).toContainText('data: 你好 🌍')
    await expect(full).toContainText('id: 1999')
    expect((await full.textContent()).length).toBeGreaterThan(100000)
    expect(errors).toEqual([])
  })

  test(`large JSON responses keep the workspace interactive and preserve full copy and download (${mode})`, async ({ page, context, request }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write'])
    const saved = await request.put('/api/aggregator/config', { data: { ...baseline, mode } })
    expect(saved.ok()).toBeTruthy()
    const path = '/TeamTravelVisaApi/StaticFile/area.json'
    const payload = JSON.stringify(Array.from({ length: 3221 }, (_, id) => ({
      id, name: `Area ${id}`, description: 'Regional information '.repeat(12), children: [],
    })))
    expect(payload.length).toBeGreaterThan(740000)
    let body = payload
    let contentType = 'application/json'
    await page.route(url => url.pathname.endsWith('/specs/visa-api/document') || url.pathname === '/visa/swagger.json', async route => {
      const upstream = await route.fetch()
      const document = await upstream.json()
      document.paths[path] = { get: {
        tags: ['Items'], summary: 'Area data',
        responses: { 200: { description: 'OK', content: { 'application/json': { schema: { type: 'array', items: { type: 'object' } } } } } },
      } }
      await route.fulfill({ response: upstream, json: document })
    })
    await page.route(url => url.pathname.endsWith('/request') || url.pathname === path, route =>
      route.fulfill({ status: 200, contentType, body }))
    await page.goto(`/?service=visa-api&endpoint=${encodeURIComponent(`GET ${path}`)}`)
    const response = page.locator('.response-display')
    const code = response.locator('code')
    const send = page.getByRole('button', { name: 'send request', exact: true })
    await send.click()
    await expect(response.getByRole('status')).toContainText('仅预览部分响应')
    await expect(send).toBeEnabled()
    const rendering = await code.evaluate(element => ({
      length: element.textContent.length, nodes: element.querySelectorAll('*').length, highlighted: element.hasAttribute('data-highlighted'),
    }))
    expect(rendering.length).toBeLessThanOrEqual(32 * 1024)
    expect(rendering.nodes).toBe(0)
    expect(rendering.highlighted).toBe(false)
    await page.getByRole('button', { name: '切换主题', exact: true }).click()
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
    await page.getByRole('button', { name: '收起测试面板', exact: true }).click()
    await expect(response).toBeHidden()
    await page.getByRole('button', { name: '展开测试面板', exact: true }).click()
    await response.getByRole('button', { name: '复制响应', exact: true }).click()
    await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(payload)
    const downloadEvent = page.waitForEvent('download')
    await response.getByRole('button', { name: '下载完整响应' }).click()
    const download = await downloadEvent
    expect(download.suggestedFilename()).toBe('response.json')
    const stream = await download.createReadStream()
    const chunks = []
    for await (const chunk of stream) chunks.push(chunk)
    expect(Buffer.concat(chunks).toString()).toBe(payload)
    await page.screenshot({ path: `test-results/large-response-${mode}.png`, fullPage: true })

    body = '{"updated":true}'
    await send.click()
    await expect(code).toHaveText('{\n  "updated": true\n}')
    await expect(code).toHaveAttribute('data-highlighted', 'yes')
    await expect(response.getByRole('status')).toHaveCount(0)
    await expect(response.getByRole('button', { name: '下载完整响应' })).toHaveCount(0)
    contentType = 'text/plain'
    body = '<html>literal response</html>'
    await send.click()
    await expect(code).toHaveText(body)
    await expect(code.locator('html')).toHaveCount(0)
    await expect(code).not.toHaveAttribute('data-highlighted', 'yes')
    body = ''
    await send.click()
    await expect(code).toBeEmpty()
    await expect(send).toBeEnabled()
  })
}

test('restores current request defaults, JSON body and cache without changing other endpoints or tokens', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  const service = baseline.spes[0]
  const scope = `${service.id}:${service.swaggerJsonUrl}`
  await page.addInitScript(({ scope }) => {
    localStorage.setItem('aggregator.tokens', JSON.stringify({ [scope]: 'saved-token' }))
    localStorage.setItem(`aggregator.params:${scope}:GET:/items/{id}`, JSON.stringify({ paramValues: { path_id: 'other-endpoint' } }))
  }, { scope })
  await page.route(/\/document\?/, async route => {
    const response = await route.fetch()
    const document = await response.json()
    document.paths['/defaults/{id}'] = { post: {
      tags: ['Items'], summary: 'Request defaults', parameters: [
        { in: 'path', name: 'id', required: true, schema: { type: 'string', default: 'default-id' } },
        { in: 'query', name: 'q', schema: { type: 'string', default: 'default-query' } },
        { in: 'query', name: 'filter', schema: { type: 'object', properties: { limit: { type: 'integer', default: 0 } } } },
        { in: 'header', name: 'X-Tenant', schema: { type: 'string' } },
      ],
      requestBody: { required: true, content: { 'application/json': { schema: {
        type: 'object', properties: { name: { type: 'string', example: 'default-name' }, active: { type: 'boolean', default: false } },
      } } } }, responses: { 200: { description: 'OK' } },
    } }
    await route.fulfill({ response, json: document })
  })
  await page.goto(`/?service=visa-api&endpoint=${encodeURIComponent('POST /defaults/{id}')}`)
  const id = page.getByLabel('path id', { exact: true })
  const query = page.getByLabel('query q', { exact: true })
  const limit = page.getByLabel('query filter.limit', { exact: true })
  const tenant = page.getByLabel('header X-Tenant', { exact: true })
  const body = page.getByLabel('JSON request body', { exact: true })
  const defaultBody = JSON.stringify({ name: 'default-name', active: false }, null, 2)
  await expect(id).toHaveValue('default-id')
  await expect(query).toHaveValue('default-query')
  await expect(limit).toHaveValue('0')
  await expect(body).toHaveValue(defaultBody)
  const bodyWrapper = page.locator('.body-input-wrapper')
  await bodyWrapper.scrollIntoViewIfNeeded()
  const initialBodyBox = await bodyWrapper.boundingBox()
  await page.mouse.move(initialBodyBox.x + initialBodyBox.width - 4, initialBodyBox.y + initialBodyBox.height - 4)
  await page.mouse.down()
  await page.mouse.move(initialBodyBox.x + initialBodyBox.width - 4, initialBodyBox.y + initialBodyBox.height + 76, { steps: 8 })
  await page.mouse.up()
  const resizedBodyHeight = await bodyWrapper.evaluate(element => Math.round(element.getBoundingClientRect().height))
  expect(resizedBodyHeight).toBeGreaterThan(initialBodyBox.height + 60)
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('aggregator.bodyInputHeight')))).toBe(resizedBodyHeight)
  await page.reload()
  await expect(page.getByLabel('JSON request body', { exact: true })).toHaveValue(defaultBody)
  await expect.poll(() => page.locator('.body-input-wrapper').evaluate(element => Math.round(element.getBoundingClientRect().height))).toBe(resizedBodyHeight)
  const copyCodeButton = page.getByRole('button', { name: '复制代码', exact: true })
  await expect(copyCodeButton).toHaveText('')
  await expect(copyCodeButton).toHaveCSS('width', '20px')
  await copyCodeButton.click()
  await expect(copyCodeButton).toHaveAttribute('title', '已复制')
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toContain('curl -X POST')
  const resetButton = page.locator('.body-input-section > .section-header').getByRole('button', { name: '还原默认', exact: true })
  await expect(resetButton).toBeVisible()
  await expect(resetButton).toHaveText('')
  await expect(resetButton).toHaveCSS('width', '20px')
  const copyBodyButton = page.locator('.body-input-section > .section-header').getByRole('button', { name: '复制请求体', exact: true })
  await expect(copyBodyButton).toHaveText('')
  await expect(copyBodyButton).toHaveCSS('width', '20px')
  await copyBodyButton.click()
  await expect.poll(async () => (await page.evaluate(() => navigator.clipboard.readText())).replace(/\r\n/g, '\n')).toBe(defaultBody)
  await id.fill('')
  await query.fill('changed')
  await limit.fill('12')
  await tenant.fill('changed-tenant')
  await body.fill('{invalid')
  await copyBodyButton.click()
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe('{invalid')
  await page.getByRole('button', { name: '复制请求参数', exact: true }).click()
  await expect.poll(async () => JSON.parse(await page.evaluate(() => navigator.clipboard.readText()))).toEqual({
    path: { id: '' }, query: { q: 'changed', 'filter.limit': '12' }, header: { 'X-Tenant': 'changed-tenant' },
  })
  await page.getByRole('button', { name: 'send request', exact: true }).click()
  await expect(page.locator('.validation-error')).toBeVisible()
  await page.getByRole('button', { name: '还原默认', exact: true }).click()
  await expect(id).toHaveValue('default-id')
  await expect(query).toHaveValue('default-query')
  await expect(limit).toHaveValue('0')
  await expect(tenant).toHaveValue('')
  await expect(body).toHaveValue(defaultBody)
  await expect(page.locator('.validation-error')).toHaveCount(0)
  await expect(page.locator('.code-box')).toContainText('default-query')
  await expect.poll(() => page.evaluate(scope => JSON.parse(localStorage.getItem(`aggregator.params:${scope}:POST:/defaults/{id}`))?.requestBody, scope)).toBe(defaultBody)
  await page.getByRole('button', { name: /GET.*\/items/ }).click()
  await expect(id).toHaveValue('other-endpoint')
  await page.getByRole('button', { name: /POST.*\/defaults/ }).click()
  await expect(id).toHaveValue('default-id')
  await page.reload()
  await expect(body).toHaveValue(defaultBody)
  await expect(query).toHaveValue('default-query')
  await expect.poll(() => page.evaluate(scope => JSON.parse(localStorage.getItem('aggregator.tokens'))[scope], scope)).toBe('saved-token')
})

test('restoring request defaults clears uploaded files and form values', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  await page.goto(`/?service=visa-api&endpoint=${encodeURIComponent('POST /upload')}`)
  await page.getByRole('button', { name: 'send request', exact: true }).click()
  await expect(page.locator('.validation-error')).toBeVisible()
  const file = page.getByLabel('body file', { exact: true })
  await file.setInputFiles({ name: 'test.txt', mimeType: 'text/plain', buffer: Buffer.from('upload payload') })
  await page.getByLabel('body note', { exact: true }).fill('changed note')
  await page.getByRole('button', { name: '复制请求体', exact: true }).click()
  await expect.poll(async () => JSON.parse(await page.evaluate(() => navigator.clipboard.readText()))).toEqual({ file: 'test.txt', note: 'changed note' })
  await page.getByRole('button', { name: '还原默认', exact: true }).click()
  await expect.poll(() => file.evaluate(input => input.files.length)).toBe(0)
  await expect(page.getByLabel('body note', { exact: true })).toHaveValue('')
  await expect(page.locator('.validation-error')).toHaveCount(0)
  await page.reload()
  await expect(page.getByLabel('body note', { exact: true })).toHaveValue('')
  await page.getByRole('button', { name: 'send request', exact: true }).click()
  await expect(page.locator('.validation-error')).toContainText('file 是必填项')
})

test('uploads files and exports only HTTP operations', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: /POST.*\/upload/ }).click()
  await page.getByRole('button', { name: 'send request', exact: true }).click()
  await expect(page.locator('.validation-error')).toContainText('file 是必填项')
  await page.getByLabel('body file', { exact: true }).setInputFiles({ name: 'test.txt', mimeType: 'text/plain', buffer: Buffer.from('upload payload') })
  await page.getByRole('button', { name: 'send request', exact: true }).click()
  await expect(page.locator('.response-display')).toContainText('upload payload')
  await page.getByRole('button', { name: '导出文档', exact: true }).click()
  await expect(page.locator('.export-selected-item')).toHaveCount(2)
  const downloadEvent = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Export JSON', exact: true }).click()
  const download = await downloadEvent
  const stream = await download.createReadStream()
  const chunks = []
  for await (const chunk of stream) chunks.push(chunk)
  const data = JSON.parse(Buffer.concat(chunks).toString())
  expect(Object.keys(data.paths)).toEqual(['/items/{id}', '/upload'])
  expect(data.paths['/items/{id}'].summary).toBeUndefined()
})

test('desktop and mobile layouts fit their viewport with working mobile navigation', async ({ page }) => {
  await page.goto('/')
  await expect(page.locator('.code-box')).toBeVisible()
  const headingLayout = async () => page.locator('.endpoint-header').evaluate(header => {
    const method = header.querySelector('.method-badge').getBoundingClientRect()
    const path = header.querySelector('.endpoint-path').getBoundingClientRect()
    const summary = header.querySelector('.endpoint-summary').getBoundingClientRect()
    return { methodY: method.y, pathY: path.y, pathBottom: path.bottom, pathX: path.x, summaryX: summary.x, summaryY: summary.y }
  })
  let heading = await headingLayout()
  expect(Math.abs(heading.methodY - heading.pathY)).toBeLessThanOrEqual(2)
  expect(heading.summaryX).toBe(heading.pathX)
  expect(heading.summaryY).toBeGreaterThan(heading.pathBottom)
  await page.screenshot({ path: 'test-results/desktop-workspace.png', fullPage: true })
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBeTruthy()
  await page.setViewportSize({ width: 390, height: 844 })
  heading = await headingLayout()
  expect(heading.summaryX).toBe(heading.pathX)
  expect(heading.summaryY).toBeGreaterThan(heading.pathBottom)
  await expect(page.getByRole('button', { name: '服务与接口', exact: true })).toBeVisible()
  await page.locator('.workspace-service').getByRole('button', { name: '收起测试面板' }).click()
  await expect(page.locator('.try-panel .code-box')).toBeHidden()
  await expect(page.locator('.try-panel')).toBeHidden()
  await page.locator('.workspace-service').getByRole('button', { name: '展开测试面板' }).click()
  await page.getByRole('button', { name: '服务与接口', exact: true }).click()
  await selectService(page, 'product-api')
  await page.getByRole('button', { name: /GET.*\/items/ }).click()
  await expect(page.locator('.sidebar')).not.toBeVisible()
  await page.screenshot({ path: 'test-results/mobile-workspace.png', fullPage: true })
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBeTruthy()
  await page.goto('/admin')
  await expect(page.locator('.admin-service-card-title code').first()).toHaveText('visa-api')
  await page.screenshot({ path: 'test-results/mobile-admin.png', fullPage: true })
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBeTruthy()
})

for (const clipboardMode of ['native', 'unavailable']) {
  test(`copies complete service addresses with compact buttons across themes and widths (${clipboardMode})`, async ({ page, context, request }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write'])
    const longValue = 'long-address-segment'.repeat(12)
    const service = {
      ...baseline.spes[0],
      apiBaseUrls: { ...baseline.spes[0].apiBaseUrls, dev: `${baseline.spes[0].apiBaseUrls.dev}/gateway/${longValue}` },
      swaggerJsonUrl: `${baseline.spes[0].swaggerJsonUrl}?revision=${longValue}`,
    }
    const saved = await request.put('/api/aggregator/config', { data: { ...baseline, spes: [service, ...baseline.spes.slice(1)] } })
    expect(saved.ok()).toBeTruthy()
    await page.goto('/')
    await expect(page.getByRole('heading', { name: '/items/{id}' })).toBeVisible()
    const clipboard = await page.evaluateHandle(() => navigator.clipboard)
    const readClipboard = () => clipboard.evaluate(value => value.readText())
    if (clipboardMode === 'unavailable') {
      await page.evaluate(() => Object.defineProperty(navigator, 'clipboard', { configurable: true, value: undefined }))
    }
    const addresses = [
      ['复制接口请求地址', service.apiBaseUrls.dev],
      ['复制 Swagger JSON 地址', service.swaggerJsonUrl],
    ]
    await expect(page.locator('.workspace-service-name')).toHaveCount(0)
    await expect(page.locator('.workspace-service-addresses')).toHaveCSS('flex-direction', 'column')
    for (const address of await page.locator('.workspace-service-address').all()) {
      await expect(address.locator('.copy-button')).toBeVisible()
    }
    for (const theme of ['light', 'dark']) {
      if (theme === 'dark') await page.getByRole('button', { name: '切换主题', exact: true }).click()
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme)
      for (const width of [1440, 320]) {
        await page.setViewportSize({ width, height: 844 })
        await expect(page.getByLabel('API 环境', { exact: true })).toHaveCount(0)
        const apiCopy = await page.getByRole('button', { name: '复制接口请求地址', exact: true }).boundingBox()
        const swaggerCopy = await page.getByRole('button', { name: '复制 Swagger JSON 地址', exact: true }).boundingBox()
        expect(Math.abs(apiCopy.x - swaggerCopy.x)).toBeLessThan(1)
        for (const [label, value] of addresses) {
          const button = page.getByRole('button', { name: label, exact: true })
          await expect(button).toBeInViewport({ ratio: 1 })
          await expect(button).toHaveCSS('width', '16px')
          await expect(button).toHaveCSS('height', '16px')
          await button.click()
          await expect.poll(readClipboard).toBe(value)
          await expect(button).toHaveAttribute('title', '已复制')
        }
        expect(await page.locator('.workspace-service').evaluate(element => element.scrollWidth <= element.clientWidth)).toBeTruthy()
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBeTruthy()
        await page.screenshot({ path: `test-results/address-copy-${clipboardMode}-${theme}-${width}.png`, fullPage: true })
      }
    }
    await page.getByRole('button', { name: '复制接口路径', exact: true }).click()
    await expect.poll(readClipboard).toBe('/items/{id}')
    await page.getByRole('button', { name: '复制接口摘要', exact: true }).click()
    await expect.poll(readClipboard).toBe('Get visa item')
    await page.setViewportSize({ width: 1440, height: 844 })
    await selectService(page, 'product-api')
    await expect(page.locator('.endpoint-summary')).toHaveText('Get product item')
    await page.getByRole('button', { name: '复制接口请求地址', exact: true }).click()
    await expect.poll(readClipboard).toBe(baseline.spes[1].apiBaseUrls.dev)
    await page.getByRole('button', { name: '复制 Swagger JSON 地址', exact: true }).click()
    await expect.poll(readClipboard).toBe(baseline.spes[1].swaggerJsonUrl)
    await clipboard.dispose()
  })
}

test('workspace groups service actions and keeps sidebar metadata on one line at narrow widths', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('heading', { name: '/items/{id}' })).toBeVisible()
  const service = page.locator('.workspace-service')
  for (const name of ['刷新文档', '切换主题', '导出文档', '服务设置', '收起测试面板']) {
    await expect(service.getByRole('button', { name, exact: true })).toBeVisible()
    await expect(page.getByRole('button', { name, exact: true })).toHaveCount(1)
  }
  await expect(service.getByRole('link', { name: '配置管理', exact: true })).toHaveAttribute('href', '/admin')
  await expect(service.locator('.connection-mode')).toHaveText('代理模式')
  await expect(service.locator('.connection-engine')).toHaveCount(0)
  await expect(page.locator('.sidebar-footer, .content-toolbar, .try-panel-toggle')).toHaveCount(0)
  await service.getByRole('button', { name: '切换主题', exact: true }).click()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  await service.getByRole('button', { name: '服务设置', exact: true }).click()
  await expect(page.getByRole('dialog', { name: '服务设置', exact: true })).toBeVisible()
  await page.getByRole('button', { name: '关闭设置' }).click()
  await service.getByRole('button', { name: '导出文档', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Export API', exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Close', exact: true }).click()
  await page.getByRole('button', { name: 'java', exact: true }).click()
  const docWidth = (await page.locator('.doc-panel').boundingBox()).width
  await service.getByRole('button', { name: '收起测试面板' }).click()
  await expect(page.locator('.try-panel')).toBeHidden()
  expect((await page.locator('.doc-panel').boundingBox()).width).toBeGreaterThan(docWidth)
  await expect(service.getByRole('button', { name: '展开测试面板' })).toHaveAttribute('aria-expanded', 'false')
  await service.getByRole('button', { name: '展开测试面板' }).click()
  await expect(page.getByRole('button', { name: 'java', exact: true })).toHaveClass(/active/)

  for (const width of [260, 340, 600]) {
    await page.evaluate(value => localStorage.setItem('aggregator.sidebarWidth', String(value)), width)
    await page.reload()
    await expect(page.getByRole('heading', { name: '/items/{id}' })).toBeVisible()
    const layout = await page.evaluate(() => {
      const singleRow = elements => {
        const centers = elements.map(element => {
          const box = element.getBoundingClientRect()
          return box.y + box.height / 2
        })
        return Math.max(...centers) - Math.min(...centers) < 2
      }
      const info = document.querySelector('.service-information')
      return {
        infoSingleRow: singleRow([...info.children]),
        infoFits: info.scrollWidth <= info.clientWidth,
        groupsSingleRow: [...document.querySelectorAll('.nav-group-heading')].every(heading => singleRow([...heading.children])),
      }
    })
    expect(layout).toEqual({ infoSingleRow: true, infoFits: true, groupsSingleRow: true })
  }
  await page.getByRole('button', { name: '全部收起' }).click()
  await expect(page.locator('.nav-item')).toHaveCount(0)
  await expect(page.locator('.tag-description').first()).toBeVisible()
  await expect(page.locator('.tag-description').first()).toHaveAttribute('title', 'Operations for item resources.')
  await page.screenshot({ path: 'test-results/workspace-light-toolbar.png', fullPage: true })
  for (const width of [1024, 800, 390, 320]) {
    await page.setViewportSize({ width, height: 740 })
    for (const button of await service.locator('.workspace-service-actions > *').all()) {
      await expect(button).toBeInViewport({ ratio: 1 })
    }
    expect(await service.evaluate(element => element.scrollWidth <= element.clientWidth)).toBeTruthy()
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBeTruthy()
  }
  await page.screenshot({ path: 'test-results/workspace-mobile-toolbar.png', fullPage: true })
})

test('admin cookie sessions survive refresh, revoke logout and keep credentials out of browser storage', async ({ page, request, context }) => {
  const adminUrl = 'http://127.0.0.1:4179'
  expect((await request.get(`${adminUrl}/api/aggregator/admin/config`)).status()).toBe(401)
  const publicConfig = await (await request.get(`${adminUrl}/api/aggregator/config`)).json()
  expect(publicConfig).not.toHaveProperty('adminToken')
  expect(publicConfig).not.toHaveProperty('adminAccount')
  await page.goto(`${adminUrl}/admin`)
  await expect(page.getByRole('heading', { name: '管理登录' })).toBeVisible()
  await expect(page.getByLabel('服务 ID 1', { exact: true })).toHaveCount(0)
  await page.setViewportSize({ width: 390, height: 844 })
  await page.screenshot({ path: 'test-results/mobile-admin-login.png', fullPage: true })
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBeTruthy()
  await page.getByLabel('管理账号', { exact: true }).fill('管理员12345')
  await page.getByLabel('管理口令', { exact: true }).fill('wrong-token')
  await page.getByRole('button', { name: '登录', exact: true }).click()
  await expect(page.getByRole('alert')).toContainText('管理账号或口令不正确')
  await page.getByLabel('管理账号', { exact: true }).fill('wrong-account')
  await page.getByLabel('管理口令', { exact: true }).fill('browser-admin-secret')
  await page.getByRole('button', { name: '登录', exact: true }).click()
  await expect(page.getByRole('alert')).toContainText('管理账号或口令不正确')
  await page.getByLabel('管理账号', { exact: true }).fill('管理员12345')
  await page.getByLabel('管理口令', { exact: true }).fill('browser-admin-secret')
  await page.getByRole('button', { name: '登录', exact: true }).click()
  await expect(page.getByRole('heading', { name: '配置管理' })).toBeVisible()
  const cookie = (await context.cookies()).find(cookie => cookie.name === 'nikita_admin_session')
  expect(cookie).toMatchObject({ httpOnly: true, sameSite: 'Strict', path: '/api/aggregator' })
  expect(cookie.value).not.toContain('browser-admin-secret')
  expect(cookie.value).not.toContain('管理员12345')
  const adminReads = []
  page.on('request', request => {
    if (new URL(request.url()).pathname === '/api/aggregator/admin/config') adminReads.push(request.headers())
  })
  await page.reload()
  await expect(page.getByRole('heading', { name: '配置管理' })).toBeVisible()
  expect(adminReads.length).toBeGreaterThan(0)
  expect(adminReads.every(headers => !headers.authorization)).toBeTruthy()
  await expect(page.locator('.admin-saved-time')).toContainText('最近保存：')
  await openServiceEditor(page)
  await page.getByLabel('显示名称 1', { exact: true }).fill('Authenticated update')
  await saveAdminConfig(page)
  await expect(page.getByRole('status')).toHaveText('配置已保存并生效')
  await page.getByRole('button', { name: '重新加载', exact: true }).click()
  await openServiceEditor(page)
  await expect(page.getByLabel('显示名称 1', { exact: true })).toHaveValue('Authenticated update')
  await confirmServiceEditor(page)
  await page.getByRole('tab', { name: 'JSON', exact: true }).click()
  await expect(page.getByLabel('JSON 配置')).not.toHaveValue(/browser-admin-secret/)
  await expect(page.getByLabel('JSON 配置')).not.toHaveValue(/adminAccount/)
  expect(await page.evaluate(() => JSON.stringify({ ...localStorage, ...sessionStorage }))).not.toContain('browser-admin-secret')
  expect(await page.evaluate(() => JSON.stringify({ ...localStorage, ...sessionStorage }))).not.toContain('管理员12345')
  await page.setViewportSize({ width: 1440, height: 960 })
  await page.screenshot({ path: 'test-results/desktop-admin-authenticated.png', fullPage: true })
  await page.getByRole('button', { name: '退出登录', exact: true }).click()
  await expect(page.getByRole('heading', { name: '管理登录' })).toBeVisible()
  expect((await context.cookies()).find(cookie => cookie.name === 'nikita_admin_session')).toBeUndefined()
  expect((await request.get(`${adminUrl}/api/aggregator/admin/config`, { headers: { Cookie: `${cookie.name}=${cookie.value}` } })).status()).toBe(401)
  await page.reload()
  await expect(page.getByRole('heading', { name: '管理登录' })).toBeVisible()
  await expect(page.getByLabel('管理账号', { exact: true })).toHaveValue('')
  await page.getByLabel('管理账号', { exact: true }).fill('管理员12345')
  await page.getByLabel('管理口令', { exact: true }).fill('browser-admin-secret')
  await page.getByRole('button', { name: '登录', exact: true }).click()
  await expect(page.getByRole('heading', { name: '配置管理' })).toBeVisible()
  await page.reload()
  await expect(page.getByRole('heading', { name: '配置管理' })).toBeVisible()
})
