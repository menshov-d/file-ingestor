import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { FileProcessor } from '../processor/fileProcessor'
import { FileRouter } from '../router/fileRouter'

/**
 * Фейковый роутер: файлы `ok*` обрабатываются успешно (эмулируем перемещение
 * файла хендлером в OK), файлы `bad*` возвращают ошибку.
 */
function createFakeRouter() {
    const route = jest.fn(async (filepath: string) => {
        const name = path.basename(filepath)
        if (name.startsWith('ok')) {
            fs.unlinkSync(filepath) // хендлер успешно переместил файл в OK
            return { success: true, recordsProcessed: 1 }
        }
        return { success: false, error: 'ошибка' }
    })
    return { router: { route } as unknown as FileRouter, route }
}

/** Заглушка логгера. */
function createLogger() {
    return {
        info: jest.fn(),
        warn: jest.fn(),
        error: jest.fn(),
        debug: jest.fn(),
        close: jest.fn()
    } as any
}

describe('FileProcessor', () => {
    let workDir: string
    let procDir: string
    let errDir: string

    beforeEach(() => {
        workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'processor-test-'))
        procDir = path.join(workDir, 'proc')
        errDir = path.join(workDir, 'err')
        fs.mkdirSync(procDir, { recursive: true })
        fs.mkdirSync(errDir, { recursive: true })
    })

    afterEach(() => {
        fs.rmSync(workDir, { recursive: true, force: true })
    })

    it('обрабатывает все файлы очереди и убирает успешные из PROC_DIR', async () => {
        fs.writeFileSync(path.join(procDir, 'ok1.csv'), 'a')
        fs.writeFileSync(path.join(procDir, 'ok2.csv'), 'b')

        const { router, route } = createFakeRouter()
        const processor = new FileProcessor(procDir, errDir, router, createLogger(), 2)

        await processor.triggerDrain()

        expect(route).toHaveBeenCalledTimes(2)
        expect(fs.readdirSync(procDir)).toHaveLength(0)
    })

    it('переносит ошибочный файл в ERR', async () => {
        fs.writeFileSync(path.join(procDir, 'bad1.csv'), 'x')

        const { router, route } = createFakeRouter()
        const processor = new FileProcessor(procDir, errDir, router, createLogger(), 10)

        await processor.triggerDrain()

        expect(route).toHaveBeenCalledTimes(1)
        expect(fs.readdirSync(procDir)).toHaveLength(0)
        const errEntries = fs.readdirSync(errDir, { recursive: true }) as string[]
        expect(errEntries.some((entry) => entry.includes('bad1.csv'))).toBe(true)
    })

    it('обрабатывает больше файлов, чем размер батча, за несколько проходов', async () => {
        for (let i = 0; i < 5; i++) {
            fs.writeFileSync(path.join(procDir, `ok${i}.csv`), 'x')
        }

        const { router, route } = createFakeRouter()
        const processor = new FileProcessor(procDir, errDir, router, createLogger(), 2)

        await processor.triggerDrain()

        expect(route).toHaveBeenCalledTimes(5)
        expect(fs.readdirSync(procDir)).toHaveLength(0)
    })

    it('не запускает повторный проход, если очередь пуста', async () => {
        const { router, route } = createFakeRouter()
        const processor = new FileProcessor(procDir, errDir, router, createLogger(), 10)

        await processor.triggerDrain()

        expect(route).not.toHaveBeenCalled()
    })

    it('не логирует ошибку, если файл уже перемещён (ENOENT)', async () => {
        fs.writeFileSync(path.join(procDir, 'gone.csv'), 'x')
        const route = jest.fn(async (filepath: string) => {
            fs.unlinkSync(filepath) // хендлер уже сам убрал файл
            return { success: false, error: 'ошибка' }
        })
        const router = { route } as unknown as FileRouter
        const logger = createLogger()
        const processor = new FileProcessor(procDir, errDir, router, logger, 10)

        await processor.triggerDrain()

        // Логируется только ошибка обработки файла, но не ошибка переноса в errDir
        expect(logger.error).toHaveBeenCalledTimes(1)
        expect(logger.error.mock.calls[0][0]).toContain('Ошибка обработки файла')
        expect(fs.readdirSync(procDir)).toHaveLength(0)
    })
})
