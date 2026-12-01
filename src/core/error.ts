/**
 * Typed domain errors for `@louisultra/dsh-genui`.
 *
 * @module @louisultra/dsh-genui/core
 */

export type GenUiErrorCode =
  | 'GENUI_SCHEMA_INVALID'
  | 'GENUI_EXPR_SYNTAX'
  | 'GENUI_EXPR_LIMIT'
  | 'GENUI_EXPR_UNDECLARED_VAR'
  | 'GENUI_PROGRESS_INVALID'
  | 'GENUI_WORKSPACE_ESCAPE'
  | 'GENUI_INVALID_PATH'
  | 'GENUI_NOT_FOUND'
  | 'GENUI_ALREADY_EXISTS'
  | 'GENUI_IO'

export class GenUiError extends Error {
  readonly code: GenUiErrorCode

  constructor(message: string, code: GenUiErrorCode, options?: { readonly cause?: unknown }) {
    super(message, options)
    this.name = 'GenUiError'
    this.code = code
  }
}

export function isGenUiError(error: unknown): error is GenUiError {
  return error instanceof GenUiError
}

export function isErrnoCode(error: unknown, code: string): boolean {
  return typeof error === 'object' && error !== null && (error as { code?: unknown }).code === code
}
