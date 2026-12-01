/**
 * Service definition for the GenUI / 活页 capability seam (`ctx.genui`).
 *
 * Owns per-file serialized write locking shared between the model tools and the
 * HTTP panel routes, bundled skill registration into DSH, and exports for the
 * safe declarative widget engine, recursive-descent math parser, plotter,
 * progress engine, and offline HTML handout compiler.
 *
 * @module @louisultra/dsh-genui/core
 */
import { Context, Service } from '@deepseek-ai/cordis'
import z from '@deepseek-ai/schemastery'
import { resolve } from 'node:path'
import { GenUiSkillProvider } from './skills.ts'

export { GenUiError, isGenUiError, isErrnoCode, type GenUiErrorCode } from './error.ts'
export {
  bundledExamplesDir,
  bundledSkillsDir,
  isStrictlyInsideWorkspace,
  toWorkspaceRelative,
  withinWorkspace,
} from './paths.ts'
export {
  evaluateCompiledExpression,
  evaluateMathExpression,
  FORBIDDEN_IDENTIFIERS,
  isAllowedMathFunction,
  isReservedMathConstant,
  isValidVariableIdentifier,
  MATH_CONSTANTS,
  MAX_EXPR_DEPTH,
  MAX_EXPR_LENGTH,
  MAX_EXPR_NODES,
  MAX_EXPR_TOKENS,
  parseMathExpression,
  type CompiledMathExpression,
  type MathAstNode,
} from './expr.ts'
export {
  DEFAULT_CURVE_COLORS,
  GENUI_SCHEMA_VERSION,
  parseWidget,
  validateWidget,
  widgetItemCount,
  type FlashcardItem,
  type FlashcardProgressEntry,
  type FlashcardRating,
  type FlashcardsProgressState,
  type FlashcardsWidget,
  type GenUiWidget,
  type GenUiWidgetBase,
  type PlotterAnnotation,
  type PlotterCurve,
  type PlotterProgressState,
  type PlotterSlider,
  type PlotterWidget,
  type QuizOption,
  type QuizProgressState,
  type QuizQuestion,
  type QuizWidget,
  type ValidationIssue,
  type WalkthroughCheckpoint,
  type WalkthroughProgressState,
  type WalkthroughStep,
  type WalkthroughWidget,
  type WidgetKind,
  type WidgetProgressState,
  type WidgetValidationResult,
} from './schema.ts'
export {
  computeAxisTicks,
  escapeXml,
  formatTickNumber,
  renderPlotterSvg,
  resolveSliderValues,
  samplePlotter,
  type PlotPoint,
  type SampledCurve,
  type SampledPlot,
} from './plotter.ts'
export {
  applyFlashcardsProgress,
  applyPlotterProgress,
  applyQuizProgress,
  applyWalkthroughProgress,
  computeNextFlashcardEntry,
  gradeQuizQuestion,
  recordWidgetProgress,
  summarizeWidgetProgress,
  type FlashcardRatingInput,
  type FlashcardsProgressInput,
  type PlotterProgressInput,
  type QuizProgressInput,
  type RecordProgressInput,
  type WalkthroughProgressInput,
} from './progress.ts'
export {
  compileWidgetToHtml,
  escapeHtml,
  escapeJsonForScriptTag,
  type ExportHtmlOptions,
} from './exporter.ts'
export { GenUiSkillProvider, listBundledSkills, type BundledSkillSummary } from './skills.ts'
export {
  defaultHtmlOutputPath,
  GENUI_EXT,
  hasGenUiExtension,
  hasHtmlExtension,
  listBundledExamples,
  scanWorkspaceWidgets,
  type BundledExampleMeta,
  type WidgetListEntry,
} from './store.ts'

declare module '@deepseek-ai/cordis' {
  interface Context {
    genui: GenUiRuntime
  }
}

export interface GenUiRuntimeConfig {
  /** Maximum number of `.genui.json` files scanned in a single workspace listing (default 100). */
  readonly maxWidgetsPerScan?: number
}

export class GenUiRuntime extends Service {
  static inject = ['skills']
  static Config: z<GenUiRuntimeConfig> = z.object({
    maxWidgetsPerScan: z.number(),
  })

  readonly config: {
    readonly maxWidgetsPerScan: number
  }

  private readonly writeLocks = new Map<string, Promise<unknown>>()

  constructor(ctx: Context, config: GenUiRuntimeConfig = {}) {
    super(ctx, 'genui')
    this.config = {
      maxWidgetsPerScan: typeof config.maxWidgetsPerScan === 'number' && config.maxWidgetsPerScan > 0
        ? Math.min(500, Math.floor(config.maxWidgetsPerScan))
        : 100,
    }
    const skills = ctx.get('skills')
    if (skills !== undefined) {
      const dispose = skills.registerProvider(() => new GenUiSkillProvider())
      this.ctx.effect(() => dispose, 'genui bundled skills')
    }
  }

  /**
   * Serialize concurrent file writes targeting the same canonical path across
   * both model tools and browser panel HTTP routes so updates never clobber
   * one another.
   */
  async withFileWrite<T>(filePath: string, task: () => Promise<T>): Promise<T> {
    const key = process.platform === 'win32' ? resolve(filePath).toLowerCase() : resolve(filePath)
    const previous = this.writeLocks.get(key) ?? Promise.resolve()
    let release!: () => void
    const current = new Promise<void>((res) => {
      release = res
    })
    const tail = previous.then(() => current)
    this.writeLocks.set(key, tail)
    try {
      await previous
      return await task()
    } finally {
      release()
      if (this.writeLocks.get(key) === tail) {
        this.writeLocks.delete(key)
      }
    }
  }
}

export default GenUiRuntime
