import { access, chmod, copyFile, mkdir } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import { createApp } from './app.js'
import { ConfigStore } from './config-store.js'
import { DailyLogger } from './logger.js'

const root = fileURLToPath(new URL('../', import.meta.url))
const defaultConfigFile = path.join(root, 'data', 'swagger-config.json')
const configFile = path.resolve(process.env.SWAGGER_CONFIG || defaultConfigFile)
const port = Number(process.env.PORT || 3000)
const host = process.env.HOST || '0.0.0.0'
const dev = process.argv.includes('--dev')

try {
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error('Invalid PORT')
  let migratedConfig = false
  if (!process.env.SWAGGER_CONFIG) {
    await mkdir(path.dirname(configFile), { recursive: true })
    try {
      await copyFile(path.join(root, 'swagger-config.json'), configFile, 1)
      await chmod(configFile, 0o600)
      migratedConfig = true
    } catch (error) {
      if (!['ENOENT', 'EEXIST'].includes(error.code)) throw error
    }
  }
  const store = new ConfigStore(configFile, {
    onCredentialsGenerated: credentials => {
      console.info('Generated admin credentials:')
      for (const [name, value] of Object.entries(credentials)) console.info(`${name}: ${value}`)
    },
  })
  let config = await store.initialize()
  if (migratedConfig) {
    await store.save(config)
    config = await store.get()
  }
  const logger = new DailyLogger({
    directory: config.logDirectory,
    retentionDays: config.logRetentionDays,
    baseDirectory: path.dirname(configFile),
  })
  await logger.configure({ directory: config.logDirectory, retentionDays: config.logRetentionDays })
  let vite
  if (dev) {
    const { createServer } = await import('vite')
    vite = await createServer({
      root: path.join(root, 'ui'),
      configFile: path.join(root, 'ui/vite.config.js'),
      server: { middlewareMode: true },
      appType: 'spa',
    })
  } else {
    await access(path.join(root, 'ui/dist/index.html'))
  }
  const app = createApp({
    store,
    staticDir: path.join(root, 'ui/dist'),
    devMiddleware: vite?.middlewares,
    logger,
  })
  const server = app.listen(port, host, () => {
    logger.info(`Swagger Aggregator: http://localhost:${server.address().port}`)
    logger.info(`Service modes: ${[...new Set(config.spes.map(spec => spec.mode))].join(', ') || 'none'}; services: ${config.spes.length}; config: ${configFile}`)
    logger.info(`Logs: ${logger.directory}; retention: ${config.logRetentionDays} days`)
  })
  server.on('error', async error => {
    logger.error(error.code === 'EADDRINUSE' ? `Port ${port} is already in use; set PORT to another port.` : error.message)
    await vite?.close()
    await logger.close()
    process.exitCode = 1
  })
  const shutdown = () => {
    server.close(async () => {
      await vite?.close()
      await logger.close()
      process.exit(0)
    })
    server.closeIdleConnections()
  }
  process.on('SIGINT', shutdown)
  process.on('SIGTERM', shutdown)
} catch (error) {
  console.error(`Startup failed: ${error.message}`)
  if (!dev && error.code === 'ENOENT') console.error('Run npm run build before npm start, and check SWAGGER_CONFIG.')
  process.exitCode = 1
}
