import * as fs from 'fs'
import * as path from 'path'

/**
 * Системный логгер — записывает в файл и выводит в консоль.
 * Используется только для системных событий (старт, mongo, watcher).
 * Запись в файл асинхронная (через WriteStream) и не блокирует event loop.
 */
export class Logger {
  private stream: fs.WriteStream

  constructor(logDir: string) {
    fs.mkdirSync(logDir, { recursive: true })
    const logFile = path.join(logDir, `app-${new Date().toISOString().slice(0, 10)}.log`)
    this.stream = fs.createWriteStream(logFile, { flags: 'a' })
    this.stream.on('error', (err) => {
      console.error('Не удалось записать в лог-файл:', err)
    })
  }

  private formatMessage(level: string, message: string, meta?: unknown): string {
    const timestamp = new Date().toISOString()
    const metaStr = meta ? ` ${JSON.stringify(meta)}` : ''
    return `[${timestamp}] [${level}] ${message}${metaStr}`
  }

  private write(level: string, message: string, meta?: unknown): void {
    const formatted = this.formatMessage(level, message, meta)
    switch (level) {
      case 'ERROR': console.error(formatted); break
      case 'WARN': console.warn(formatted); break
      case 'DEBUG': console.debug(formatted); break
      default: console.log(formatted);
    }
    this.stream.write(formatted + '\n')
  }

  info(message: string, meta?: unknown): void {
    this.write('INFO', message, meta)
  }

  error(message: string, meta?: unknown): void {
    this.write('ERROR', message, meta)
  }

  warn(message: string, meta?: unknown): void {
    this.write('WARN', message, meta)
  }

  debug(message: string, meta?: unknown): void {
    this.write('DEBUG', message, meta)
  }

  /** Закрывает поток лог-файла (для корректного завершения). */
  close(): void {
    this.stream.end()
  }
}
