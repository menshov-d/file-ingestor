import * as fs from 'fs'
import * as path from 'path'
import { getErrorCode, getErrorMessage } from './errors'

const fsp = fs.promises

/** Результат перемещения файла */
export interface FileMoveResult {
  success: boolean
  targetPath?: string
  error?: string
  /** Код ошибки файловой системы (например, `ENOENT`, если файла уже нет). */
  code?: string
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
    return { success: false, error: getErrorMessage(err), code: getErrorCode(err) }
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
    return { success: false, error: getErrorMessage(err), code: getErrorCode(err) }
  }
}

/**
 * Перемещает файл в целевую директорию «плоско» (без подпапки с датой).
 *
 * Сначала выполняется атомарный `rename` (в пределах одной файловой системы) —
 * именно он используется как «claim»: файл мгновенно исчезает из исходной
 * директории, что защищает от повторной обработки. Если исходная и целевая
 * директории на разных томах (`EXDEV`), выполняется откат на копирование
 * с последующим удалением исходника.
 */
export async function moveFileToDir(filepath: string, targetDir: string): Promise<FileMoveResult> {
  try {
    await fsp.mkdir(targetDir, { recursive: true })
    const targetPath = path.join(targetDir, path.basename(filepath))
    try {
      await fsp.rename(filepath, targetPath)
    } catch (err) {
      if (getErrorCode(err) === 'EXDEV') {
        await fsp.copyFile(filepath, targetPath)
        await fsp.unlink(filepath)
      } else {
        throw err
      }
    }
    return { success: true, targetPath }
  } catch (err) {
    return { success: false, error: getErrorMessage(err), code: getErrorCode(err) }
  }
}
