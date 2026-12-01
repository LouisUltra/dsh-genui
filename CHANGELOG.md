# Changelog

## 0.1.0 — 2026-12-02

Initial standalone MIT release of `@louisultra/dsh-genui` (GenUI / 活页) for DSH `0.2.1-rc.5` / `0.2.2-rc.*` and EduWork.

- Added pure TypeScript recursive-descent safe math expression parser/evaluator (`src/core/expr.ts`) supporting `+ - * / ^`, `pi`/`e`/`tau`, 23 allowlisted `Math.*` functions, and strict XSS/prototype/DoS limits with zero `eval` or `Function` constructor.
- Added strict declarative JSON schema validator (`src/core/schema.ts`), deterministic plotter sampler/SVG renderer (`src/core/plotter.ts`), mastery progress engine (`src/core/progress.ts`), and zero-dependency offline interactive HTML handout compiler (`src/core/exporter.ts`) with strict HTML/JSON escaping and `default-src 'none'` CSP.
- Added 5 DSH model tools (`genui_create_widget`, `genui_list_widgets`, `genui_validate_widget`, `genui_record_progress`, `genui_export_html`) writing atomically through `ctx.fs` honoring `sandboxPolicy` and shared per-file write lock.
- Added original bundled skill `skills/interactive-explainer/SKILL.md` and 4 synthetic examples under `docs/examples/`.
- Added zero-bundler CJS 3-tab browser panel (`client/genui.js`, `sidebar.panellist` id `genui`, label `活页 交互教具`) backed by 9 buffered workspace-confined `/api/genui/*` HTTP routes (`src/http.ts`).
- Verified with 69 Vitest tests across 12 files, 15 real DSH `0.2.2-rc.3` runtime probe checks, and `chrome-headless-shell` live panel interaction screenshots.
