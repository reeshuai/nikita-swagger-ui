import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { DailyLogger } from '../server/logger.js'

test('writes daily logs and removes files outside the configured retention period', async t => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'swagger-logs-'))
  const directory = path.join(root, 'logs')
  t.after(() => rm(root, { recursive: true, force: true }))
  const old = new Date(Date.now() - 10 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10)
  await mkdir(directory, { recursive: true })
  await writeFile(path.join(directory, `swagger-aggregator-${old}.log`), 'old\n')
  const stdout = { output: '', write(value) { this.output += value } }
  const logger = new DailyLogger({ directory: './logs', retentionDays: 7, baseDirectory: root, stdout, stderr: stdout })
  t.after(() => logger.close())
  await logger.configure({ directory: './logs', retentionDays: 7 })
  logger.info('started', 3000)
  await logger.close()
  assert.equal(stdout.output, 'started 3000\n')
  const files = await readdir(directory)
  assert.equal(files.length, 1)
  assert.match(files[0], /^swagger-aggregator-\d{4}-\d{2}-\d{2}\.log$/)
  assert.equal(await readFile(path.join(directory, files[0]), 'utf8'), 'started 3000\n')
})
