/**
 * Strict declarative JSON schema validator and normalizer for the four GenUI widget kinds:
 *   - `quiz`: single-choice, multi-choice, and short self-check cards with hints and explanations
 *   - `plotter`: interactive parameter-slider mathematical/physics SVG curve playground
 *   - `walkthrough`: step-by-step expandable derivation/proof walkthrough with checkpoints
 *   - `flashcards`: flip-card study deck with spaced self-rating persistence
 *
 * ZERO `eval`, ZERO raw HTML/script execution fields.
 *
 * @module @louisultra/dsh-genui/core
 */
import { GenUiError } from './error.ts'
import { isValidVariableIdentifier, parseMathExpression } from './expr.ts'

export const GENUI_SCHEMA_VERSION = '1.0' as const

export type WidgetKind = 'quiz' | 'plotter' | 'walkthrough' | 'flashcards'

export const DEFAULT_CURVE_COLORS: readonly string[] = [
  '#0072B2',
  '#D55E00',
  '#009E73',
  '#CC79A7',
  '#E69F00',
  '#56B4E9',
]

const SLUG_REGEX = /^[a-z0-9][a-z0-9_-]{0,63}$/
const HEX_COLOR_REGEX = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/

export type FlashcardRating = 'again' | 'hard' | 'good'

export interface FlashcardProgressEntry {
  readonly rating: FlashcardRating
  readonly reviews: number
  readonly streak: number
  readonly nextIntervalDays: number
  readonly lastReviewedAt: string
}

export interface QuizProgressState {
  readonly kind: 'quiz'
  readonly attempts: number
  readonly lastInteractedAt: string
  readonly score: number
  readonly maxScore: number
  readonly percent: number
  readonly passed: boolean
  readonly answers: Readonly<Record<string, string | readonly string[]>>
  readonly results: Readonly<Record<string, boolean>>
}

export interface FlashcardsProgressState {
  readonly kind: 'flashcards'
  readonly attempts: number
  readonly lastInteractedAt: string
  readonly ratings: Readonly<Record<string, FlashcardProgressEntry>>
  readonly summary: {
    readonly total: number
    readonly reviewed: number
    readonly mastered: number
    readonly dueAgain: number
  }
}

export interface WalkthroughProgressState {
  readonly kind: 'walkthrough'
  readonly attempts: number
  readonly lastInteractedAt: string
  readonly revealedCount: number
  readonly completedCheckpoints: readonly string[]
  readonly completed: boolean
}

export interface PlotterProgressState {
  readonly kind: 'plotter'
  readonly attempts: number
  readonly lastInteractedAt: string
  readonly sliderValues: Readonly<Record<string, number>>
}

export type WidgetProgressState =
  | QuizProgressState
  | FlashcardsProgressState
  | WalkthroughProgressState
  | PlotterProgressState

export interface GenUiWidgetBase {
  readonly schemaVersion: typeof GENUI_SCHEMA_VERSION
  readonly id: string
  readonly kind: WidgetKind
  readonly title: string
  readonly description?: string
  readonly subject?: string
  readonly tags?: readonly string[]
  readonly createdAt?: string
  readonly updatedAt?: string
}

export interface QuizOption {
  readonly id: string
  readonly text: string
}

export interface QuizQuestion {
  readonly id: string
  readonly type: 'single' | 'multi' | 'short'
  readonly prompt: string
  readonly options?: readonly QuizOption[]
  readonly answer: string | readonly string[]
  readonly acceptableAnswers?: readonly string[]
  readonly caseSensitive?: boolean
  readonly hint?: string
  readonly explanation: string
  readonly points: number
}

export interface QuizWidget extends GenUiWidgetBase {
  readonly kind: 'quiz'
  readonly questions: readonly QuizQuestion[]
  readonly passingScore: number
  readonly progress?: QuizProgressState
}

export interface PlotterSlider {
  readonly name: string
  readonly label: string
  readonly min: number
  readonly max: number
  readonly step: number
  readonly value: number
  readonly unit?: string
}

export interface PlotterCurve {
  readonly id: string
  readonly label: string
  readonly expression: string
  readonly color: string
  readonly dashed: boolean
}

export interface PlotterAnnotation {
  readonly x: number
  readonly label: string
}

export interface PlotterWidget extends GenUiWidgetBase {
  readonly kind: 'plotter'
  readonly xLabel: string
  readonly yLabel: string
  readonly xDomain: readonly [number, number]
  readonly yDomain?: readonly [number, number]
  readonly samples: number
  readonly showGrid: boolean
  readonly sliders: readonly PlotterSlider[]
  readonly curves: readonly PlotterCurve[]
  readonly annotations?: readonly PlotterAnnotation[]
  readonly progress?: PlotterProgressState
}

export interface WalkthroughCheckpoint {
  readonly prompt: string
  readonly answer: string
}

export interface WalkthroughStep {
  readonly id: string
  readonly title: string
  readonly body: string
  readonly formula?: string
  readonly note?: string
  readonly checkpoint?: WalkthroughCheckpoint
}

export interface WalkthroughWidget extends GenUiWidgetBase {
  readonly kind: 'walkthrough'
  readonly goal: string
  readonly prerequisites?: readonly string[]
  readonly steps: readonly WalkthroughStep[]
  readonly conclusion?: string
  readonly progress?: WalkthroughProgressState
}

export interface FlashcardItem {
  readonly id: string
  readonly front: string
  readonly back: string
  readonly hint?: string
  readonly tag?: string
}

export interface FlashcardsWidget extends GenUiWidgetBase {
  readonly kind: 'flashcards'
  readonly cards: readonly FlashcardItem[]
  readonly progress?: FlashcardsProgressState
}

export type GenUiWidget = QuizWidget | PlotterWidget | WalkthroughWidget | FlashcardsWidget

export interface ValidationIssue {
  readonly path: string
  readonly message: string
}

export interface WidgetValidationResult {
  readonly valid: boolean
  readonly widget?: GenUiWidget
  readonly errors: readonly ValidationIssue[]
  readonly warnings: readonly ValidationIssue[]
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function readNonEmptyString(
  obj: Record<string, unknown>,
  key: string,
  path: string,
  maxLen: number,
  errors: ValidationIssue[],
): string | undefined {
  const val = obj[key]
  if (typeof val !== 'string' || val.trim().length === 0) {
    errors.push({ path, message: `expected non-empty string for ${key}` })
    return undefined
  }
  const trimmed = val.trim()
  if (trimmed.length > maxLen) {
    errors.push({ path, message: `${key} exceeds maximum length of ${maxLen} characters` })
    return undefined
  }
  return trimmed
}

function readOptionalString(
  obj: Record<string, unknown>,
  key: string,
  path: string,
  maxLen: number,
  errors: ValidationIssue[],
): string | undefined {
  const val = obj[key]
  if (val === undefined) return undefined
  if (typeof val !== 'string') {
    errors.push({ path, message: `expected string for ${key}` })
    return undefined
  }
  const trimmed = val.trim()
  if (trimmed.length === 0) return undefined
  if (trimmed.length > maxLen) {
    errors.push({ path, message: `${key} exceeds maximum length of ${maxLen} characters` })
    return undefined
  }
  return trimmed
}

function readFiniteNumber(
  value: unknown,
  path: string,
  errors: ValidationIssue[],
): number | undefined {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    errors.push({ path, message: 'expected finite number' })
    return undefined
  }
  return value
}

function readDomain(
  value: unknown,
  path: string,
  errors: ValidationIssue[],
): readonly [number, number] | undefined {
  if (!Array.isArray(value) || value.length !== 2) {
    errors.push({ path, message: 'expected 2-element numeric tuple [min, max]' })
    return undefined
  }
  const lo = readFiniteNumber(value[0], `${path}[0]`, errors)
  const hi = readFiniteNumber(value[1], `${path}[1]`, errors)
  if (lo === undefined || hi === undefined) return undefined
  if (lo >= hi) {
    errors.push({ path, message: `domain min (${lo}) must be strictly less than max (${hi})` })
    return undefined
  }
  return [lo, hi]
}

function validateOptionalProgress(
  raw: unknown,
  kind: WidgetKind,
  errors: ValidationIssue[],
): WidgetProgressState | undefined {
  if (raw === undefined) return undefined
  if (!isPlainObject(raw)) {
    errors.push({ path: 'progress', message: 'progress must be an object' })
    return undefined
  }
  if (raw.kind !== kind) {
    errors.push({ path: 'progress.kind', message: `progress.kind must match widget kind ${JSON.stringify(kind)}` })
    return undefined
  }
  const attempts = typeof raw.attempts === 'number' && Number.isInteger(raw.attempts) && raw.attempts >= 0 ? raw.attempts : 0
  const lastInteractedAt = typeof raw.lastInteractedAt === 'string' && raw.lastInteractedAt.length > 0
    ? raw.lastInteractedAt
    : new Date(0).toISOString()

  if (kind === 'quiz') {
    const score = typeof raw.score === 'number' && Number.isFinite(raw.score) ? raw.score : 0
    const maxScore = typeof raw.maxScore === 'number' && Number.isFinite(raw.maxScore) ? raw.maxScore : 0
    const percent = typeof raw.percent === 'number' && Number.isFinite(raw.percent) ? raw.percent : 0
    const passed = raw.passed === true
    const answers: Record<string, string | readonly string[]> = {}
    if (isPlainObject(raw.answers)) {
      for (const [k, v] of Object.entries(raw.answers)) {
        if (typeof v === 'string') answers[k] = v
        else if (Array.isArray(v) && v.every(item => typeof item === 'string')) answers[k] = [...v]
      }
    }
    const results: Record<string, boolean> = {}
    if (isPlainObject(raw.results)) {
      for (const [k, v] of Object.entries(raw.results)) {
        if (typeof v === 'boolean') results[k] = v
      }
    }
    return { kind: 'quiz', attempts, lastInteractedAt, score, maxScore, percent, passed, answers, results }
  }

  if (kind === 'flashcards') {
    const ratings: Record<string, FlashcardProgressEntry> = {}
    if (isPlainObject(raw.ratings)) {
      for (const [cardId, entry] of Object.entries(raw.ratings)) {
        if (!isPlainObject(entry)) continue
        const rating = entry.rating
        if (rating !== 'again' && rating !== 'hard' && rating !== 'good') continue
        ratings[cardId] = {
          rating,
          reviews: typeof entry.reviews === 'number' && Number.isInteger(entry.reviews) && entry.reviews >= 0 ? entry.reviews : 1,
          streak: typeof entry.streak === 'number' && Number.isInteger(entry.streak) && entry.streak >= 0 ? entry.streak : 0,
          nextIntervalDays: typeof entry.nextIntervalDays === 'number' && Number.isFinite(entry.nextIntervalDays) && entry.nextIntervalDays >= 0
            ? entry.nextIntervalDays
            : 1,
          lastReviewedAt: typeof entry.lastReviewedAt === 'string' ? entry.lastReviewedAt : lastInteractedAt,
        }
      }
    }
    const rawSummary = isPlainObject(raw.summary) ? raw.summary : {}
    return {
      kind: 'flashcards',
      attempts,
      lastInteractedAt,
      ratings,
      summary: {
        total: typeof rawSummary.total === 'number' && Number.isFinite(rawSummary.total) ? rawSummary.total : Object.keys(ratings).length,
        reviewed: typeof rawSummary.reviewed === 'number' && Number.isFinite(rawSummary.reviewed) ? rawSummary.reviewed : Object.keys(ratings).length,
        mastered: typeof rawSummary.mastered === 'number' && Number.isFinite(rawSummary.mastered) ? rawSummary.mastered : 0,
        dueAgain: typeof rawSummary.dueAgain === 'number' && Number.isFinite(rawSummary.dueAgain) ? rawSummary.dueAgain : 0,
      },
    }
  }

  if (kind === 'walkthrough') {
    const revealedCount = typeof raw.revealedCount === 'number' && Number.isInteger(raw.revealedCount) && raw.revealedCount >= 0
      ? raw.revealedCount
      : 1
    const completedCheckpoints = Array.isArray(raw.completedCheckpoints)
      ? raw.completedCheckpoints.filter((x): x is string => typeof x === 'string')
      : []
    return {
      kind: 'walkthrough',
      attempts,
      lastInteractedAt,
      revealedCount,
      completedCheckpoints,
      completed: raw.completed === true,
    }
  }

  const sliderValues: Record<string, number> = {}
  if (isPlainObject(raw.sliderValues)) {
    for (const [k, v] of Object.entries(raw.sliderValues)) {
      if (typeof v === 'number' && Number.isFinite(v)) sliderValues[k] = v
    }
  }
  return { kind: 'plotter', attempts, lastInteractedAt, sliderValues }
}

function validateQuiz(
  raw: Record<string, unknown>,
  base: GenUiWidgetBase,
  errors: ValidationIssue[],
  warnings: ValidationIssue[],
): QuizWidget | undefined {
  if (!Array.isArray(raw.questions) || raw.questions.length === 0) {
    errors.push({ path: 'questions', message: 'quiz requires a non-empty questions array' })
    return undefined
  }
  if (raw.questions.length > 30) {
    errors.push({ path: 'questions', message: 'quiz supports at most 30 questions' })
    return undefined
  }

  let passingScore = 60
  if (raw.passingScore !== undefined) {
    const ps = readFiniteNumber(raw.passingScore, 'passingScore', errors)
    if (ps !== undefined) {
      if (ps < 0 || ps > 100) {
        errors.push({ path: 'passingScore', message: 'passingScore must be between 0 and 100' })
      } else {
        passingScore = ps
      }
    }
  }

  const seenQuestionIds = new Set<string>()
  const questions: QuizQuestion[] = []

  raw.questions.forEach((item, idx) => {
    const qPath = `questions[${idx}]`
    if (!isPlainObject(item)) {
      errors.push({ path: qPath, message: 'question must be an object' })
      return
    }
    const id = readNonEmptyString(item, 'id', `${qPath}.id`, 64, errors)
    if (id !== undefined) {
      if (seenQuestionIds.has(id)) {
        errors.push({ path: `${qPath}.id`, message: `duplicate question id ${JSON.stringify(id)}` })
      }
      seenQuestionIds.add(id)
    }

    const type = item.type
    if (type !== 'single' && type !== 'multi' && type !== 'short') {
      errors.push({ path: `${qPath}.type`, message: 'question type must be "single", "multi", or "short"' })
      return
    }
    const prompt = readNonEmptyString(item, 'prompt', `${qPath}.prompt`, 1000, errors)
    const explanation = readNonEmptyString(item, 'explanation', `${qPath}.explanation`, 1500, errors)
    const hint = readOptionalString(item, 'hint', `${qPath}.hint`, 500, errors)

    let points = 1
    if (item.points !== undefined) {
      const p = readFiniteNumber(item.points, `${qPath}.points`, errors)
      if (p !== undefined) {
        if (p <= 0 || p > 100) {
          errors.push({ path: `${qPath}.points`, message: 'points must be > 0 and <= 100' })
        } else {
          points = p
        }
      }
    }

    let options: QuizOption[] | undefined
    let answer: string | string[] | undefined
    let acceptableAnswers: string[] | undefined
    let caseSensitive: boolean | undefined

    if (type === 'single' || type === 'multi') {
      if (!Array.isArray(item.options) || item.options.length < 2 || item.options.length > 8) {
        errors.push({ path: `${qPath}.options`, message: `${type} question requires 2 to 8 options` })
      } else {
        const optionIds = new Set<string>()
        options = []
        item.options.forEach((opt, optIdx) => {
          const oPath = `${qPath}.options[${optIdx}]`
          if (!isPlainObject(opt)) {
            errors.push({ path: oPath, message: 'option must be an object' })
            return
          }
          const oid = readNonEmptyString(opt, 'id', `${oPath}.id`, 32, errors)
          const text = readNonEmptyString(opt, 'text', `${oPath}.text`, 500, errors)
          if (oid !== undefined) {
            if (optionIds.has(oid)) {
              errors.push({ path: `${oPath}.id`, message: `duplicate option id ${JSON.stringify(oid)}` })
            }
            optionIds.add(oid)
          }
          if (oid !== undefined && text !== undefined) {
            options!.push({ id: oid, text })
          }
        })

        if (type === 'single') {
          if (typeof item.answer !== 'string' || !optionIds.has(item.answer)) {
            errors.push({ path: `${qPath}.answer`, message: 'single-choice answer must match one of the option ids' })
          } else {
            answer = item.answer
          }
        } else {
          if (!Array.isArray(item.answer) || item.answer.length === 0) {
            errors.push({ path: `${qPath}.answer`, message: 'multi-choice answer must be a non-empty array of option ids' })
          } else {
            const uniqueAns: string[] = []
            for (const aid of item.answer) {
              if (typeof aid !== 'string' || !optionIds.has(aid)) {
                errors.push({ path: `${qPath}.answer`, message: `unknown option id ${JSON.stringify(aid)} in multi-choice answer` })
              } else if (!uniqueAns.includes(aid)) {
                uniqueAns.push(aid)
              }
            }
            answer = uniqueAns
          }
        }
      }
    } else {
      if (typeof item.answer !== 'string' || item.answer.trim().length === 0) {
        errors.push({ path: `${qPath}.answer`, message: 'short question answer must be a non-empty string' })
      } else {
        answer = item.answer.trim()
      }
      if (item.acceptableAnswers !== undefined) {
        if (!Array.isArray(item.acceptableAnswers) || !item.acceptableAnswers.every(a => typeof a === 'string' && a.trim().length > 0)) {
          errors.push({ path: `${qPath}.acceptableAnswers`, message: 'acceptableAnswers must be an array of non-empty strings' })
        } else {
          acceptableAnswers = item.acceptableAnswers.map(a => a.trim())
        }
      }
      if (item.caseSensitive !== undefined) {
        if (typeof item.caseSensitive !== 'boolean') {
          errors.push({ path: `${qPath}.caseSensitive`, message: 'caseSensitive must be a boolean' })
        } else {
          caseSensitive = item.caseSensitive
        }
      }
    }

    if (hint === undefined) {
      warnings.push({ path: `${qPath}.hint`, message: 'consider providing a brief hint for self-study' })
    }

    if (id !== undefined && prompt !== undefined && explanation !== undefined && answer !== undefined) {
      questions.push({
        id,
        type,
        prompt,
        ...(options !== undefined ? { options } : {}),
        answer,
        ...(acceptableAnswers !== undefined ? { acceptableAnswers } : {}),
        ...(caseSensitive !== undefined ? { caseSensitive } : {}),
        ...(hint !== undefined ? { hint } : {}),
        explanation,
        points,
      })
    }
  })

  const progress = validateOptionalProgress(raw.progress, 'quiz', errors) as QuizProgressState | undefined
  if (errors.length > 0) return undefined
  return {
    ...base,
    kind: 'quiz',
    questions,
    passingScore,
    ...(progress !== undefined ? { progress } : {}),
  }
}

function validatePlotter(
  raw: Record<string, unknown>,
  base: GenUiWidgetBase,
  errors: ValidationIssue[],
  warnings: ValidationIssue[],
): PlotterWidget | undefined {
  const xDomain = readDomain(raw.xDomain, 'xDomain', errors)
  const yDomain = raw.yDomain !== undefined ? readDomain(raw.yDomain, 'yDomain', errors) : undefined
  const xLabel = readOptionalString(raw, 'xLabel', 'xLabel', 48, errors) ?? 'x'
  const yLabel = readOptionalString(raw, 'yLabel', 'yLabel', 48, errors) ?? 'y'

  let samples = 200
  if (raw.samples !== undefined) {
    const s = readFiniteNumber(raw.samples, 'samples', errors)
    if (s !== undefined) {
      if (!Number.isInteger(s) || s < 20 || s > 600) {
        errors.push({ path: 'samples', message: 'samples must be an integer between 20 and 600' })
      } else {
        samples = s
      }
    }
  }

  let showGrid = true
  if (raw.showGrid !== undefined) {
    if (typeof raw.showGrid !== 'boolean') {
      errors.push({ path: 'showGrid', message: 'showGrid must be a boolean' })
    } else {
      showGrid = raw.showGrid
    }
  }

  const rawSliders = raw.sliders ?? []
  if (!Array.isArray(rawSliders)) {
    errors.push({ path: 'sliders', message: 'sliders must be an array' })
    return undefined
  }
  if (rawSliders.length > 8) {
    errors.push({ path: 'sliders', message: 'plotter supports at most 8 sliders' })
    return undefined
  }

  const sliderNames = new Set<string>()
  const sliders: PlotterSlider[] = []
  rawSliders.forEach((item, idx) => {
    const sPath = `sliders[${idx}]`
    if (!isPlainObject(item)) {
      errors.push({ path: sPath, message: 'slider must be an object' })
      return
    }
    const name = readNonEmptyString(item, 'name', `${sPath}.name`, 24, errors)
    if (name !== undefined) {
      if (name === 'x') {
        errors.push({ path: `${sPath}.name`, message: 'slider name cannot be "x" (reserved for the horizontal axis)' })
      } else if (!isValidVariableIdentifier(name)) {
        errors.push({ path: `${sPath}.name`, message: `invalid or reserved slider identifier ${JSON.stringify(name)}` })
      } else if (sliderNames.has(name)) {
        errors.push({ path: `${sPath}.name`, message: `duplicate slider name ${JSON.stringify(name)}` })
      } else {
        sliderNames.add(name)
      }
    }
    const label = readNonEmptyString(item, 'label', `${sPath}.label`, 64, errors)
    const min = readFiniteNumber(item.min, `${sPath}.min`, errors)
    const max = readFiniteNumber(item.max, `${sPath}.max`, errors)
    const step = readFiniteNumber(item.step, `${sPath}.step`, errors)
    const value = readFiniteNumber(item.value, `${sPath}.value`, errors)
    const unit = readOptionalString(item, 'unit', `${sPath}.unit`, 24, errors)

    if (min !== undefined && max !== undefined) {
      if (min >= max) {
        errors.push({ path: sPath, message: `slider min (${min}) must be strictly less than max (${max})` })
      }
      if (step !== undefined && (step <= 0 || step > max - min)) {
        errors.push({ path: `${sPath}.step`, message: `slider step (${step}) must be > 0 and <= max - min` })
      }
      if (value !== undefined && (value < min || value > max)) {
        errors.push({ path: `${sPath}.value`, message: `slider initial value (${value}) must lie in [${min}, ${max}]` })
      }
    }

    if (
      name !== undefined &&
      label !== undefined &&
      min !== undefined &&
      max !== undefined &&
      step !== undefined &&
      value !== undefined
    ) {
      sliders.push({
        name,
        label,
        min,
        max,
        step,
        value,
        ...(unit !== undefined ? { unit } : {}),
      })
    }
  })

  if (!Array.isArray(raw.curves) || raw.curves.length === 0) {
    errors.push({ path: 'curves', message: 'plotter requires a non-empty curves array' })
    return undefined
  }
  if (raw.curves.length > 6) {
    errors.push({ path: 'curves', message: 'plotter supports at most 6 curves' })
    return undefined
  }

  const curveIds = new Set<string>()
  const curves: PlotterCurve[] = []
  raw.curves.forEach((item, idx) => {
    const cPath = `curves[${idx}]`
    if (!isPlainObject(item)) {
      errors.push({ path: cPath, message: 'curve must be an object' })
      return
    }
    const id = readNonEmptyString(item, 'id', `${cPath}.id`, 64, errors)
    if (id !== undefined) {
      if (curveIds.has(id)) {
        errors.push({ path: `${cPath}.id`, message: `duplicate curve id ${JSON.stringify(id)}` })
      }
      curveIds.add(id)
    }
    const label = readNonEmptyString(item, 'label', `${cPath}.label`, 80, errors)
    const expression = readNonEmptyString(item, 'expression', `${cPath}.expression`, 256, errors)

    let color = DEFAULT_CURVE_COLORS[idx % DEFAULT_CURVE_COLORS.length]!
    if (item.color !== undefined) {
      if (typeof item.color !== 'string' || !HEX_COLOR_REGEX.test(item.color.trim())) {
        errors.push({ path: `${cPath}.color`, message: 'curve color must be a #RGB or #RRGGBB hex literal' })
      } else {
        color = item.color.trim()
      }
    }
    let dashed = false
    if (item.dashed !== undefined) {
      if (typeof item.dashed !== 'boolean') {
        errors.push({ path: `${cPath}.dashed`, message: 'curve dashed must be a boolean' })
      } else {
        dashed = item.dashed
      }
    }

    if (expression !== undefined) {
      try {
        const compiled = parseMathExpression(expression)
        for (const variable of compiled.variables) {
          if (variable !== 'x' && !sliderNames.has(variable)) {
            errors.push({
              path: `${cPath}.expression`,
              message: `undeclared variable ${JSON.stringify(variable)} (must be "x" or one of sliders: [${[...sliderNames].join(', ')}])`,
            })
          }
        }
      } catch (error) {
        errors.push({
          path: `${cPath}.expression`,
          message: error instanceof Error ? error.message : String(error),
        })
      }
    }

    if (id !== undefined && label !== undefined && expression !== undefined) {
      curves.push({ id, label, expression, color, dashed })
    }
  })

  let annotations: PlotterAnnotation[] | undefined
  if (raw.annotations !== undefined) {
    if (!Array.isArray(raw.annotations) || raw.annotations.length > 8) {
      errors.push({ path: 'annotations', message: 'annotations must be an array of at most 8 items' })
    } else {
      annotations = []
      raw.annotations.forEach((ann, idx) => {
        const aPath = `annotations[${idx}]`
        if (!isPlainObject(ann)) {
          errors.push({ path: aPath, message: 'annotation must be an object' })
          return
        }
        const x = readFiniteNumber(ann.x, `${aPath}.x`, errors)
        const label = readNonEmptyString(ann, 'label', `${aPath}.label`, 64, errors)
        if (x !== undefined && label !== undefined) {
          annotations!.push({ x, label })
        }
      })
    }
  }

  if (sliders.length === 0) {
    warnings.push({ path: 'sliders', message: 'plotter has no interactive sliders; consider adding parameters to explore' })
  }

  const progress = validateOptionalProgress(raw.progress, 'plotter', errors) as PlotterProgressState | undefined
  if (errors.length > 0 || xDomain === undefined) return undefined
  return {
    ...base,
    kind: 'plotter',
    xLabel,
    yLabel,
    xDomain,
    ...(yDomain !== undefined ? { yDomain } : {}),
    samples,
    showGrid,
    sliders,
    curves,
    ...(annotations !== undefined && annotations.length > 0 ? { annotations } : {}),
    ...(progress !== undefined ? { progress } : {}),
  }
}

function validateWalkthrough(
  raw: Record<string, unknown>,
  base: GenUiWidgetBase,
  errors: ValidationIssue[],
  warnings: ValidationIssue[],
): WalkthroughWidget | undefined {
  const goal = readNonEmptyString(raw, 'goal', 'goal', 600, errors)
  const conclusion = readOptionalString(raw, 'conclusion', 'conclusion', 800, errors)

  let prerequisites: string[] | undefined
  if (raw.prerequisites !== undefined) {
    if (!Array.isArray(raw.prerequisites) || raw.prerequisites.length > 10 || !raw.prerequisites.every(p => typeof p === 'string' && p.trim().length > 0)) {
      errors.push({ path: 'prerequisites', message: 'prerequisites must be an array of up to 10 non-empty strings' })
    } else {
      prerequisites = raw.prerequisites.map(p => p.trim())
    }
  }

  if (!Array.isArray(raw.steps) || raw.steps.length === 0) {
    errors.push({ path: 'steps', message: 'walkthrough requires a non-empty steps array' })
    return undefined
  }
  if (raw.steps.length > 25) {
    errors.push({ path: 'steps', message: 'walkthrough supports at most 25 steps' })
    return undefined
  }

  const stepIds = new Set<string>()
  const steps: WalkthroughStep[] = []
  let checkpointCount = 0

  raw.steps.forEach((item, idx) => {
    const sPath = `steps[${idx}]`
    if (!isPlainObject(item)) {
      errors.push({ path: sPath, message: 'step must be an object' })
      return
    }
    const id = readNonEmptyString(item, 'id', `${sPath}.id`, 64, errors)
    if (id !== undefined) {
      if (stepIds.has(id)) {
        errors.push({ path: `${sPath}.id`, message: `duplicate step id ${JSON.stringify(id)}` })
      }
      stepIds.add(id)
    }
    const title = readNonEmptyString(item, 'title', `${sPath}.title`, 120, errors)
    const body = readNonEmptyString(item, 'body', `${sPath}.body`, 2000, errors)
    const formula = readOptionalString(item, 'formula', `${sPath}.formula`, 500, errors)
    const note = readOptionalString(item, 'note', `${sPath}.note`, 600, errors)

    let checkpoint: WalkthroughCheckpoint | undefined
    if (item.checkpoint !== undefined) {
      if (!isPlainObject(item.checkpoint)) {
        errors.push({ path: `${sPath}.checkpoint`, message: 'checkpoint must be an object with prompt and answer' })
      } else {
        const prompt = readNonEmptyString(item.checkpoint, 'prompt', `${sPath}.checkpoint.prompt`, 500, errors)
        const answer = readNonEmptyString(item.checkpoint, 'answer', `${sPath}.checkpoint.answer`, 800, errors)
        if (prompt !== undefined && answer !== undefined) {
          checkpoint = { prompt, answer }
          checkpointCount += 1
        }
      }
    }

    if (id !== undefined && title !== undefined && body !== undefined) {
      steps.push({
        id,
        title,
        body,
        ...(formula !== undefined ? { formula } : {}),
        ...(note !== undefined ? { note } : {}),
        ...(checkpoint !== undefined ? { checkpoint } : {}),
      })
    }
  })

  if (checkpointCount === 0) {
    warnings.push({ path: 'steps', message: 'walkthrough has no checkpoints; adding at least one checkpoint improves active recall' })
  }

  const progress = validateOptionalProgress(raw.progress, 'walkthrough', errors) as WalkthroughProgressState | undefined
  if (errors.length > 0 || goal === undefined) return undefined
  return {
    ...base,
    kind: 'walkthrough',
    goal,
    ...(prerequisites !== undefined && prerequisites.length > 0 ? { prerequisites } : {}),
    steps,
    ...(conclusion !== undefined ? { conclusion } : {}),
    ...(progress !== undefined ? { progress } : {}),
  }
}

function validateFlashcards(
  raw: Record<string, unknown>,
  base: GenUiWidgetBase,
  errors: ValidationIssue[],
): FlashcardsWidget | undefined {
  if (!Array.isArray(raw.cards) || raw.cards.length === 0) {
    errors.push({ path: 'cards', message: 'flashcards requires a non-empty cards array' })
    return undefined
  }
  if (raw.cards.length > 100) {
    errors.push({ path: 'cards', message: 'flashcards supports at most 100 cards' })
    return undefined
  }

  const cardIds = new Set<string>()
  const cards: FlashcardItem[] = []

  raw.cards.forEach((item, idx) => {
    const cPath = `cards[${idx}]`
    if (!isPlainObject(item)) {
      errors.push({ path: cPath, message: 'card must be an object' })
      return
    }
    const id = readNonEmptyString(item, 'id', `${cPath}.id`, 64, errors)
    if (id !== undefined) {
      if (cardIds.has(id)) {
        errors.push({ path: `${cPath}.id`, message: `duplicate card id ${JSON.stringify(id)}` })
      }
      cardIds.add(id)
    }
    const front = readNonEmptyString(item, 'front', `${cPath}.front`, 1000, errors)
    const back = readNonEmptyString(item, 'back', `${cPath}.back`, 2000, errors)
    const hint = readOptionalString(item, 'hint', `${cPath}.hint`, 400, errors)
    const tag = readOptionalString(item, 'tag', `${cPath}.tag`, 48, errors)

    if (id !== undefined && front !== undefined && back !== undefined) {
      cards.push({
        id,
        front,
        back,
        ...(hint !== undefined ? { hint } : {}),
        ...(tag !== undefined ? { tag } : {}),
      })
    }
  })

  const progress = validateOptionalProgress(raw.progress, 'flashcards', errors) as FlashcardsProgressState | undefined
  if (errors.length > 0) return undefined
  return {
    ...base,
    kind: 'flashcards',
    cards,
    ...(progress !== undefined ? { progress } : {}),
  }
}

export function widgetItemCount(widget: GenUiWidget): number {
  switch (widget.kind) {
    case 'quiz':
      return widget.questions.length
    case 'plotter':
      return widget.curves.length
    case 'walkthrough':
      return widget.steps.length
    case 'flashcards':
      return widget.cards.length
  }
}

/** Validate and normalize an arbitrary parsed JSON value into a strict `GenUiWidget`. */
export function validateWidget(raw: unknown): WidgetValidationResult {
  const errors: ValidationIssue[] = []
  const warnings: ValidationIssue[] = []

  if (!isPlainObject(raw)) {
    return { valid: false, errors: [{ path: '', message: 'widget root must be a JSON object' }], warnings }
  }

  if (raw.schemaVersion !== undefined && raw.schemaVersion !== GENUI_SCHEMA_VERSION) {
    errors.push({
      path: 'schemaVersion',
      message: `unsupported schemaVersion ${JSON.stringify(raw.schemaVersion)} (expected ${JSON.stringify(GENUI_SCHEMA_VERSION)})`,
    })
  }

  const id = readNonEmptyString(raw, 'id', 'id', 64, errors)
  if (id !== undefined && !SLUG_REGEX.test(id)) {
    errors.push({ path: 'id', message: 'id must match /^[a-z0-9][a-z0-9_-]{0,63}$/' })
  }

  const kind = raw.kind
  if (kind !== 'quiz' && kind !== 'plotter' && kind !== 'walkthrough' && kind !== 'flashcards') {
    errors.push({ path: 'kind', message: 'kind must be one of "quiz", "plotter", "walkthrough", "flashcards"' })
    return { valid: false, errors, warnings }
  }

  const title = readNonEmptyString(raw, 'title', 'title', 120, errors)
  const description = readOptionalString(raw, 'description', 'description', 500, errors)
  const subject = readOptionalString(raw, 'subject', 'subject', 64, errors)
  const createdAt = readOptionalString(raw, 'createdAt', 'createdAt', 64, errors)
  const updatedAt = readOptionalString(raw, 'updatedAt', 'updatedAt', 64, errors)

  let tags: string[] | undefined
  if (raw.tags !== undefined) {
    if (!Array.isArray(raw.tags) || raw.tags.length > 10 || !raw.tags.every(t => typeof t === 'string' && t.trim().length > 0 && t.trim().length <= 32)) {
      errors.push({ path: 'tags', message: 'tags must be an array of at most 10 non-empty strings (<= 32 chars each)' })
    } else {
      tags = raw.tags.map(t => t.trim())
    }
  }

  // Reject any unexpected unsafe keys that suggest arbitrary HTML/script injection attempts.
  for (const dangerous of ['html', 'script', 'code', 'js', 'eval', 'innerHTML', 'dangerouslySetInnerHTML']) {
    if (Object.prototype.hasOwnProperty.call(raw, dangerous)) {
      errors.push({ path: dangerous, message: `disallowed raw code/HTML field ${JSON.stringify(dangerous)}` })
    }
  }

  const base: GenUiWidgetBase = {
    schemaVersion: GENUI_SCHEMA_VERSION,
    id: id ?? 'invalid',
    kind,
    title: title ?? 'invalid',
    ...(description !== undefined ? { description } : {}),
    ...(subject !== undefined ? { subject } : {}),
    ...(tags !== undefined && tags.length > 0 ? { tags } : {}),
    ...(createdAt !== undefined ? { createdAt } : {}),
    ...(updatedAt !== undefined ? { updatedAt } : {}),
  }

  let widget: GenUiWidget | undefined
  switch (kind) {
    case 'quiz':
      widget = validateQuiz(raw, base, errors, warnings)
      break
    case 'plotter':
      widget = validatePlotter(raw, base, errors, warnings)
      break
    case 'walkthrough':
      widget = validateWalkthrough(raw, base, errors, warnings)
      break
    case 'flashcards':
      widget = validateFlashcards(raw, base, errors)
      break
  }

  if (errors.length > 0 || widget === undefined) {
    return { valid: false, errors, warnings }
  }
  return { valid: true, widget, errors: [], warnings }
}

/** Strict parser that throws `GenUiError('GENUI_SCHEMA_INVALID')` if validation fails. */
export function parseWidget(raw: unknown): GenUiWidget {
  const result = validateWidget(raw)
  if (!result.valid || result.widget === undefined) {
    const details = result.errors.slice(0, 5).map(e => (e.path ? `${e.path}: ${e.message}` : e.message)).join('; ')
    throw new GenUiError(`invalid GenUI widget: ${details}`, 'GENUI_SCHEMA_INVALID')
  }
  return result.widget
}
