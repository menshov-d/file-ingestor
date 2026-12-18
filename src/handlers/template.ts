import * as fs from 'fs'
import * as path from 'path'
import { MongoClient } from 'mongodb'
import { FileHandler, FileProcessingResult } from '../models/fileTypes'
import { moveOkFile, moveErrFile } from '../utils/fileUtils'
import { AppConfig } from '../config/config'
import { getErrorMessage } from '../utils/errors'

const fsp = fs.promises

/** Коллекция, в которую пишет хендлер. */
export const COLLECTION = 'test'

const COLUMNS = ['barcode', 'recAddr', 'recLname', 'recFname', 'recSname',
  'sndAddr', 'sndLname', 'sndFname', 'sndSname',
  'weight', 'value', 'sum', 'type', 'person', 'index', 'date']

/**
 * Строго разбирает дату из 8 цифр (ДДММГГГГ) и проверяет её корректность
 * (в том числе невозможные даты вроде 31.02).
 */
function parseDate(dateStr: string): Date {
  const day = parseInt(dateStr.slice(0, 2), 10)
  const month = parseInt(dateStr.slice(2, 4), 10)
  const year = parseInt(dateStr.slice(4, 8), 10)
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
      const index = filename.slice(4, 9)
      const dateStr = filename.slice(9, 17)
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
      const msg = getErrorMessage(error)
      await moveErrFile(filepath, this.config.errDir)
      return { success: false, error: msg }
    }
  }
}

export default TemplateHandler
