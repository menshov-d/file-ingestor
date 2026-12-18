import * as fs from 'fs'
import chokidar, { FSWatcher } from 'chokidar'
import { Logger } from '../utils/logger'
import { moveFileToDir } from '../utils/fileUtils'
import { getErrorMessage } from '../utils/errors'

/** Задержка перед повторным захватом изменённого файла (мс). */
const CHANGE_DEBOUNCE_MS = 2000

/**
 * Watcher — мониторит директорию на появление новых файлов.
 *
 * При обнаружении файл немедленно «захватывается»: атомарно перемещается в
 * директорию-очередь PROC_DIR, откуда его порциями забирает FileProcessor.
 * Такой подход:
 *  - ограничивает объём работы в памяти (в очереди-на-диске файлы, а не
 *    тысячи замыканий/дескрипторов в куче);
 *  - даёт защиту от повторной обработки (перемещение = атомарный claim);
 *  - переживает рестарт процесса (очередь на диске, а не в памяти).
 */
export class FileWatcher {
  private watcher: FSWatcher | null = null
  private isWatching = false
  private changeTimers = new Map<string, NodeJS.Timeout>()

  constructor(
    private watchDir: string,
    private procDir: string,
    private logger: Logger,
    /** Колбэк, уведомляющий обработчик очереди о появлении новых файлов. */
    private onFileClaimed: () => void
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
    if (!fs.existsSync(this.procDir)) {
      fs.mkdirSync(this.procDir, { recursive: true })
      this.logger.info(`Создана директория очереди: ${this.procDir}`)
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
      void this.claim(filepath)
    })

    this.watcher.on('change', (filepath) => {
      this.scheduleReprocess(filepath)
    })

    this.watcher.on('error', (error) => {
      this.logger.error(`Ошибка Watcher: ${getErrorMessage(error)}`)
    })

    this.isWatching = true
    this.logger.info(`Начат мониторинг: ${this.watchDir}`)

    // Захватываем файлы, которые уже лежат в директории на момент старта
    const existingFiles = await fs.promises.readdir(this.watchDir)
    if (existingFiles.length > 0) {
      this.logger.info(`Захват файлов при старте: ${existingFiles.length}`)
    }
    for (const file of existingFiles) {
      await this.claim(`${this.watchDir}/${file}`)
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

  /**
   * Атомарно перемещает файл в директорию-очередь (claim) и уведомляет
   * обработчик. Если файла уже нет (`ENOENT`) — тихо выходит, не выполняя
   * лишней синхронной проверки существования.
   */
  private async claim(filepath: string): Promise<void> {
    try {
      const result = await moveFileToDir(filepath, this.procDir)
      if (result.success) {
        this.onFileClaimed()
        return
      }
      if (result.code === 'ENOENT') return
      this.logger.error(
        `Не удалось поставить файл в очередь: ${filepath} — ${result.error}`
      )
    } catch (error) {
      this.logger.error(
        `Ошибка захвата файла ${filepath}: ${getErrorMessage(error)}`
      )
    }
  }

  /** Откладывает повторный захват изменённого файла (debounce). */
  private scheduleReprocess(filepath: string): void {
    const existing = this.changeTimers.get(filepath)
    if (existing) clearTimeout(existing)
    const timer = setTimeout(() => {
      this.changeTimers.delete(filepath)
      void this.claim(filepath)
    }, CHANGE_DEBOUNCE_MS)
    this.changeTimers.set(filepath, timer)
  }
}
