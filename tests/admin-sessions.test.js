import test from 'node:test'
import assert from 'node:assert/strict'
import { ADMIN_SESSION_COOKIE, AdminSessions, hasAdminAuthorization, hasAdminCredentials, readAdminSession } from '../server/admin-sessions.js'

const settings = { allowLogin: true, adminAccount: '管理员12345', adminToken: '管理口令-secret' }

test('admin sessions expire and permanently revoke sessions after credentials change', () => {
  let now = 1000
  const sessions = new AdminSessions({ now: () => now, ttlMs: 100 })
  const token = sessions.create(settings)
  assert.match(token, /^[\w-]{43}$/)
  assert.equal(sessions.accepts(token, settings), true)
  assert.equal(sessions.accepts(`${token.slice(0, -1)}!`, settings), false)
  now = 1099
  assert.equal(sessions.accepts(token, settings), true)
  now = 1100
  assert.equal(sessions.accepts(token, settings), false)
  for (const changed of [{ ...settings, adminAccount: 'other' }, { ...settings, adminToken: 'new-token' }]) {
    const token = sessions.create(settings)
    assert.equal(sessions.accepts(token, changed), false)
    assert.equal(sessions.accepts(token, settings), false)
  }
  assert.equal(sessions.accepts(sessions.create(settings), { ...settings, allowLogin: false }), false)
})

test('session logout, app restarts and bounded storage reject obsolete sessions', () => {
  const sessions = new AdminSessions({ limit: 2 })
  const first = sessions.create(settings)
  const second = sessions.create(settings)
  const third = sessions.create(settings)
  assert.notEqual(first, second)
  assert.equal(sessions.accepts(first, settings), false)
  assert.equal(sessions.accepts(second, settings), true)
  sessions.revoke(second)
  assert.equal(sessions.accepts(second, settings), false)
  assert.equal(sessions.accepts(third, settings), true)
  assert.equal(new AdminSessions().accepts(third, settings), false)
  sessions.clear()
  assert.equal(sessions.accepts(third, settings), false)
})

test('admin credentials support Unicode and session cookies match the exact cookie name', () => {
  assert.equal(hasAdminCredentials(settings, settings.adminAccount, settings.adminToken), true)
  assert.equal(hasAdminCredentials({ ...settings, adminToken: 'part:secret' }, `${settings.adminAccount}:part`, 'secret'), false)
  const authorization = `Basic ${Buffer.from(`${settings.adminAccount}:${settings.adminToken}`).toString('base64')}`
  assert.equal(hasAdminAuthorization(settings, authorization), true)
  assert.equal(hasAdminAuthorization({ ...settings, adminToken: 'other' }, authorization), false)
  assert.equal(hasAdminAuthorization(settings), false)
  assert.equal(readAdminSession({ headers: { cookie: `other=1; ${ADMIN_SESSION_COOKIE}=opaque-token; tail=2` } }), 'opaque-token')
  assert.equal(readAdminSession({ headers: { cookie: `${ADMIN_SESSION_COOKIE}_fake=opaque-token` } }), '')
  assert.equal(readAdminSession({ headers: {} }), '')
})
