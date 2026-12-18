/**
 * Утилиты извлечения информации об ошибке, не полагающиеся на `instanceof Error`.
 *
 * Это важно из-за особенности тестовых окружений (например, Jest): каждый тест
 * выполняется в отдельном VM-контексте со своим конструктором `Error`, поэтому
 * ошибки, созданные нативным кодом Node (например, `fs`), не проходят проверку
 * `err instanceof Error`. Проверка по наличию свойств работает в любом контексте.
 */

/** Извлекает текст ошибки из произвольного исключения. */
export function getErrorMessage(err: unknown): string {
    if (err && typeof err === 'object' && 'message' in err) {
        const message = (err as { message?: unknown }).message
        if (typeof message === 'string') return message
    }
    return String(err)
}

/** Извлекает код ошибки файловой системы (например, `ENOENT`, `EXDEV`). */
export function getErrorCode(err: unknown): string | undefined {
    if (err && typeof err === 'object' && 'code' in err) {
        const code = (err as { code?: unknown }).code
        return typeof code === 'string' ? code : undefined
    }
    return undefined
}
