# Development and Validation / 开发与验证指南

Requires Node.js `>=24.22.1` (verified on `v24.22.2`). Development dependencies pin DSH `0.2.2-rc.3` and `@deepseek-ai/cordis` `4.1.0`; peer ranges accept both `0.2.1-rc.5` and `0.2.2-rc.*`. Runtime npm dependencies: none.

要求 Node.js `>=24.22.1`（已在 `v24.22.2` 实测）。开发依赖精确锁定 DSH `0.2.2-rc.3` 与 `@deepseek-ai/cordis` `4.1.0`，peer 范围兼容 `0.2.1-rc.5` 与 `0.2.2-rc.*`，无运行时 npm 依赖。

```sh
npm ci
npm run check
```

`lib/` and `node_modules/` are generated artifacts and excluded from git.

## What `npm run check` covers / 自动化门禁覆盖范围

1. `npm run typecheck`: TypeScript strict check (`strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`).
2. `npm run build`: emits `lib/**/*.js` and `lib/**/*.d.ts`, then copies `client/genui.js` to `lib/client.js` after verifying bundle id alignment, zero unsafe sink usage (`eval`/`new Function`/`innerHTML`/`dangerouslySetInnerHTML`/`document.write`), and JS syntax (`node --check`).
3. `npm test`: runs 80 Vitest tests across 12 files (`tests/`) covering recursive-descent math expression precedence/XSS/DoS bounds, all 4 widget schemas, plotter discontinuity splitting, deterministic progress grading, offline HTML handout escaping/dark-light theme/annotations/crosshair/passingScore/jsdom execution, workspace symlink/dangling-symlink confinement, all 5 DSH tools (including `sandboxPolicy` forwarding), all 9 buffered `/api/genui/*` HTTP routes (including content-sensitive widget revisions), CJS module loader contract, and 3-tab React panel interactions (including EduWork `--dsw-*` token stylesheet lifecycle, memoized rAF-throttled SVG crosshair hover, precision slider micro-step/reset controls with formatted units, inline header status pill in KB, panel-scoped flashcard keyboard shortcuts, stale-save & refresh revision handling, reactive dark-theme switching, and styled basename multi-workspace selection).
4. `npm run test:runtime`: runs `scripts/probe-runtime.mjs` with 15 real DSH `0.2.2-rc.3` runtime checks (Cordis `Context`, `dsh-system-prompt`, `dsh-tools`, `dsh-tool-executor-native`, `dsh-fs-local`, `SkillRegistry`, `ctx.genui`, all 5 tools, bundled `interactive-explainer` skill, offline HTML export escaping, symlink/traversal escape blocking, and bare-name `genui-client` buffered `/api/genui/*` routes).

## Not covered / 未验证范围

- Real multi-turn LLM conversations inside the packaged EduWork Electron desktop app are outside `npm run check`.
- Verified locally on macOS arm64; Windows and Linux host execution have not been exercised locally (cross-platform path confinement checks are unit-tested only).
- Exported `.html` handouts use inline `<script>` and `<style>` under `default-src 'none'` CSP so they work as single offline files via `file://`; hosts that strip inline scripts from HTML previews must open exported handouts in a browser tab.

## Package contents / 打包核验

Verify tarball contents before release:

```sh
npm pack --dry-run --json
```

The archive must contain `lib/index.js`, `lib/core/index.js`, `lib/tool/index.js`, `lib/client.js`, `cordis.patch.yml`, `cordis-patch.schema.json`, `skills/interactive-explainer/SKILL.md`, `docs/examples/*`, and the MIT `LICENSE`, with no `tests/`, `node_modules/`, `__pycache__/`, or `.DS_Store` entries.
