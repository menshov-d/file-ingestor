import * as path from 'path'
import { MongoClient } from 'mongodb'
import { FileHandler, FileProcessingResult } from '../models/fileTypes'
import { AppConfig } from '../config/config'

/** Директория, из которой разрешено загружать хендлеры. */
const HANDLERS_DIR = path.resolve(__dirname, '../handlers')

/**
 * Разрешает путь к модулю хендлера и проверяет, что он не выходит за пределы
 * директории хендлеров (защита от path traversal). Возвращает `null`, если
 * итоговый путь небезопасен.
 */
export function resolveHandlerModulePath(type: string): string | null {
  const resolved = path.resolve(HANDLERS_DIR, type)
  const relative = path.relative(HANDLERS_DIR, resolved)
  if (
    relative === '' ||
    relative === '..' ||
    relative.startsWith('..' + path.sep) ||
    path.isAbsolute(relative)
  ) {
    return null
  }
  return resolved
}

export class FileRouter {
  private handlers: Map<string, FileHandler> = new Map()
  private patterns: Map<string, RegExp> = new Map()

  constructor(
    patterns: Record<string, string>,
    private client: MongoClient,
    private config: AppConfig
  ) {
    for (const [type, regex] of Object.entries(patterns)) {
      this.patterns.set(type, new RegExp(regex, 'i'))
    }
  }

  async route(filepath: string): Promise<FileProcessingResult> {
    const filename = path.basename(filepath)
    const type = this.detectFileType(filename)
    if (!type) {
      return { success: false, error: `Неизвестный тип файла: ${filename}` }
    }
    let handler = this.handlers.get(type)
    if (!handler) {
      const modPath = resolveHandlerModulePath(type)
      if (!modPath) {
        return { success: false, error: `Недопустимый путь хендлера: ${type}` }
      }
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
