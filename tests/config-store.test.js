import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, writeFile, stat, readdir, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { ConfigStore } from '../server/config-store.js'
import { DEFAULT_STYLE_CONFIG, normalizeConfig, swaggerDocumentUrl } from '../shared/config.js'

const settings = { mode: 'direct', isShowLogo: false, sidebarMaxWidth: '600px', logDirectory: './logs', logRetentionDays: 7, styles: DEFAULT_STYLE_CONFIG, spes: [{ id: 'one', name: 'One', baseUrl: 'http://localhost:8080', swaggerJsonPath: '/swagger.json' }] }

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
  assert.equal((await store.get()).sidebarMaxWidth, '600px')
  assert.equal((await store.get()).logDirectory, './logs')
  assert.equal((await store.get()).logRetentionDays, 7)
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
  assert.deepEqual(await store.get(), { mode: 'proxy', isShowLogo: false, sidebarMaxWidth: '600px', logDirectory: './logs', logRetentionDays: 7, styles: normalizeConfig({ spes: [] }).styles, spes: [] })
})

test('rejects invalid modes, duplicate ids and unsafe URLs without replacing config', async t => {
  const { store } = await fixture(t)
  const original = await store.get()
  for (const invalid of [
    { ...settings, mode: 'invalid' },
    { ...settings, isShowLogo: 'false' },
    ...['', 1, null, '../logs\ninvalid'].map(logDirectory => ({ ...settings, logDirectory })),
    ...[0, -1, 7.5, '7', 3651, null].map(logRetentionDays => ({ ...settings, logRetentionDays })),
    ...[259, 0, -1, 600.5, Infinity, NaN, true, {}, '600', 'auto', '50%', '600.5px'].map(sidebarMaxWidth => ({ ...settings, sidebarMaxWidth })),
    { ...settings, spes: [settings.spes[0], settings.spes[0]] },
    { ...settings, spes: [{ ...settings.spes[0], id: '../path' }] },
    { ...settings, spes: [{ ...settings.spes[0], baseUrl: 'file:///etc/passwd' }] },
    { ...settings, spes: [{ ...settings.spes[0], baseUrl: 'http://user:secret@example.com' }] },
    { ...settings, spes: [{ ...settings.spes[0], baseUrl: 'http://example.com?key=1' }] },
    { ...settings, spes: [{ id: 'one', url: 'http://example.com/swagger.json' }] },
    ...['', 'https://other.test/swagger.json', '//other.test/swagger.json', '../swagger.json', '/%2e%2e/swagger.json', '/swagger.json#fragment', '/foo\\bar', '/%5cother', '/%invalid'].map(swaggerJsonPath => ({
      ...settings, spes: [{ ...settings.spes[0], swaggerJsonPath }],
    })),
  ]) assert.throws(() => store.save(invalid))
  assert.deepEqual(await store.get(), original)
})

test('accepts specs alias and empty configuration', () => {
  assert.deepEqual(normalizeConfig({ specs: [] }), { mode: 'proxy', isShowLogo: false, sidebarMaxWidth: '600px', logDirectory: './logs', logRetentionDays: 7, styles: normalizeConfig({ spes: [] }).styles, spes: [] })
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

test('joins base URL and Swagger path while preserving prefixes and document query parameters', () => {
  const normalized = normalizeConfig({
    mode: 'proxy',
    spes: [{ id: 'one', baseUrl: 'https://example.com/gateway/', swaggerJsonPath: 'swagger/v1/swagger.json?key=1&x=2' }],
  }).spes[0]
  assert.equal(normalized.baseUrl, 'https://example.com/gateway')
  assert.equal(normalized.swaggerJsonPath, '/swagger/v1/swagger.json?key=1&x=2')
  assert.equal(swaggerDocumentUrl(normalized), 'https://example.com/gateway/swagger/v1/swagger.json?key=1&x=2')
  assert.equal(Object.hasOwn(normalized, 'url'), false)
  assert.equal(swaggerDocumentUrl({ ...normalized, swaggerJsonPath: '/swagger.json' }), 'https://example.com/gateway/swagger.json')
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
  assert.deepEqual(JSON.parse(await readFile(file, 'utf8')), { mode: 'direct', isShowLogo: false, sidebarMaxWidth: '600px', logDirectory: './logs', logRetentionDays: 7, styles: normalizeConfig({ spes: [] }).styles, spes: [], adminAccount, adminToken })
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

test('migrates a legacy config once, persists its account and removes the duplicate base URL', async t => {
  const { file } = await fixture(t)
  await writeFile(file, JSON.stringify({
    ...settings,
    adminToken: 'existing-secret',
    spes: [{ ...settings.spes[0], apiBaseUrl: 'https://legacy.example.com/api' }],
  }))
  const migrated = await new ConfigStore(file).initialize()
  assert.match(migrated.adminAccount, /^admin\d{5}$/)
  assert.equal(migrated.adminToken, 'existing-secret')
  assert.deepEqual(migrated.spes, settings.spes)
  assert.deepEqual(JSON.parse(await readFile(file, 'utf8')), migrated)
  assert.deepEqual(await new ConfigStore(file).initialize(), migrated)
})
