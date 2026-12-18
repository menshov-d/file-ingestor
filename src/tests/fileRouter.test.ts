import { FileRouter, resolveHandlerModulePath } from '../router/fileRouter'
import { AppConfig } from '../config/config'

const fakeConfig: AppConfig = {
  watchDir: './input',
  okDir: './output/ok',
  errDir: './output/err',
  procDir: './output/proc',
  mongoUri: 'mongodb://localhost:27017',
  mongoDbName: 'test',
  logDir: './logs',
  handlersConfig: './src/config/fileHandlers.json'
}

describe('FileRouter', () => {
  const patterns: Record<string, string> = {
    template: '^[A-Z0-9]*\\.txt$'
  }

  let router: FileRouter

  beforeEach(() => {
    router = new FileRouter(patterns, null as any, fakeConfig)
  })

  describe('detectFileType', () => {
    it('должен распознавать тип шаблона', () => {
      expect(router['detectFileType']('ABC123.TXT')).toBe('template')
      expect(router['detectFileType']('XYZ.txt')).toBe('template')
    })

    it('должен возвращать значение null для неизвестных файлов', () => {
      expect(router['detectFileType']('random.pdf')).toBeNull()
    })
  })

  describe('route', () => {
    it('должен возвращать ошибку для неизвестного типа файла', async () => {
      const result = await router.route('/test/random.pdf')
      expect(result.success).toBe(false)
      expect(result.error).toContain('Неизвестный тип файла')
    })

    it('должен отклонять выход за пределы директории хендлеров (path traversal)', async () => {
      const unsafeRouter = new FileRouter(
        { '../evil': '^evil\\.txt$' },
        null as any,
        fakeConfig
      )
      const result = await unsafeRouter.route('/test/evil.txt')
      expect(result.success).toBe(false)
      expect(result.error).toContain('Недопустимый путь хендлера')
    })
  })

  describe('resolveHandlerModulePath', () => {
    it('возвращает путь внутри директории хендлеров', () => {
      const resolved = resolveHandlerModulePath('template')
      expect(resolved).not.toBeNull()
      expect(resolved!.replace(/\\/g, '/')).toContain('/handlers/template')
    })

    it('возвращает null при выходе за пределы директории (path traversal)', () => {
      expect(resolveHandlerModulePath('../evil')).toBeNull()
      expect(resolveHandlerModulePath('../../etc/passwd')).toBeNull()
    })

    it('возвращает null для абсолютного пути', () => {
      expect(resolveHandlerModulePath('/etc/passwd')).toBeNull()
    })
  })
})
