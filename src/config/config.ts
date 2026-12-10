import * as path from 'path'
import './fileHandlers.json'

/**
 * Конфигурация приложения из переменных окружения
 */
export interface AppConfig {
  watchDir: string
  okDir: string
  errDir: string
  procDir: string
  mongoUri: string
  mongoDbName: string
  logDir: string
  handlersConfig: string
}

/**
 * Загрузка и валидация конфигурации из переменных окружения
 */
export function loadConfig(): AppConfig {
  const required = [
    'WATCH_DIR',
    'OK_DIR',
    'ERR_DIR',
    'PROC_DIR',
    'MONGO_URI',
    'MONGO_DB_NAME',
    'LOG_DIR'
  ]
  for (const key of required) {
    if (!process.env[key]) {
      throw new Error(`Required environment variable ${key} is not set`)
    }
  }
  return {
    watchDir: process.env.WATCH_DIR!,
    okDir: process.env.OK_DIR!,
    errDir: process.env.ERR_DIR!,
    procDir: process.env.PROC_DIR!,
    mongoUri: process.env.MONGO_URI!,
    mongoDbName: process.env.MONGO_DB_NAME!,
    logDir: process.env.LOG_DIR!,
    handlersConfig:
      process.env.HANDLERS_CONFIG ||
      path.join(__dirname, 'fileHandlers.json')
  }
}
