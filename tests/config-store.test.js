import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, writeFile, stat, readdir, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { ConfigStore } from '../server/config-store.js'
import { DEFAULT_STYLE_CONFIG, normalizeConfig } from '../shared/config.js'

const settings = { mode: 'direct', proxyTimeoutMs: 15000, isShowLogo: false, logoText: 'Swagger Aggregator', enableTryPanel: false, sidebarMaxWidth: '600px', logDirectory: './logs', logRetentionDays: 7, styles: DEFAULT_STYLE_CONFIG, spes: [{ id: 'one', name: 'One', apiBaseUrl: 'http://localhost:8080', swaggerJsonUrl: 'http://localhost:8080/swagger.json' }] }

async function fixture(t, options) {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'swagger-config-'))
  t.after(() => rm(directory, { recursive: true, force: true }))
  const file = path.join(directory, 'nested', 'swagger-config.json')
  const store = new ConfigStore(file, options)
  await store.initialize()
  return { directory, file, store }
}

test('creates missing directories and default config, preserves existing config on restart', async t => {
  const { store, file } = await fixture(t)
  assert.equal((await store.get()).spes.length, 2)
  assert.equal((await store.get()).isShowLogo, false)
  assert.equal(JSON.parse(await readFile(file, 'utf8')).enableTryPanel, false)
  assert.equal((await store.get()).sidebarMaxWidth, '900px')
  assert.equal((await store.get()).logDirectory, './logs')
  assert.equal((await store.get()).logRetentionDays, 7)
  assert.equal(JSON.parse(await readFile(file, 'utf8')).proxyTimeoutMs, 15000)
  assert.deepEqual((await store.get()).styles, normalizeConfig({ spes: [] }).styles)
  assert.equal((await store.get()).styles.path.description, '侧边栏接口列表中显示的 HTTP 路径。')
  const { adminAccount, adminToken } = await store.get()
  assert.match(adminAccount, /^admin\d{5}$/)
  assert.match(adminToken, /^[A-Za-z0-9_-]{16}$/)
  const other = new ConfigStore(path.join(path.dirname(file), 'other-config.json'))
  assert.notEqual((await other.initialize()).adminToken, adminToken)
  await store.save(settings)
  const restarted = new ConfigStore(file)
  assert.deepEqual(await restarted.initialize(), { ...settings, adminAccount, adminToken })
})

test('persists validated changes and reads external file edits without restarting', async t => {
  const { store, file } = await fixture(t)
  const { adminAccount, adminToken } = await store.get()
  await store.save(settings)
  assert.deepEqual(JSON.parse(await readFile(file, 'utf8')), { ...settings, adminAccount, adminToken })
  await writeFile(file, JSON.stringify({ mode: 'proxy', spes: [] }))
  assert.deepEqual(await store.get(), normalizeConfig({ mode: 'proxy', spes: [] }))
})

test('reports generated credentials after creation without repeating them on saves or restarts', async t => {
  const generated = []
  const options = { onCredentialsGenerated: credentials => generated.push(credentials) }
  const { store, file } = await fixture(t, options)
  const persisted = JSON.parse(await readFile(file, 'utf8'))
  assert.deepEqual(generated, [{ adminAccount: persisted.adminAccount, adminToken: persisted.adminToken }])
  await store.save(settings)
  await store.initialize()
  await new ConfigStore(file, options).initialize()
  assert.equal(generated.length, 1)
})

test('reports only the new account when migrating existing credentials and reports nothing on failure', async t => {
  const { file } = await fixture(t)
  const generated = []
  const options = { onCredentialsGenerated: credentials => generated.push(credentials) }
  await writeFile(file, JSON.stringify({ ...settings, adminToken: 'existing-secret' }))
  const migrated = await new ConfigStore(file, options).initialize()
  assert.deepEqual(generated, [{ adminAccount: migrated.adminAccount }])
  assert.equal(migrated.adminToken, 'existing-secret')
  await new ConfigStore(file, options).initialize()
  assert.equal(generated.length, 1)
  await writeFile(file, JSON.stringify({ ...settings, adminToken: 123 }))
  await assert.rejects(new ConfigStore(file, options).initialize(), /adminToken/)
  assert.equal(generated.length, 1)
})

test('rejects invalid modes, duplicate ids and unsafe URLs without replacing config', async t => {
  const { store } = await fixture(t)
  const original = await store.get()
  for (const invalid of [
    { ...settings, mode: 'invalid' },
    { ...settings, isShowLogo: 'false' },
    ...['', ' ', null, 1, false, {}, 'line\nbreak', 'x'.repeat(101)].map(logoText => ({ ...settings, logoText })),
    ...['false', 'true', 0, 1, null, {}].map(enableTryPanel => ({ ...settings, enableTryPanel })),
    ...[0, -1, 1.5, '15000', null, 2147483648, Infinity, NaN, true].map(proxyTimeoutMs => ({ ...settings, proxyTimeoutMs })),
    ...['', 1, null, '../logs\ninvalid'].map(logDirectory => ({ ...settings, logDirectory })),
    ...[0, -1, 7.5, '7', 3651, null].map(logRetentionDays => ({ ...settings, logRetentionDays })),
    ...[259, 0, -1, 600.5, Infinity, NaN, true, {}, '600', 'auto', '50%', '600.5px'].map(sidebarMaxWidth => ({ ...settings, sidebarMaxWidth })),
    { ...settings, spes: [settings.spes[0], settings.spes[0]] },
    { ...settings, spes: [{ ...settings.spes[0], id: '../path' }] },
    ...['', '/api', '//example.com', 'file:///etc/passwd', 'http://user:secret@example.com', 'http://example.com?key=1', 'https://example.com#fragment'].map(apiBaseUrl => ({
      ...settings, spes: [{ ...settings.spes[0], apiBaseUrl }],
    })),
    { ...settings, spes: [{ id: 'one', url: 'http://example.com/swagger.json' }] },
    ...['', '/swagger.json', '//other.test/swagger.json', '../swagger.json', 'file:///swagger.json', 'ftp://example.com/swagger.json', 'https://user:secret@example.com/swagger.json', 'https://example.com/swagger.json#fragment', 'http://example.com:invalid/swagger.json'].map(swaggerJsonUrl => ({
      ...settings, spes: [{ ...settings.spes[0], swaggerJsonUrl }],
    })),
  ]) assert.throws(() => store.save(invalid))
  assert.deepEqual(await store.get(), original)
})

test('accepts specs alias and empty configuration', () => {
  assert.deepEqual(normalizeConfig({ specs: [] }), { mode: 'proxy', proxyTimeoutMs: 15000, isShowLogo: false, logoText: 'Swagger Aggregator', enableTryPanel: false, sidebarMaxWidth: '900px', logDirectory: './logs', logRetentionDays: 7, styles: normalizeConfig({ spes: [] }).styles, spes: [] })
})

test('adds default logo text to legacy files and persists custom text without changing credentials', async t => {
  const { store, file } = await fixture(t)
  const original = await store.get()
  const { logoText, ...legacy } = original
  assert.equal(logoText, 'Swagger Aggregator')
  await writeFile(file, JSON.stringify(legacy))
  assert.deepEqual(await new ConfigStore(file).initialize(), original)
  const content = await readFile(file, 'utf8')
  assert.deepEqual(JSON.parse(content), original)
  await new ConfigStore(file).initialize()
  assert.equal(await readFile(file, 'utf8'), content)
  await store.save({ ...original, logoText: '  我的 API  ' })
  const restarted = await new ConfigStore(file).initialize()
  assert.equal(restarted.logoText, '我的 API')
  assert.equal(restarted.adminAccount, original.adminAccount)
  assert.equal(restarted.adminToken, original.adminToken)
})

test('adds a disabled test panel to legacy files and preserves an explicitly enabled panel', async t => {
  const { store, file } = await fixture(t)
  const original = await store.get()
  const { enableTryPanel, ...legacy } = original
  assert.equal(enableTryPanel, false)
  await writeFile(file, JSON.stringify(legacy))
  assert.deepEqual(await new ConfigStore(file).initialize(), original)
  const content = await readFile(file, 'utf8')
  assert.deepEqual(JSON.parse(content), original)
  await new ConfigStore(file).initialize()
  assert.equal(await readFile(file, 'utf8'), content)
  await store.save({ ...original, enableTryPanel: true })
  assert.equal((await new ConfigStore(file).initialize()).enableTryPanel, true)
})

test('adds the proxy timeout to existing files once without changing credentials or services', async t => {
  const { store, file } = await fixture(t)
  const original = await store.get()
  const { proxyTimeoutMs, ...legacy } = original
  assert.equal(proxyTimeoutMs, 15000)
  await writeFile(file, JSON.stringify(legacy))
  assert.deepEqual(await new ConfigStore(file).initialize(), original)
  const content = await readFile(file, 'utf8')
  assert.deepEqual(JSON.parse(content), original)
  await new ConfigStore(file).initialize()
  assert.equal(await readFile(file, 'utf8'), content)
  await store.save({ ...original, proxyTimeoutMs: 32000 })
  assert.equal((await new ConfigStore(file).initialize()).proxyTimeoutMs, 32000)
})

test('persists logo visibility and sidebar width in pixels through snapshots and restarts', async t => {
  const { store, file } = await fixture(t)
  await store.save({ ...settings, isShowLogo: true, sidebarMaxWidth: 800 })
  const expected = { ...settings, isShowLogo: true, sidebarMaxWidth: '800px' }
  assert.deepEqual((await store.snapshot()).config, expected)
  const restarted = new ConfigStore(file)
  const { adminAccount, adminToken } = await store.get()
  assert.deepEqual((await restarted.initialize()), { ...expected, adminAccount, adminToken })
})

test('normalizes independent API and Swagger URLs while preserving document query parameters', () => {
  const normalized = normalizeConfig({
    mode: 'proxy',
    spes: [{ id: 'one', apiBaseUrl: 'https://api.example.com/gateway/', swaggerJsonUrl: 'https://docs.example.com/swagger/v1/swagger.json?key=1&x=2' }],
  }).spes[0]
  assert.equal(normalized.apiBaseUrl, 'https://api.example.com/gateway')
  assert.equal(normalized.swaggerJsonUrl, 'https://docs.example.com/swagger/v1/swagger.json?key=1&x=2')
  assert.equal(Object.hasOwn(normalized, 'url'), false)
  assert.equal(Object.hasOwn(normalized, 'baseUrl'), false)
  assert.equal(Object.hasOwn(normalized, 'swaggerJsonPath'), false)
})

test('rejects concurrent stale saves, accepts a later save after a conflict', async t => {
  const { store } = await fixture(t)
  const { revision } = await store.snapshot()
  const first = store.save(settings, revision)
  const second = store.save({ mode: 'proxy', spes: [] }, revision)
  await first
  await assert.rejects(second, { status: 409 })
  const next = await store.snapshot()
  await store.save({ mode: 'proxy', spes: [] }, next.revision)
  assert.equal((await store.get()).spes.length, 0)
})

test('single-file Docker bind mount fallback preserves inode and truncates shorter content', async t => {
  const { store, file } = await fixture(t, {
    replaceFile: async () => { throw Object.assign(new Error('Mount point'), { code: 'EBUSY' }) },
  })
  const before = await stat(file)
  const { adminAccount, adminToken } = await store.get()
  await store.save({ mode: 'direct', spes: [] })
  assert.equal((await stat(file)).ino, before.ino)
  assert.deepEqual(JSON.parse(await readFile(file, 'utf8')), { ...normalizeConfig({ mode: 'direct', spes: [] }), adminAccount, adminToken })
  assert.deepEqual(await readdir(path.dirname(file)), ['swagger-config.json'])
})

test('failed replacement leaves config unchanged and cleans temporary files', async t => {
  const { store, file } = await fixture(t, {
    replaceFile: async () => { throw Object.assign(new Error('Disk full'), { code: 'ENOSPC' }) },
  })
  const before = await readFile(file, 'utf8')
  await assert.rejects(store.save(settings), { code: 'ENOSPC' })
  assert.equal(await readFile(file, 'utf8'), before)
  assert.deepEqual(await readdir(path.dirname(file)), ['swagger-config.json'])
})

test('preserves private admin credentials on public config saves and excludes them from snapshots', async t => {
  const { store, file } = await fixture(t)
  await store.save({ ...settings, adminAccount: 'admin54321', adminToken: 'file-secret' })
  const before = await store.snapshot()
  assert.deepEqual(before.config, settings)
  assert.equal((await store.get()).adminToken, 'file-secret')
  assert.equal((await store.get()).adminAccount, 'admin54321')
  await store.save({ mode: 'proxy', spes: [] }, before.revision)
  assert.equal(JSON.parse(await readFile(file, 'utf8')).adminToken, 'file-secret')
  assert.equal(JSON.parse(await readFile(file, 'utf8')).adminAccount, 'admin54321')
  const previous = await store.snapshot()
  await store.save({ mode: 'proxy', spes: [], adminToken: 'new-secret' })
  assert.notEqual((await store.snapshot()).revision, previous.revision)
  await assert.rejects(store.save(settings, previous.revision), { status: 409 })
  await store.save({ ...settings, adminToken: '' })
  assert.equal((await store.get()).adminToken, '')
  assert.throws(() => store.save({ ...settings, adminToken: 123 }), /adminToken/)
  for (const adminAccount of ['', ' ', 123, null, 'admin:account', 'admin\naccount', 'x'.repeat(101)]) {
    assert.throws(() => store.save({ ...settings, adminAccount }), /adminAccount/)
  }
})

test('migrates legacy service addresses once and persists the generated account', async t => {
  const { file } = await fixture(t)
  await writeFile(file, JSON.stringify({
    ...settings,
    adminToken: 'existing-secret',
    spes: [{ id: 'one', name: 'One', baseUrl: 'http://localhost:8080/gateway/', swaggerJsonPath: 'swagger.json?key=1&x=2' }],
  }))
  const migrated = await new ConfigStore(file).initialize()
  assert.match(migrated.adminAccount, /^admin\d{5}$/)
  assert.equal(migrated.adminToken, 'existing-secret')
  assert.deepEqual(migrated.spes, [{
    id: 'one', name: 'One', apiBaseUrl: 'http://localhost:8080/gateway',
    swaggerJsonUrl: 'http://localhost:8080/gateway/swagger.json?key=1&x=2',
  }])
  assert.deepEqual(JSON.parse(await readFile(file, 'utf8')), migrated)
  assert.deepEqual(await new ConfigStore(file).initialize(), migrated)
})

test('preserves an existing API override and credentials while migrating an older document path', async t => {
  const { file } = await fixture(t)
  await writeFile(file, JSON.stringify({
    ...settings,
    adminAccount: 'admin54321',
    adminToken: 'existing-secret',
    spes: [{
      id: 'one', baseUrl: 'https://docs.example.com/prefix',
      apiBaseUrl: 'https://api.example.com/gateway', swaggerJsonPath: '/swagger.json?key=1',
    }],
  }))
  const migrated = await new ConfigStore(file).initialize()
  assert.equal(migrated.adminAccount, 'admin54321')
  assert.equal(migrated.adminToken, 'existing-secret')
  assert.deepEqual(migrated.spes, [{
    id: 'one', name: 'one', apiBaseUrl: 'https://api.example.com/gateway',
    swaggerJsonUrl: 'https://docs.example.com/prefix/swagger.json?key=1',
  }])
  const content = await readFile(file, 'utf8')
  await new ConfigStore(file).initialize()
  assert.equal(await readFile(file, 'utf8'), content)
})
