import { createHash, randomUUID } from 'node:crypto'
import { mkdir, open, readFile, rename, unlink } from 'node:fs/promises'
import path from 'node:path'
import { CONFIG_PROPERTY_VERSION, normalizeConfig } from '../shared/config.js'
import { createAdminAccount, createDefaultConfig } from './default-config.js'
import { upgradeConfig } from './config.js'

function snapshot(config) {
  return {
    config: normalizeConfig(config),
    revision: createHash('sha256').update(JSON.stringify(config)).digest('hex'),
  }
}

export class ConfigStore {
  #pending = Promise.resolve()

  constructor(file, { replaceFile = rename, onCredentialsGenerated } = {}) {
    this.file = path.resolve(file)
    this.replaceFile = replaceFile
    this.onCredentialsGenerated = onCredentialsGenerated
  }

  async initialize() {
    await mkdir(path.dirname(this.file), { recursive: true })
    let file
    let created = false
    try {
      file = await open(this.file, 'wx', 0o600)
      await file.writeFile(`${JSON.stringify(createDefaultConfig(), null, 2)}\n`)
      created = true
    } catch (error) {
      if (error.code !== 'EEXIST') throw error
    } finally {
      await file?.close()
    }
    const stored = JSON.parse(await readFile(this.file, 'utf8'))
    const missingAccount = !Object.hasOwn(stored, 'adminAccount')
    const missingPropertyVersion = stored.configPropertyVersion !== CONFIG_PROPERTY_VERSION
    const missingApiEnvs = !Object.hasOwn(stored, 'apiEnvs')
    const missingAllowLogin = !Object.hasOwn(stored, 'allowLogin')
    const missingLastSavedAt = !Object.hasOwn(stored, 'lastSavedAt')
    const hasLegacyConnectionSettings = ['mode', 'proxyTimeoutMs', 'enableTryPanel'].some(key => Object.hasOwn(stored, key))
    const needsServiceConnectionSettings = (stored.spes ?? stored.specs)?.some(entry => entry &&
      ['mode', 'proxyTimeoutMs', 'enableTryPanel'].some(key => !Object.hasOwn(entry, key)))
    const missingLogoText = !Object.hasOwn(stored, 'logoText')
    const hasLegacyServiceFields = (stored.spes ?? stored.specs)?.some(entry => entry && (
      Object.hasOwn(entry, 'baseUrl') || Object.hasOwn(entry, 'swaggerJsonPath') || Object.hasOwn(entry, 'apiBaseUrl') || !Object.hasOwn(entry, 'apiBaseUrls')
    ))
    if (missingAccount || missingPropertyVersion || missingApiEnvs || missingAllowLogin || missingLastSavedAt || hasLegacyConnectionSettings || needsServiceConnectionSettings || missingLogoText || hasLegacyServiceFields) {
      await this.save({ ...upgradeConfig(stored), adminAccount: missingAccount ? createAdminAccount() : stored.adminAccount })
    }
    const config = await this.get()
    if (created) {
      this.onCredentialsGenerated?.({ adminAccount: config.adminAccount, adminToken: config.adminToken })
    } else if (missingAccount) {
      this.onCredentialsGenerated?.({ adminAccount: config.adminAccount })
    }
    return config
  }

  async get() {
    await this.#pending
    return upgradeConfig(JSON.parse(await readFile(this.file, 'utf8')))
  }

  async snapshot() {
    return snapshot(await this.get())
  }

  save(input, expectedRevision) {
    const settings = upgradeConfig(input)
    const operation = this.#pending.then(async () => {
      const current = upgradeConfig(JSON.parse(await readFile(this.file, 'utf8')))
      if (expectedRevision && expectedRevision !== snapshot(current).revision) {
        const error = new Error('配置已被其他页面修改，请重新加载后再保存。')
        error.status = 409
        throw error
      }
      const config = {
        ...current,
        ...settings,
        allowLogin: Object.hasOwn(input, 'allowLogin') ? settings.allowLogin : current.allowLogin,
        lastSavedAt: new Date().toISOString(),
      }
      const content = `${JSON.stringify(config, null, 2)}\n`
      const temporary = path.join(path.dirname(this.file), `.${path.basename(this.file)}.${randomUUID()}.tmp`)
      let file
      try {
        file = await open(temporary, 'wx', 0o600)
        await file.writeFile(content)
        await file.sync()
        await file.close()
        file = null
        await this.replaceFile(temporary, this.file)
      } catch (error) {
        // A bind-mounted file may be writable even if its parent is not.
        if (!['EBUSY', 'EPERM', 'EACCES', 'EXDEV', 'EROFS'].includes(error.code)) throw error
        await file?.close()
        file = null
        const mountedFile = await open(this.file, 'r+')
        try {
          await mountedFile.writeFile(content)
          await mountedFile.truncate(Buffer.byteLength(content))
          await mountedFile.sync()
        } finally {
          await mountedFile.close()
        }
      } finally {
        await file?.close()
        await unlink(temporary).catch(error => { if (error.code !== 'ENOENT') throw error })
      }
      return { ...snapshot(config), previousConfig: current }
    })
    this.#pending = operation.then(() => undefined, () => undefined)
    return operation
  }
}
