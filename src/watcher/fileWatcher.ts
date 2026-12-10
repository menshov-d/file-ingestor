import * as fs from 'fs'
import chokidar, { FSWatcher } from 'chokidar'
import { Logger } from '../utils/logger'
import { FileRouter } from '../router/fileRouter'
import { moveErrFile } from '../utils/fileUtils'

/** Задержка перед повторной обработкой изменённого файла (мс). */
const CHANGE_DEBOUNCE_MS = 2000

/**
 * Watcher — мониторит директорию на появление новых файлов.
 * При обнаружении файла ставит его в последовательную очередь и
 * делегирует обработку роутеру.
 */
export class FileWatcher {
  private watcher: FSWatcher | null = null
  private isWatching = false
  /** Последовательная очередь: гарантирует обработку по одному файлу. */
  private queue: Promise<void> = Promise.resolve()
  private changeTimers = new Map<string, NodeJS.Timeout>()

  constructor(
    private watchDir: string,
    private errDir: string,
    private router: FileRouter,
    private logger: Logger
  ) { }

  async start(): Promise<void> {
    if (this.isWatching) {
      this.logger.warn('FileWatcher уже запущен')
      return
    }

    if (!fs.existsSync(this.watchDir)) {
      fs.mkdirSync(this.watchDir, { recursive: true })
      this.logger.info(`Создана директория мониторинга: ${this.watchDir}`)
    }

    this.watcher = chokidar.watch(this.watchDir, {
      awaitWriteFinish: {
        stabilityThreshold: 2000,
        pollInterval: 500
      },
      ignoreInitial: true,
      ignored: /(^|[\/\\])\../,
      depth: 0
    })

    this.watcher.on('add', (filepath) => {
      this.logger.info(`Обнаружен новый файл: ${filepath}`)
      this.enqueue(filepath)
    })

    this.watcher.on('change', (filepath) => {
      this.logger.warn(`Файл изменён (возможно, не завершён): ${filepath}`)
      this.scheduleReprocess(filepath)
    })

    this.watcher.on('error', (error) => {
      this.logger.error(`Ошибка Watcher: ${error.message}`)
    })

    this.isWatching = true
    this.logger.info(`Начат мониторинг: ${this.watchDir}`)

    // Обработка файлов, которые уже лежат в директории
    const existingFiles = await fs.promises.readdir(this.watchDir)
    for (const file of existingFiles) {
      const filepath = `${this.watchDir}/${file}`
      this.logger.info(`Обработка файла при старте: ${filepath}`)
      this.enqueue(filepath)
    }
  }

  async stop(): Promise<void> {
    for (const timer of this.changeTimers.values()) {
      clearTimeout(timer)
    }
    this.changeTimers.clear()

    if (this.watcher) {
      await this.watcher.close()
      this.watcher = null
      this.isWatching = false
      this.logger.info('FileWatcher остановлен')
    }
  }

  /** Ставит файл в конец последовательной очереди обработки. */
  private enqueue(filepath: string): void {
    this.queue = this.queue
      .then(() => this.processFile(filepath))
      .catch((error) => {
        this.logger.error(
          `Неожиданная ошибка очереди для ${filepath}: ${error instanceof Error ? error.message : String(error)}`
        )
      })
  }

  /** Откладывает повторную обработку изменённого файла (debounce). */
  private scheduleReprocess(filepath: string): void {
    const existing = this.changeTimers.get(filepath)
    if (existing) clearTimeout(existing)
    const timer = setTimeout(() => {
      this.changeTimers.delete(filepath)
      this.enqueue(filepath)
    }, CHANGE_DEBOUNCE_MS)
    this.changeTimers.set(filepath, timer)
  }

  private async processFile(filepath: string): Promise<void> {
    try {
      const result = await this.router.route(filepath)
      if (result.success) {
        this.logger.info(
          `Файл обработан успешно: ${filepath} (${result.recordsProcessed || 0} записей)`
        )
      } else {
        this.logger.error(
          `Ошибка обработки файла: ${filepath} — ${result.error}`
        )
        await this.moveToErr(filepath)
      }
    } catch (error) {
      this.logger.error(
        `Неожиданная ошибка при обработке файла ${filepath}: ${error instanceof Error ? error.message : String(error)}`
      )
      await this.moveToErr(filepath)
    }
  }

  /**
   * Перемещает файл в директорию ошибок, если он ещё на месте
   * (хендлер мог уже переместить его сам).
   */
  private async moveToErr(filepath: string): Promise<void> {
    try {
      if (!fs.existsSync(filepath)) return
      const result = await moveErrFile(filepath, this.errDir)
      if (!result.success) {
        this.logger.error(
          `Не удалось переместить файл в errDir: ${filepath} — ${result.error}`
        )
      }
    } catch (error) {
      this.logger.error(
        `Ошибка перемещения файла в errDir ${filepath}: ${error instanceof Error ? error.message : String(error)}`
      )
    }
  }
}
