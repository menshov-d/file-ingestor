import 'dotenv/config'
import * as fs from 'fs'
import { MongoClient } from 'mongodb'
import { Logger } from './utils/logger'
import { loadConfig } from './config/config'
import { FileRouter } from './router/fileRouter'
import { FileWatcher } from './watcher/fileWatcher'

/** Проверяет, что файл паттернов — это объект вида { тип: "regex" }. */
function loadPatterns(configPath: string): Record<string, string> {
  const raw: unknown = JSON.parse(fs.readFileSync(configPath, 'utf-8'))
  if (
    typeof raw !== 'object' ||
    raw === null ||
    Array.isArray(raw) ||
    Object.values(raw).some((value) => typeof value !== 'string')
  ) {
    throw new Error(`Некорректный формат файла паттернов: ${configPath}`)
  }
  return raw as Record<string, string>
}

async function main(): Promise<void> {
  const config = loadConfig()
  const logger = new Logger(config.logDir)

  logger.info('=== File Ingestor Пайплайн ===')
  logger.info(`Директория мониторинга: ${config.watchDir}`)
  logger.info(`MongoDB: ${config.mongoUri}/${config.mongoDbName}`)

  const client = new MongoClient(config.mongoUri)
  await client.connect()

  const patterns = loadPatterns(config.handlersConfig)

  const router = new FileRouter(patterns, client, config)
  const watcher = new FileWatcher(config.watchDir, config.errDir, router, logger)
  await watcher.start()

  let shuttingDown = false
  const shutdown = async (signal: string) => {
    if (shuttingDown) return
    shuttingDown = true
    logger.info(`Получен сигнал ${signal}, остановка...`)
    await watcher.stop()
    await client.close()
    logger.close()
    logger.info('Остановка завершена')
    process.exit(0)
  }

  process.on('SIGINT', () => shutdown('SIGINT'))
  process.on('SIGTERM', () => shutdown('SIGTERM'))

  logger.info('Пайплайн запущен. Нажмите Ctrl+C для остановки.')
}

main().catch((error) => {
  console.error('Критическая ошибка:', error)
  process.exit(1)
})
