import { appendFile, mkdir, readdir, stat, unlink } from 'node:fs/promises'
import path from 'node:path'

const LOG_NAME = /^swagger-aggregator-(\d{4}-\d{2}-\d{2})\.log$/
const DAY_MS = 24 * 60 * 60 * 1000

export class DailyLogger {
  #pending = Promise.resolve()
  #cleanupTimer

  constructor({ directory, retentionDays, baseDirectory, stdout = process.stdout, stderr = process.stderr }) {
    this.stdout = stdout
    this.stderr = stderr
    this.baseDirectory = baseDirectory
    this.configure({ directory, retentionDays })
  }

  configure({ directory, retentionDays }) {
    this.directory = path.resolve(this.baseDirectory, directory)
    this.retentionDays = retentionDays
    clearInterval(this.#cleanupTimer)
    this.#cleanupTimer = setInterval(() => this.#enqueue(() => this.#cleanup()), DAY_MS)
    this.#cleanupTimer.unref()
    return this.#enqueue(() => this.#cleanup())
  }

  info(...values) {
    this.#write(this.stdout, values)
  }

  error(...values) {
    this.#write(this.stderr, values)
  }

  close() {
    clearInterval(this.#cleanupTimer)
    return this.#pending
  }

  #write(stream, values) {
    const line = `${values.map(value => value instanceof Error ? value.stack || value.message : String(value)).join(' ')}\n`
    stream.write(line)
    this.#enqueue(async () => {
      await mkdir(this.directory, { recursive: true })
      const date = new Date().toISOString().slice(0, 10)
      await appendFile(path.join(this.directory, `swagger-aggregator-${date}.log`), line, { encoding: 'utf8', mode: 0o600 })
    })
  }

  #enqueue(operation) {
    const result = this.#pending.then(operation)
    this.#pending = result.catch(error => this.stderr.write(`Log write failed: ${error.message}\n`))
    return result
  }

  async #cleanup() {
    await mkdir(this.directory, { recursive: true })
    const cutoff = Date.now() - this.retentionDays * DAY_MS
    for (const name of await readdir(this.directory)) {
      const match = LOG_NAME.exec(name)
      if (!match || Date.parse(`${match[1]}T00:00:00.000Z`) >= cutoff) continue
      const file = path.join(this.directory, name)
      if ((await stat(file)).isFile()) await unlink(file)
    }
  }
}
