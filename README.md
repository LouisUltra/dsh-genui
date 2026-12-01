# dsh-genui（GenUI / 活页）

简体中文 | [English](README_EN.md)

`@louisultra/dsh-genui` 是面向 DeepSeek Harness（DSH）与 EduWork 的声明式交互教具插件，回应 ECNU/EduWork #127 中面向教学与科研场景的可交互 UI 组件需求。所有教具均以受校验的 `.genui.json` 声明式数据保存，运行链路零 `eval`、零 `Function` 构造器、零 `innerHTML`、零外链脚本。许可证为纯 MIT。

## 能力范围

插件注册 5 个确定性模型工具、1 个随包原创技能与 1 个左栏三页签面板：

- `genui_create_widget`：严格校验四类教具 Schema（`plotter` 参数函数画板、`quiz` 单选/多选/简答测验卡、`walkthrough` 分步推导卡、`flashcards` 间隔记忆卡），经 `ctx.fs` 与单文件写锁原子写入 `.genui.json`（遵守 `sandboxPolicy`）。
- `genui_list_widgets`：扫描工作区内 `.genui.json` 教具，回报类型、校验状态、条目数与学习进度摘要，支持按类型过滤。
- `genui_validate_widget`：校验工作区文件或内联 JSON，拦截非法字段、禁止注入键（`html`/`script`/`eval`/`innerHTML`）与超界/未声明变量的数学表达式。
- `genui_record_progress`：确定性记录并持久化测验判分、记忆卡间隔自评（`again` / `hard` / `good`）、推导步进状态与画板参数预设。
- `genui_export_html`：将 `.genui.json` 编译为零依赖、离线可交互的独立 `.html` 讲义，附带严格 HTML/JSON 转义与 `default-src 'none'` CSP。

随包技能 `interactive-explainer` 指导助手在参数敏感公式、分步证明、随堂自测与概念复习场景下优先生成交互教具而非大段静态文本，配套 4 份合成样例位于 `docs/examples/`。浏览器端通过 `sidebar.panellist` 与 `main` 挂载「活页 交互教具」面板，含交互画板、导出与校验、技能三个页签。

## 安装与开发

要求 Node.js `>=24.22.1`，开发依赖锁定 DSH `0.2.2-rc.3` 与 `@deepseek-ai/cordis` `4.1.0`，peer 范围兼容 `0.2.1-rc.5` 与 `0.2.2-rc.*`，零运行时 npm 依赖。

```sh
npm ci
npm run check
npm pack --dry-run --json
```

详细验证范围与未覆盖项见 [DEVELOPMENT.md](DEVELOPMENT.md)。
