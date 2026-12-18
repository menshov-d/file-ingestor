import * as fs from 'fs'
import * as path from 'path'
import { moveOkFile, moveErrFile, moveFileToDir } from '../utils/fileUtils'

describe('FileUtils', () => {
  const testDir = path.join(__dirname, 'test-files')
  const okDir = path.join(testDir, 'ok')
  const errDir = path.join(testDir, 'err')

  beforeEach(() => {
    if (fs.existsSync(testDir)) {
      fs.rmSync(testDir, { recursive: true, force: true })
    }
    fs.mkdirSync(testDir, { recursive: true })
    fs.mkdirSync(okDir, { recursive: true })
    fs.mkdirSync(errDir, { recursive: true })
  })

  afterEach(() => {
    if (fs.existsSync(testDir)) {
      fs.rmSync(testDir, { recursive: true, force: true })
    }
  })

  describe('moveOkFile', () => {
    it('должен перемещать файл в директорию OK с субдиректорией, в названии которой — дата', async () => {
      const testFile = path.join(testDir, 'test.txt')
      fs.writeFileSync(testFile, 'test content')

      const result = await moveOkFile(testFile, okDir)

      expect(result.success).toBe(true)
      expect(result.targetPath).toBeDefined()
      expect(fs.existsSync(result.targetPath!)).toBe(true)
      expect(fs.existsSync(testFile)).toBe(false)

      const dateStr = new Date().toISOString().slice(0, 10)
      expect(result.targetPath).toContain(dateStr)
    })

    it('должен возвращать ошибку для несуществующего файла', async () => {
      const result = await moveOkFile('/nonexistent/file.txt', okDir)
      expect(result.success).toBe(false)
      expect(result.error).toBeDefined()
    })
  })

  describe('moveErrFile', () => {
    it('должен перемещать файл в директорию ERR с субдиректорией, в названии которой — дата', async () => {
      const testFile = path.join(testDir, 'error.txt')
      fs.writeFileSync(testFile, 'error content')

      const result = await moveErrFile(testFile, errDir)

      expect(result.success).toBe(true)
      expect(result.targetPath).toBeDefined()
      expect(fs.existsSync(result.targetPath!)).toBe(true)
      expect(fs.existsSync(testFile)).toBe(false)
    })
  })

  describe('moveFileToDir', () => {
    it('должен перемещать файл плоско в целевую директорию и удалять исходник', async () => {
      const procDir = path.join(testDir, 'proc')
      const testFile = path.join(testDir, 'claim.txt')
      fs.writeFileSync(testFile, 'claim content')

      const result = await moveFileToDir(testFile, procDir)

      expect(result.success).toBe(true)
      expect(result.targetPath).toBe(path.join(procDir, 'claim.txt'))
      expect(fs.existsSync(result.targetPath!)).toBe(true)
      expect(fs.existsSync(testFile)).toBe(false)
    })

    it('должен создавать целевую директорию, если её нет', async () => {
      const procDir = path.join(testDir, 'nested', 'proc')
      const testFile = path.join(testDir, 'new.txt')
      fs.writeFileSync(testFile, 'x')

      const result = await moveFileToDir(testFile, procDir)

      expect(result.success).toBe(true)
      expect(fs.existsSync(procDir)).toBe(true)
    })

    it('должен возвращать ошибку с кодом ENOENT для несуществующего файла', async () => {
      const result = await moveFileToDir('/nonexistent/file.txt', path.join(testDir, 'proc'))
      expect(result.success).toBe(false)
      expect(result.error).toBeDefined()
      expect(result.code).toBe('ENOENT')
    })
  })
})
