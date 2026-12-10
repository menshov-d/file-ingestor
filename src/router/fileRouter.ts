import * as path from 'path'
import { MongoClient } from 'mongodb'
import { FileHandler, FileProcessingResult } from '../models/fileTypes'
import { AppConfig } from '../config/config'

/** Разрешённые символы в имени хендлера (защита от path traversal). */
const SAFE_HANDLER_NAME = /^[a-z0-9_-]+$/i

export class FileRouter {
  private handlers: Map<string, FileHandler> = new Map()
  private patterns: Map<string, RegExp> = new Map()

  constructor(
    patterns: Record<string, string>,
    private client: MongoClient,
    private config: AppConfig
  ) {
    for (const [type, regex] of Object.entries(patterns)) {
      // Флаг 'i' — сопоставление имён файлов без учёта регистра
      this.patterns.set(type, new RegExp(regex, 'i'))
    }
  }

  async route(filepath: string): Promise<FileProcessingResult> {
    const filename = path.basename(filepath)
    const type = this.detectFileType(filename)
    if (!type) {
      return { success: false, error: `Неизвестный тип файла: ${filename}` }
    }
    if (!SAFE_HANDLER_NAME.test(type)) {
      return { success: false, error: `Недопустимый тип хендлера: ${type}` }
    }
    let handler = this.handlers.get(type)
    if (!handler) {
      const modPath = path.resolve(__dirname, `../handlers/${type}`)
      const mod = await import(modPath)
      handler = new (mod.default as new (
        client: MongoClient,
        config: AppConfig
      ) => FileHandler)(this.client, this.config)
      this.handlers.set(type, handler)
    }
    return handler.process(filepath)
  }

  private detectFileType(filename: string): string | null {
    for (const [type, pattern] of this.patterns) {
      if (pattern.test(filename)) return type
    }
    return null
  }
}
