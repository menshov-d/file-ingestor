/**
 * Результат обработки файла
 */
export interface FileProcessingResult {
  success: boolean
  error?: string
  recordsProcessed?: number
}

/**
 * Интерфейс для хендлера файлов
 */
export interface FileHandler {
  process(filepath: string): Promise<FileProcessingResult>
}
