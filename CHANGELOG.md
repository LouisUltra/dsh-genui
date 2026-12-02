# Changelog

## 0.1.0 — 2026-12-02

Initial standalone MIT release of `@louisultra/dsh-genui` (GenUI / 活页) for DSH `0.2.1-rc.5` / `0.2.2-rc.*` and EduWork.

- Added pure TypeScript recursive-descent safe math expression parser/evaluator (`src/core/expr.ts`) supporting `+ - * / ^`, `pi`/`e`/`tau`, 23 allowlisted `Math.*` functions, and strict XSS/prototype/DoS limits with zero `eval` or `Function` constructor.
- Added strict declarative JSON schema validator (`src/core/schema.ts`), deterministic plotter sampler/SVG renderer (`src/core/plotter.ts`), mastery progress engine (`src/core/progress.ts`), and zero-dependency offline interactive HTML handout compiler (`src/core/exporter.ts`) with strict HTML/JSON escaping and `default-src 'none'` CSP.
- Added 5 DSH model tools (`genui_create_widget`, `genui_list_widgets`, `genui_validate_widget`, `genui_record_progress`, `genui_export_html`) writing atomically through `ctx.fs` honoring `sandboxPolicy` and shared per-file write lock.
- Added original bundled skill `skills/interactive-explainer/SKILL.md` and 4 synthetic examples under `docs/examples/`.
- Added zero-bundler CJS 3-tab browser panel (`client/genui.js`, `sidebar.panellist` id `genui`, label `活页 交互教具`) adopting EduWork native `--dsw-alias-*` light/dark theme tokens (preserving Okabe-Ito curve strokes), scoped `<style data-genui-styles>` precision range sliders with `−`/`+` micro-step buttons and per-slider reset dots, interactive SVG crosshair + live `(x, y)` hover tooltip, non-layout-shifting inline header status pill, keycap quiz cards, vertical timeline walkthrough stepper, keyboard-driven flashcards (`Space` / `1-3` / `ArrowLeft-Right`), compact viewport layout (`1024x640`), explicit multi-workspace prompt, and 9 buffered workspace-confined `/api/genui/*` HTTP routes (`src/http.ts`).
- Verified with 76 Vitest tests across 12 files, 15 real DSH `0.2.2-rc.3` runtime probe checks, and real-EduWork E2E in both EduWork 0.4.13 (`0.2.2-rc.1`) and 0.4.15 (`0.2.2-rc.3`) across light/dark themes, compact `1024x640` viewport, and host restart persistence.
