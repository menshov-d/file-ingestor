import * as fs from 'fs'
import * as path from 'path'
import { MongoClient } from 'mongodb'
import { FileHandler, FileProcessingResult } from '../models/fileTypes'
import { moveOkFile, moveErrFile } from '../utils/fileUtils'
import { AppConfig } from '../config/config'

const fsp = fs.promises

/** Коллекция, в которую пишет хендлер (единственная в проекте). */
export const COLLECTION = 'test'

const COLUMNS = ['barcode', 'recAddr', 'recLname', 'recFname', 'recSname',
  'sndAddr', 'sndLname', 'sndFname', 'sndSname',
  'weight', 'value', 'sum', 'type', 'person', 'index', 'date']

/**
 * Ожидаемая структура имени файла: 4 любых символа, затем 5 цифр (index)
 * и 8 цифр (date в формате ДДММГГГГ). Допускается расширение файла.
 * Шаблон полностью анкорится, чтобы не пропускать лишние символы.
 */
const FILENAME_PATTERN = /^.{4}(\d{5})(\d{8})(?:\.[A-Za-z0-9]+)?$/

/**
 * Строго разбирает дату из 8 цифр (ДДММГГГГ) и проверяет её корректность
 * (в том числе невозможные даты вроде 31.02).
 */
function parseDate(dateStr: string): Date {
  const day = parseInt(dateStr.substr(0, 2), 10)
  const month = parseInt(dateStr.substr(2, 2), 10)
  const year = parseInt(dateStr.substr(4, 4), 10)
  const date = new Date(year, month - 1, day, 3, 0)
  if (
    date.getFullYear() !== year ||
    date.getMonth() !== month - 1 ||
    date.getDate() !== day
  ) {
    throw new Error(`Некорректная дата в имени файла: ${dateStr}`)
  }
  return date
}

export class TemplateHandler implements FileHandler {
  constructor(private client: MongoClient, private config: AppConfig) { }

  async process(filepath: string): Promise<FileProcessingResult> {
    const db = this.client.db(this.config.mongoDbName)
    const collection = db.collection(COLLECTION)
    try {
      const content = await fsp.readFile(filepath, 'utf-8')
      const rows = content
        .split(/\r?\n/)
        .filter(l => l.trim())
        .map(line => line.split(';').map(v => v.trim()))
      if (!rows.length) throw new Error('Файл пуст')

      const filename = path.basename(filepath)
      const match = filename.match(FILENAME_PATTERN)
      if (!match) {
        throw new Error(
          `Некорректное имя файла (ожидается шаблон «....NNNNNДДММГГГГ»): ${filename}`
        )
      }
      const index = match[1]
      const dateStr = match[2]
      const date = parseDate(dateStr)

      let processed = 0
      for (const [rowNumber, row] of rows.entries()) {
        if (row.length !== COLUMNS.length) {
          throw new Error(
            `Строка ${rowNumber + 1}: ожидается ${COLUMNS.length} колонок, получено ${row.length}`
          )
        }
        const dict: Record<string, string> = {}
        COLUMNS.forEach((col, i) => { dict[col] = row[i] ?? '' })
        if (!dict.barcode) {
          throw new Error(`Строка ${rowNumber + 1}: пустой barcode`)
        }

        // $set позволяет обновлять документ данными из нескольких файлов
        // (одна запись barcode — один документ), операция идемпотентна.
        await collection.updateOne(
          { barcode: dict.barcode },
          {
            $set: {
              barcode: dict.barcode,
              recAddr: dict.recAddr,
              recLname: dict.recLname,
              recFname: dict.recFname,
              recSname: dict.recSname,
              sndAddr: dict.sndAddr,
              sndLname: dict.sndLname,
              sndFname: dict.sndFname,
              sndSname: dict.sndSname,
              weight: dict.weight,
              value: dict.value,
              sum: dict.sum,
              person: dict.person,
              type: dict.type,
              index,
              date
            }
          },
          { upsert: true }
        )
        processed++
      }

      const moveResult = await moveOkFile(filepath, this.config.okDir)
      if (!moveResult.success) {
        throw new Error(`Не удалось переместить файл: ${moveResult.error}`)
      }
      return { success: true, recordsProcessed: processed }
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error)
      await moveErrFile(filepath, this.config.errDir)
      return { success: false, error: msg }
    }
  }
}

export default TemplateHandler
