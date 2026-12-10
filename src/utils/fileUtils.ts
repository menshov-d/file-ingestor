import * as fs from 'fs'
import * as path from 'path'

const fsp = fs.promises

/** Результат перемещения файла */
export interface FileMoveResult {
  success: boolean
  targetPath?: string
  error?: string
}

/** Создаёт директорию с датой (YYYY-MM-DD), если не существует */
async function ensureDateDir(dir: string, dateStr: string): Promise<string> {
  const dateDir = path.join(dir, dateStr)
  await fsp.mkdir(dateDir, { recursive: true })
  return dateDir
}

/** Форматирует дату как YYYY-MM-DD */
function formatDate(date: Date): string {
  const y = date.getFullYear()
  const m = String(date.getMonth() + 1).padStart(2, '0')
  const d = String(date.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

/**
 * Перемещает файл в директорию «успешно обработано».
 * Файл копируется в подпапку с текущей датой, затем удаляется исходный.
 */
export async function moveOkFile(filepath: string, okDir: string): Promise<FileMoveResult> {
  try {
    const dateDir = await ensureDateDir(okDir, formatDate(new Date()))
    const targetPath = path.join(dateDir, path.basename(filepath))
    await fsp.copyFile(filepath, targetPath)
    await fsp.unlink(filepath)
    return { success: true, targetPath }
  } catch (err) {
    return { success: false, error: err instanceof Error ? err.message : String(err) }
  }
}

/**
 * Перемещает файл в директорию «ошибки».
 * Аналогично moveOkFile, но в другую целевую директорию.
 */
export async function moveErrFile(filepath: string, errDir: string): Promise<FileMoveResult> {
  try {
    const dateDir = await ensureDateDir(errDir, formatDate(new Date()))
    const targetPath = path.join(dateDir, path.basename(filepath))
    await fsp.copyFile(filepath, targetPath)
    await fsp.unlink(filepath)
    return { success: true, targetPath }
  } catch (err) {
    return { success: false, error: err instanceof Error ? err.message : String(err) }
  }
}
