import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'

export const ADMIN_SESSION_COOKIE = 'nikita_admin_session'
export const ADMIN_SESSION_TTL_MS = 12 * 60 * 60 * 1000

const digest = value => createHash('sha256').update(value).digest()
const credentialsDigest = settings => digest(JSON.stringify([settings.adminAccount, settings.adminToken]))

export function hasAdminCredentials(settings, account, password) {
  if (!settings.adminAccount || typeof account !== 'string' || typeof password !== 'string') return false
  return timingSafeEqual(credentialsDigest(settings), digest(JSON.stringify([account, password])))
}

export function hasAdminAuthorization(settings, supplied = '') {
  if (!settings.adminAccount || typeof supplied !== 'string') return false
  const expected = `Basic ${Buffer.from(`${settings.adminAccount}:${settings.adminToken}`, 'utf8').toString('base64')}`
  return timingSafeEqual(digest(supplied), digest(expected))
}

export function readAdminSession(req) {
  const cookies = String(req.headers.cookie || '').split(';')
  const cookie = cookies.find(value => value.trim().startsWith(`${ADMIN_SESSION_COOKIE}=`))
  return cookie?.trim().slice(ADMIN_SESSION_COOKIE.length + 1) || ''
}

export class AdminSessions {
  #sessions = new Map()

  constructor({ now = Date.now, ttlMs = ADMIN_SESSION_TTL_MS, limit = 1024 } = {}) {
    this.now = now
    this.ttlMs = ttlMs
    this.limit = limit
  }

  create(settings) {
    for (const [key, session] of this.#sessions) {
      if (session.expiresAt <= this.now()) this.#sessions.delete(key)
    }
    while (this.#sessions.size >= this.limit) this.#sessions.delete(this.#sessions.keys().next().value)
    const token = randomBytes(32).toString('base64url')
    this.#sessions.set(digest(token).toString('hex'), {
      credentials: credentialsDigest(settings), expiresAt: this.now() + this.ttlMs,
    })
    return token
  }

  accepts(token, settings) {
    if (!settings.allowLogin || !settings.adminToken || !/^[\w-]{43}$/.test(token)) return false
    const key = digest(token).toString('hex')
    const session = this.#sessions.get(key)
    if (!session) return false
    if (session.expiresAt <= this.now() || !timingSafeEqual(session.credentials, credentialsDigest(settings))) {
      this.#sessions.delete(key)
      return false
    }
    return true
  }

  revoke(token) {
    this.#sessions.delete(digest(token).toString('hex'))
  }

  clear() {
    this.#sessions.clear()
  }
}
