import { describe, expect, it } from 'vitest'
import {
  evaluateMathExpression,
  isGenUiError,
  MAX_EXPR_LENGTH,
  parseMathExpression,
} from '../../src/core/index.ts'

describe('safe recursive-descent math expression parser and evaluator', () => {
  it('respects arithmetic precedence, right-associative power, and unary minus', () => {
    expect(evaluateMathExpression('2 + 3 * 4')).toBe(14)
    expect(evaluateMathExpression('(2 + 3) * 4')).toBe(20)
    expect(evaluateMathExpression('2 ^ 3 ^ 2')).toBe(512)
    expect(evaluateMathExpression('-x^2', { x: 3 })).toBe(-9)
    expect(evaluateMathExpression('(-x)^2', { x: 3 })).toBe(9)
    expect(evaluateMathExpression('2^-3')).toBeCloseTo(0.125, 12)
    expect(evaluateMathExpression('+5 - -3')).toBe(8)
  })

  it('supports scientific notation, constants, variables, and allowlisted math functions', () => {
    expect(evaluateMathExpression('1.5e2 + .5')).toBeCloseTo(150.5, 12)
    expect(evaluateMathExpression('sin(pi / 2) + cos(0) + log(e)')).toBeCloseTo(3, 12)
    expect(evaluateMathExpression('ln(exp(2.5)) + log10(1000) + sqrt(16)')).toBeCloseTo(9.5, 12)
    expect(evaluateMathExpression('min(abs(-7), max(2, 5)) + pow(2, 4)')).toBe(21)
    expect(evaluateMathExpression('atan2(1, 1) * 4')).toBeCloseTo(Math.PI, 12)
    expect(
      evaluateMathExpression('A*exp(-gamma*x)*cos(omega*x + phi)', {
        A: 2,
        gamma: 0.25,
        omega: 3,
        phi: 0,
        x: 0,
      }),
    ).toBeCloseTo(2, 12)
  })

  it('extracts sorted unique variables excluding built-in constants and function names', () => {
    const compiled = parseMathExpression('A * exp(-gamma * x) * cos(omega * x + pi) + e')
    expect(compiled.variables).toEqual(['A', 'gamma', 'omega', 'x'])
  })

  it('returns NaN cleanly for domain errors, division by zero, and missing variables', () => {
    expect(Number.isNaN(evaluateMathExpression('1 / x', { x: 0 }))).toBe(true)
    expect(Number.isNaN(evaluateMathExpression('sqrt(-1)'))).toBe(true)
    expect(Number.isNaN(evaluateMathExpression('log(-2)'))).toBe(true)
    expect(Number.isNaN(evaluateMathExpression('x + unknownVar', { x: 1 }))).toBe(true)
  })

  it('blocks XSS payloads, JS syntax, and non-math characters at tokenization time', () => {
    const payloads = [
      'alert(1)',
      '<script>alert(1)</script>',
      'x; process.exit(1)',
      'x = 2',
      'x[0]',
      '{"a":1}',
      '"hello"',
      '`${x}`',
      'x && y',
      'x ? 1 : 2',
    ]
    for (const expr of payloads) {
      expect(() => parseMathExpression(expr), expr).toThrow()
    }
  })

  it('blocks prototype pollution and JS global identifiers', () => {
    const forbidden = [
      '__proto__',
      'constructor',
      'prototype',
      'toString',
      'valueOf',
      'window',
      'document',
      'globalThis',
      'process',
      'require',
      'eval',
      'Function',
    ]
    for (const ident of forbidden) {
      expect(() => parseMathExpression(`${ident} + 1`), ident).toThrow()
    }
  })

  it('enforces DoS bounds on expression length, token count, AST nodes, and nesting depth', () => {
    const tooLong = 'x+'.repeat(MAX_EXPR_LENGTH) + '1'
    try {
      parseMathExpression(tooLong)
      expect.unreachable('should reject overly long expression')
    } catch (error) {
      expect(isGenUiError(error) && error.code === 'GENUI_EXPR_LIMIT').toBe(true)
    }

    const tooDeep = '('.repeat(30) + 'x' + ')'.repeat(30)
    try {
      parseMathExpression(tooDeep)
      expect.unreachable('should reject deep nesting')
    } catch (error) {
      expect(isGenUiError(error) && error.code === 'GENUI_EXPR_LIMIT').toBe(true)
    }

    const tooManyTokens = Array.from({ length: 70 }, () => '1').join('+')
    try {
      parseMathExpression(tooManyTokens)
      expect.unreachable('should reject token/node explosion')
    } catch (error) {
      expect(isGenUiError(error) && error.code === 'GENUI_EXPR_LIMIT').toBe(true)
    }
  })

  it('rejects wrong function arity, uncalled functions, empty strings, and implicit multiplication', () => {
    expect(() => parseMathExpression('')).toThrow()
    expect(() => parseMathExpression('   ')).toThrow()
    expect(() => parseMathExpression('sin(1, 2)')).toThrow(/expects 1 argument/)
    expect(() => parseMathExpression('min(1)')).toThrow(/expects 2 argument/)
    expect(() => parseMathExpression('sin + 1')).toThrow(/must be called with parentheses/)
    expect(() => parseMathExpression('2x')).toThrow(/explicit '\*'/)
    expect(() => parseMathExpression('1.2.3')).toThrow()
    expect(() => parseMathExpression('1e')).toThrow()
  })

  it('supports hyperbolic, inverse trig, rounding, and sign functions accurately', () => {
    expect(evaluateMathExpression('sinh(0) + cosh(0) + tanh(0)')).toBeCloseTo(1, 12)
    expect(evaluateMathExpression('asin(1) + acos(0)')).toBeCloseTo(Math.PI, 12)
    expect(evaluateMathExpression('atan(1) * 4')).toBeCloseTo(Math.PI, 12)
    expect(evaluateMathExpression('floor(2.9) + ceil(2.1) + round(2.5) + sign(-8)')).toBe(7)
    expect(evaluateMathExpression('tau / pi')).toBeCloseTo(2, 12)
  })

  it('rejects overly long identifiers and mismatched parentheses', () => {
    expect(() => parseMathExpression('a'.repeat(25))).toThrow()
    expect(() => parseMathExpression('(x + 1')).toThrow()
    expect(() => parseMathExpression('x + 1)')).toThrow()
    expect(() => parseMathExpression('sin()')).toThrow()
  })

  it('ignores non-finite or prototype-inherited entries when evaluating with a plain record', () => {
    const vars = Object.assign(Object.create({ inherited: 42 }), { x: 3, bad: Number.POSITIVE_INFINITY })
    expect(evaluateMathExpression('x * 2', vars)).toBe(6)
    expect(Number.isNaN(evaluateMathExpression('inherited + 1', vars))).toBe(true)
    expect(Number.isNaN(evaluateMathExpression('bad + 1', vars))).toBe(true)
  })
})
