import * as fs from 'fs'
import * as path from 'path'
import { Logger } from '../utils/logger'
import { FileRouter } from '../router/fileRouter'
import { moveErrFile } from '../utils/fileUtils'
import { getErrorMessage } from '../utils/errors'

const fsp = fs.promises

/** Размер порции (батча) файлов, обрабатываемых за один проход. */
export const DEFAULT_BATCH_SIZE = 100
/** Интервал повторного опроса PROC_DIR как страховка от пропущенных событий (мс). */
export const DEFAULT_POLL_INTERVAL_MS = 1000
/** Верхняя граница числа проходов за один цикл разбора (защита от зацикливания). */
const MAX_PASSES_PER_DRAIN = 1000

/**
 * FileProcessor — порционно (батчами) разбирает директорию-очередь PROC_DIR.
 *
 * Ограничивает объём работы, удерживаемой в памяти: за один проход читается не
 * более `batchSize` имён файлов, и каждый файл обрабатывается строго
 * последовательно. За счёт этого при тысячах файлов в очереди память не растёт
 * пропорционально их количеству — в ней одновременно находится лишь текущая
 * порция. Дополнительно директория периодически опрашивается (`pollIntervalMs`),
 * что страхует от пропущенных событий и подхватывает файлы, оставшиеся в очереди
 * после рестарта процесса.
 */
export class FileProcessor {
    private timer: NodeJS.Timeout | null = null
    private started = false
    private stopped = false
    private isDraining = false
    private pending = false

    constructor(
        private procDir: string,
        private errDir: string,
        private router: FileRouter,
        private logger: Logger,
        private batchSize: number = DEFAULT_BATCH_SIZE,
        private pollIntervalMs: number = DEFAULT_POLL_INTERVAL_MS
    ) { }

    start(): void {
        if (this.started) {
            this.logger.warn('FileProcessor уже запущен')
            return
        }
        this.started = true
        this.stopped = false
        this.logger.info(
            `Запуск обработчика очереди: ${this.procDir} (батч=${this.batchSize}, опрос=${this.pollIntervalMs}мс)`
        )
        this.timer = setInterval(() => {
            void this.triggerDrain()
        }, this.pollIntervalMs)
        void this.triggerDrain()
    }

    async stop(): Promise<void> {
        this.stopped = true
        this.started = false
        if (this.timer) {
            clearInterval(this.timer)
            this.timer = null
        }
        // Дожидаемся завершения текущего прохода, чтобы не оборвать обработку
        while (this.isDraining) {
            await new Promise((resolve) => setTimeout(resolve, 50))
        }
        this.logger.info('FileProcessor остановлен')
    }

    /**
     * Триггерит разбор очереди. Если проход уже идёт — помечает, что после его завершения нужно выполнить ещё один (появились новые файлы).
     */
    triggerDrain(): Promise<void> {
        if (this.stopped) return Promise.resolve()
        if (this.isDraining) {
            this.pending = true
            return Promise.resolve()
        }
        return this.drain()
    }

    /** Последовательно разбирает PROC_DIR порциями, пока там есть файлы. */
    private async drain(): Promise<void> {
        this.isDraining = true
        try {
            do {
                this.pending = false
                await this.processAvailable()
            } while (this.pending && !this.stopped)
        } catch (error) {
            this.logger.error(
                `Ошибка разбора очереди: ${getErrorMessage(error)}`
            )
        } finally {
            this.isDraining = false
        }
    }

    /** Обрабатывает подряд идущие порции, пока последняя не окажется неполной. */
    private async processAvailable(): Promise<void> {
        let passes = 0
        while (!this.stopped && passes < MAX_PASSES_PER_DRAIN) {
            passes++
            const processed = await this.processBatch()
            // Неполная порция означает, что очередь опустошена
            if (processed < this.batchSize) break
        }
    }

    /** Обрабатывает одну порцию файлов из PROC_DIR и возвращает её размер. */
    private async processBatch(): Promise<number> {
        let entries: string[]
        try {
            entries = await fsp.readdir(this.procDir)
        } catch (error) {
            this.logger.error(
                `Не удалось прочитать очередь ${this.procDir}: ${getErrorMessage(error)}`
            )
            return 0
        }
        if (entries.length === 0) return 0

        const batch = entries.slice(0, this.batchSize)
        for (const name of batch) {
            if (this.stopped) break
            await this.processFile(path.join(this.procDir, name))
        }
        return batch.length
    }

    private async processFile(filepath: string): Promise<void> {
        try {
            const result = await this.router.route(filepath)
            if (!result.success) {
                this.logger.error(
                    `Ошибка обработки файла: ${filepath} — ${result.error}`
                )
                await this.moveToErr(filepath)
            }
        } catch (error) {
            this.logger.error(
                `Неожиданная ошибка при обработке файла ${filepath}: ${getErrorMessage(error)}`
            )
            await this.moveToErr(filepath)
        }
    }

    /**
     * Перемещает файл в директорию ошибок, если он ещё на месте
     * (хендлер мог уже переместить его сам). Отсутствие файла (`ENOENT`)
     * не считается ошибкой и не логируется.
     */
    private async moveToErr(filepath: string): Promise<void> {
        try {
            const result = await moveErrFile(filepath, this.errDir)
            if (result.success || result.code === 'ENOENT') return
            this.logger.error(
                `Не удалось переместить файл в errDir: ${filepath} — ${result.error}`
            )
        } catch (error) {
            this.logger.error(
                `Ошибка перемещения файла в errDir ${filepath}: ${getErrorMessage(error)}`
            )
        }
    }
}
