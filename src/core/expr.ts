/**
 * Pure TypeScript recursive-descent safe mathematical expression parser and evaluator.
 *
 * Security invariants:
 *   - ZERO `eval`, ZERO `Function` constructor, ZERO dynamic code generation.
 *   - Strict character allowlist at tokenization time (blocks XSS, quotes, semicolons, brackets).
 *   - Strict identifier blocklist + `Map`-backed lookup (prevents prototype pollution).
 *   - Hard bounds on input length, token count, AST node count, and recursion depth (prevents DoS).
 *   - Pure arithmetic & allowlisted `Math.*` functions only.
 *
 * Supported grammar:
 *   - Binary operators: `+`, `-`, `*`, `/`, `^` (right-associative)
 *   - Unary operators: `+`, `-` (`-x^2` parses as `-(x^2)`; `2^-3` parses as `2^(-3)`)
 *   - Constants: `pi`, `e`, `tau`
 *   - Functions (1-arg): `sin`, `cos`, `tan`, `asin`, `acos`, `atan`, `sinh`, `cosh`,
 *     `tanh`, `exp`, `log`, `ln`, `log10`, `sqrt`, `abs`, `floor`, `ceil`, `round`, `sign`
 *   - Functions (2-arg): `min`, `max`, `pow`, `atan2`
 *   - Variables: `x` and named slider identifiers matching `/^[A-Za-z][A-Za-z0-9_]{0,23}$/`
 *
 * @module @louisultra/dsh-genui/core
 */
import { GenUiError } from './error.ts'

export const MAX_EXPR_LENGTH = 256
export const MAX_EXPR_TOKENS = 128
export const MAX_EXPR_NODES = 128
export const MAX_EXPR_DEPTH = 24

const IDENT_REGEX = /^[A-Za-z][A-Za-z0-9_]{0,23}$/

export const MATH_CONSTANTS: ReadonlyMap<string, number> = new Map<string, number>([
  ['pi', Math.PI],
  ['e', Math.E],
  ['tau', Math.PI * 2],
])

interface FunctionSpec {
  readonly arity: 1 | 2
  readonly fn: (...args: number[]) => number
}

const MATH_FUNCTIONS: ReadonlyMap<string, FunctionSpec> = new Map<string, FunctionSpec>([
  ['sin', { arity: 1, fn: (a) => Math.sin(a) }],
  ['cos', { arity: 1, fn: (a) => Math.cos(a) }],
  ['tan', { arity: 1, fn: (a) => Math.tan(a) }],
  ['asin', { arity: 1, fn: (a) => Math.asin(a) }],
  ['acos', { arity: 1, fn: (a) => Math.acos(a) }],
  ['atan', { arity: 1, fn: (a) => Math.atan(a) }],
  ['sinh', { arity: 1, fn: (a) => Math.sinh(a) }],
  ['cosh', { arity: 1, fn: (a) => Math.cosh(a) }],
  ['tanh', { arity: 1, fn: (a) => Math.tanh(a) }],
  ['exp', { arity: 1, fn: (a) => Math.exp(a) }],
  ['log', { arity: 1, fn: (a) => Math.log(a) }],
  ['ln', { arity: 1, fn: (a) => Math.log(a) }],
  ['log10', { arity: 1, fn: (a) => Math.log10(a) }],
  ['sqrt', { arity: 1, fn: (a) => Math.sqrt(a) }],
  ['abs', { arity: 1, fn: (a) => Math.abs(a) }],
  ['floor', { arity: 1, fn: (a) => Math.floor(a) }],
  ['ceil', { arity: 1, fn: (a) => Math.ceil(a) }],
  ['round', { arity: 1, fn: (a) => Math.round(a) }],
  ['sign', { arity: 1, fn: (a) => Math.sign(a) }],
  ['min', { arity: 2, fn: (a, b) => Math.min(a, b) }],
  ['max', { arity: 2, fn: (a, b) => Math.max(a, b) }],
  ['pow', { arity: 2, fn: (a, b) => Math.pow(a, b) }],
  ['atan2', { arity: 2, fn: (a, b) => Math.atan2(a, b) }],
])

export const FORBIDDEN_IDENTIFIERS: ReadonlySet<string> = new Set([
  '__proto__',
  'constructor',
  'prototype',
  'toString',
  'valueOf',
  'hasOwnProperty',
  'window',
  'document',
  'globalThis',
  'global',
  'process',
  'require',
  'import',
  'eval',
  'Function',
  'fetch',
])

export function isAllowedMathFunction(name: string): boolean {
  return MATH_FUNCTIONS.has(name)
}

export function isReservedMathConstant(name: string): boolean {
  return MATH_CONSTANTS.has(name)
}

export function isValidVariableIdentifier(name: string): boolean {
  return (
    IDENT_REGEX.test(name) &&
    !FORBIDDEN_IDENTIFIERS.has(name) &&
    !MATH_CONSTANTS.has(name) &&
    !MATH_FUNCTIONS.has(name)
  )
}

type Token =
  | { readonly kind: 'number'; readonly value: number; readonly pos: number }
  | { readonly kind: 'ident'; readonly name: string; readonly pos: number }
  | { readonly kind: 'op'; readonly op: '+' | '-' | '*' | '/' | '^'; readonly pos: number }
  | { readonly kind: 'lparen'; readonly pos: number }
  | { readonly kind: 'rparen'; readonly pos: number }
  | { readonly kind: 'comma'; readonly pos: number }
  | { readonly kind: 'eof'; readonly pos: number }

export type MathAstNode =
  | { readonly kind: 'number'; readonly value: number }
  | { readonly kind: 'var'; readonly name: string }
  | { readonly kind: 'unary'; readonly op: '+' | '-'; readonly operand: MathAstNode }
  | { readonly kind: 'binary'; readonly op: '+' | '-' | '*' | '/' | '^'; readonly left: MathAstNode; readonly right: MathAstNode }
  | { readonly kind: 'call'; readonly name: string; readonly args: readonly MathAstNode[] }

export interface CompiledMathExpression {
  readonly source: string
  readonly ast: MathAstNode
  readonly variables: readonly string[]
  readonly nodeCount: number
}

function isDigit(ch: string): boolean {
  return ch >= '0' && ch <= '9'
}

function isAlpha(ch: string): boolean {
  return (ch >= 'a' && ch <= 'z') || (ch >= 'A' && ch <= 'Z')
}

function isIdentChar(ch: string): boolean {
  return isAlpha(ch) || isDigit(ch) || ch === '_'
}

function tokenize(source: string): Token[] {
  if (typeof source !== 'string') {
    throw new GenUiError('math expression must be a string', 'GENUI_EXPR_SYNTAX')
  }
  const trimmed = source.trim()
  if (trimmed.length === 0) {
    throw new GenUiError('math expression cannot be empty', 'GENUI_EXPR_SYNTAX')
  }
  if (source.length > MAX_EXPR_LENGTH) {
    throw new GenUiError(
      `math expression exceeds maximum length of ${MAX_EXPR_LENGTH} characters (got ${source.length})`,
      'GENUI_EXPR_LIMIT',
    )
  }

  const tokens: Token[] = []
  let i = 0
  const len = source.length

  while (i < len) {
    const ch = source[i]!
    if (ch === ' ' || ch === '\t' || ch === '\r' || ch === '\n') {
      i += 1
      continue
    }

    if (tokens.length >= MAX_EXPR_TOKENS) {
      throw new GenUiError(
        `math expression exceeds maximum token count of ${MAX_EXPR_TOKENS}`,
        'GENUI_EXPR_LIMIT',
      )
    }

    if (isDigit(ch) || ch === '.') {
      const start = i
      let hasDigits = false
      while (i < len && isDigit(source[i]!)) {
        hasDigits = true
        i += 1
      }
      if (i < len && source[i] === '.') {
        i += 1
        while (i < len && isDigit(source[i]!)) {
          hasDigits = true
          i += 1
        }
      }
      if (!hasDigits) {
        throw new GenUiError(`invalid numeric literal at position ${start}`, 'GENUI_EXPR_SYNTAX')
      }
      if (i < len && source[i] === '.') {
        throw new GenUiError(`unexpected '.' in numeric literal at position ${i}`, 'GENUI_EXPR_SYNTAX')
      }
      if (i < len && (source[i] === 'e' || source[i] === 'E')) {
        const expStart = i
        i += 1
        if (i < len && (source[i] === '+' || source[i] === '-')) {
          i += 1
        }
        let expDigits = false
        while (i < len && isDigit(source[i]!)) {
          expDigits = true
          i += 1
        }
        if (!expDigits) {
          throw new GenUiError(`incomplete exponent in numeric literal at position ${expStart}`, 'GENUI_EXPR_SYNTAX')
        }
      }
      const raw = source.slice(start, i)
      const value = Number(raw)
      if (!Number.isFinite(value)) {
        throw new GenUiError(`numeric literal ${JSON.stringify(raw)} is not finite`, 'GENUI_EXPR_SYNTAX')
      }
      tokens.push({ kind: 'number', value, pos: start })
      continue
    }

    if (isAlpha(ch)) {
      const start = i
      while (i < len && isIdentChar(source[i]!)) {
        i += 1
      }
      const name = source.slice(start, i)
      if (name.length > 24) {
        throw new GenUiError(`identifier ${JSON.stringify(name)} exceeds 24 characters`, 'GENUI_EXPR_LIMIT')
      }
      if (FORBIDDEN_IDENTIFIERS.has(name)) {
        throw new GenUiError(`forbidden identifier ${JSON.stringify(name)} at position ${start}`, 'GENUI_EXPR_SYNTAX')
      }
      tokens.push({ kind: 'ident', name, pos: start })
      continue
    }

    if (ch === '+' || ch === '-' || ch === '*' || ch === '/' || ch === '^') {
      tokens.push({ kind: 'op', op: ch, pos: i })
      i += 1
      continue
    }
    if (ch === '(') {
      tokens.push({ kind: 'lparen', pos: i })
      i += 1
      continue
    }
    if (ch === ')') {
      tokens.push({ kind: 'rparen', pos: i })
      i += 1
      continue
    }
    if (ch === ',') {
      tokens.push({ kind: 'comma', pos: i })
      i += 1
      continue
    }

    throw new GenUiError(`unsupported character ${JSON.stringify(ch)} at position ${i}`, 'GENUI_EXPR_SYNTAX')
  }

  tokens.push({ kind: 'eof', pos: len })
  return tokens
}

export function parseMathExpression(source: string): CompiledMathExpression {
  const tokens = tokenize(source)
  let index = 0
  let nodeCount = 0
  const variables = new Set<string>()

  const peek = (): Token => tokens[index] ?? { kind: 'eof', pos: source.length }
  const consume = (): Token => {
    const token = peek()
    if (token.kind !== 'eof') index += 1
    return token
  }

  const bumpNode = (): void => {
    nodeCount += 1
    if (nodeCount > MAX_EXPR_NODES) {
      throw new GenUiError(`math expression exceeds maximum AST node budget of ${MAX_EXPR_NODES}`, 'GENUI_EXPR_LIMIT')
    }
  }

  const checkDepth = (depth: number): void => {
    if (depth > MAX_EXPR_DEPTH) {
      throw new GenUiError(`math expression exceeds maximum nesting depth of ${MAX_EXPR_DEPTH}`, 'GENUI_EXPR_LIMIT')
    }
  }

  const parseAdditive = (depth: number): MathAstNode => {
    checkDepth(depth)
    let left = parseMultiplicative(depth + 1)
    for (;;) {
      const next = peek()
      if (next.kind === 'op' && (next.op === '+' || next.op === '-')) {
        consume()
        const right = parseMultiplicative(depth + 1)
        bumpNode()
        left = { kind: 'binary', op: next.op, left, right }
      } else {
        break
      }
    }
    return left
  }

  const parseMultiplicative = (depth: number): MathAstNode => {
    checkDepth(depth)
    let left = parseUnary(depth + 1)
    for (;;) {
      const next = peek()
      if (next.kind === 'op' && (next.op === '*' || next.op === '/')) {
        consume()
        const right = parseUnary(depth + 1)
        bumpNode()
        left = { kind: 'binary', op: next.op, left, right }
      } else {
        break
      }
    }
    return left
  }

  const parseUnary = (depth: number): MathAstNode => {
    checkDepth(depth)
    const next = peek()
    if (next.kind === 'op' && (next.op === '+' || next.op === '-')) {
      consume()
      const operand = parseUnary(depth + 1)
      bumpNode()
      return { kind: 'unary', op: next.op, operand }
    }
    return parsePower(depth + 1)
  }

  const parsePower = (depth: number): MathAstNode => {
    checkDepth(depth)
    const base = parsePrimary(depth + 1)
    const next = peek()
    if (next.kind === 'op' && next.op === '^') {
      consume()
      const exponent = parseUnary(depth + 1)
      bumpNode()
      return { kind: 'binary', op: '^', left: base, right: exponent }
    }
    return base
  }

  const parsePrimary = (depth: number): MathAstNode => {
    checkDepth(depth)
    const token = peek()
    if (token.kind === 'number') {
      consume()
      bumpNode()
      return { kind: 'number', value: token.value }
    }
    if (token.kind === 'ident') {
      consume()
      if (peek().kind === 'lparen') {
        const spec = MATH_FUNCTIONS.get(token.name)
        if (spec === undefined) {
          throw new GenUiError(`unknown function ${JSON.stringify(token.name)} at position ${token.pos}`, 'GENUI_EXPR_SYNTAX')
        }
        consume() // '('
        const args: MathAstNode[] = []
        if (peek().kind !== 'rparen') {
          args.push(parseAdditive(depth + 1))
          while (peek().kind === 'comma') {
            consume()
            args.push(parseAdditive(depth + 1))
          }
        }
        const closing = consume()
        if (closing.kind !== 'rparen') {
          throw new GenUiError(`expected ')' after arguments to ${token.name}() at position ${closing.pos}`, 'GENUI_EXPR_SYNTAX')
        }
        if (args.length !== spec.arity) {
          throw new GenUiError(
            `function ${token.name}() expects ${spec.arity} argument(s), got ${args.length}`,
            'GENUI_EXPR_SYNTAX',
          )
        }
        bumpNode()
        return { kind: 'call', name: token.name, args }
      }

      const constant = MATH_CONSTANTS.get(token.name)
      if (constant !== undefined) {
        bumpNode()
        return { kind: 'number', value: constant }
      }
      if (MATH_FUNCTIONS.has(token.name)) {
        throw new GenUiError(
          `function ${JSON.stringify(token.name)} at position ${token.pos} must be called with parentheses`,
          'GENUI_EXPR_SYNTAX',
        )
      }
      variables.add(token.name)
      bumpNode()
      return { kind: 'var', name: token.name }
    }
    if (token.kind === 'lparen') {
      consume()
      const inner = parseAdditive(depth + 1)
      const closing = consume()
      if (closing.kind !== 'rparen') {
        throw new GenUiError(`expected ')' at position ${closing.pos}`, 'GENUI_EXPR_SYNTAX')
      }
      return inner
    }
    throw new GenUiError(`unexpected token ${token.kind} at position ${token.pos}`, 'GENUI_EXPR_SYNTAX')
  }

  const ast = parseAdditive(0)
  const trailing = peek()
  if (trailing.kind !== 'eof') {
    const hint = trailing.kind === 'ident' || trailing.kind === 'lparen'
      ? " (use explicit '*' for multiplication)"
      : ''
    throw new GenUiError(`unexpected token ${trailing.kind} at position ${trailing.pos}${hint}`, 'GENUI_EXPR_SYNTAX')
  }

  return {
    source,
    ast,
    variables: [...variables].sort(),
    nodeCount,
  }
}

function evalNode(node: MathAstNode, vars: ReadonlyMap<string, number>): number {
  switch (node.kind) {
    case 'number':
      return node.value
    case 'var': {
      const value = vars.get(node.name)
      return value !== undefined && Number.isFinite(value) ? value : Number.NaN
    }
    case 'unary': {
      const value = evalNode(node.operand, vars)
      return node.op === '-' ? -value : value
    }
    case 'binary': {
      const left = evalNode(node.left, vars)
      const right = evalNode(node.right, vars)
      if (!Number.isFinite(left) || !Number.isFinite(right)) return Number.NaN
      let result: number
      switch (node.op) {
        case '+':
          result = left + right
          break
        case '-':
          result = left - right
          break
        case '*':
          result = left * right
          break
        case '/':
          result = right === 0 ? Number.NaN : left / right
          break
        case '^':
          result = Math.pow(left, right)
          break
      }
      return Number.isFinite(result) ? result : Number.NaN
    }
    case 'call': {
      const spec = MATH_FUNCTIONS.get(node.name)
      if (spec === undefined) return Number.NaN
      const evaluated = node.args.map(arg => evalNode(arg, vars))
      if (evaluated.some(v => !Number.isFinite(v))) return Number.NaN
      const result = spec.fn(...evaluated)
      return Number.isFinite(result) ? result : Number.NaN
    }
  }
}

export function evaluateCompiledExpression(
  compiled: CompiledMathExpression,
  variables: ReadonlyMap<string, number> | Readonly<Record<string, number>>,
): number {
  let map: ReadonlyMap<string, number>
  if (variables instanceof Map) {
    map = variables
  } else {
    const safe = new Map<string, number>()
    for (const [key, value] of Object.entries(variables)) {
      if (typeof value === 'number' && Number.isFinite(value)) {
        safe.set(key, value)
      }
    }
    map = safe
  }
  const value = evalNode(compiled.ast, map)
  return Number.isFinite(value) ? value : Number.NaN
}

export function evaluateMathExpression(
  source: string,
  variables: ReadonlyMap<string, number> | Readonly<Record<string, number>> = {},
): number {
  const compiled = parseMathExpression(source)
  return evaluateCompiledExpression(compiled, variables)
}
