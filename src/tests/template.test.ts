import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { TemplateHandler, COLLECTION } from '../handlers/template'
import { AppConfig } from '../config/config'

/** Фейковая коллекция, перехватывающая вызовы updateOne. */
function createFakeClient() {
    const updateOne = jest.fn().mockResolvedValue({ acknowledged: true })
    const collection = { updateOne }
    const db = { collection: jest.fn().mockReturnValue(collection) }
    const client = { db: jest.fn().mockReturnValue(db) }
    return { client: client as any, updateOne, db, collection }
}

/** Формирует строку CSV из 16 колонок. */
function makeRow(barcode: string): string {
    return [
        barcode, 'addr1', 'Lname', 'Fname', 'Sname',
        'saddr', 'sLname', 'sFname', 'sSname',
        '100', '200', '300', 'person', 'index', '00000', '00000000'
    ].join(';')
}

describe('TemplateHandler', () => {
    let workDir: string
    let okDir: string
    let errDir: string

    const config: AppConfig = {
        watchDir: '',
        okDir: '',
        errDir: '',
        procDir: '',
        mongoUri: 'mongodb://localhost:27017',
        mongoDbName: 'test',
        logDir: '',
        handlersConfig: ''
    }

    beforeEach(() => {
        workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'template-test-'))
        okDir = path.join(workDir, 'ok')
        errDir = path.join(workDir, 'err')
        config.watchDir = workDir
        config.okDir = okDir
        config.errDir = errDir
    })

    afterEach(() => {
        fs.rmSync(workDir, { recursive: true, force: true })
    })

    it('обрабатывает файл, пишет документы через $set и перемещает в OK', async () => {
        // 4 символа + 5 цифр (index) + 8 цифр (дата 12.01.2024)
        const filepath = path.join(workDir, 'abcd1234512012024.csv')
        fs.writeFileSync(filepath, [makeRow('111'), makeRow('222')].join('\n'))

        const { client, updateOne } = createFakeClient()
        const handler = new TemplateHandler(client, config)

        const result = await handler.process(filepath)

        expect(result.success).toBe(true)
        expect(result.recordsProcessed).toBe(2)
        expect(updateOne).toHaveBeenCalledTimes(2)
        const [filter, update] = updateOne.mock.calls[0]
        expect(filter).toEqual({ barcode: '111' })
        expect(update.$set).toBeDefined()
        expect(update.$set.index).toBe('12345')
        expect(update.$set.date).toBeInstanceOf(Date)
        expect(fs.existsSync(filepath)).toBe(false)
        expect(fs.existsSync(okDir)).toBe(true)
    })

    it('отклоняет файл с некорректным именем и перемещает в ERR', async () => {
        const filepath = path.join(workDir, 'badname.csv')
        fs.writeFileSync(filepath, makeRow('111'))

        const { client, updateOne } = createFakeClient()
        const handler = new TemplateHandler(client, config)

        const result = await handler.process(filepath)

        expect(result.success).toBe(false)
        expect(updateOne).not.toHaveBeenCalled()
        expect(fs.existsSync(errDir)).toBe(true)
    })

    it('отклоняет строку с неверным числом колонок', async () => {
        const filepath = path.join(workDir, 'abcd1234512012024.csv')
        fs.writeFileSync(filepath, '111;222;333')

        const { client } = createFakeClient()
        const handler = new TemplateHandler(client, config)

        const result = await handler.process(filepath)

        expect(result.success).toBe(false)
        expect(result.error).toContain('колонок')
    })

    it('использует коллекцию из константы', async () => {
        const filepath = path.join(workDir, 'abcd1234512012024.csv')
        fs.writeFileSync(filepath, makeRow('111'))

        const { client, collection } = createFakeClient()
        const handler = new TemplateHandler(client, config)
        await handler.process(filepath)

        expect(collection).toBeDefined()
        expect(COLLECTION).toBe('test')
    })
})
