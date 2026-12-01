import { describe, expect, it } from 'vitest'
import { readdir, readFile, stat } from 'node:fs/promises'
import { join } from 'node:path'

const ROOT = join(__dirname, '..', '..')

async function walk(dir: string): Promise<string[]> {
  const entries = await readdir(dir, { withFileTypes: true })
  const files: string[] = []
  for (const entry of entries) {
    if (entry.name === 'node_modules' || entry.name === '.git' || entry.name === 'lib') continue
    const full = join(dir, entry.name)
    const info = await stat(full)
    if (info.isDirectory()) files.push(...(await walk(full)))
    else files.push(full)
  }
  return files
}

describe('package security and hygiene gates', () => {
  it('contains no machine-local paths or hardcoded secrets across src, client, skills, and docs', async () => {
    const offenders: string[] = []
    for (const sub of ['src', 'client', 'skills', 'docs']) {
      const files = await walk(join(ROOT, sub))
      for (const file of files) {
        if (!/\.(ts|tsx|js|mjs|md|yml|yaml|json)$/.test(file)) continue
        const content = await readFile(file, 'utf8')
        if (/\/Users\//.test(content) || /\/home\//.test(content)) offenders.push(`${file}: machine-local path`)
        if (/\b(sk-[A-Za-z0-9]{8,}|API_KEY\s*=\s*["'][^"']+["'])/.test(content)) offenders.push(`${file}: secret literal`)
      }
    }
    expect(offenders).toEqual([])
  })

  it('contains zero eval, new Function, innerHTML, dangerouslySetInnerHTML, or document.write in src/ and client/', async () => {
    const offenders: string[] = []
    const rules: Array<[string, RegExp]> = [
      ['eval(', /\beval\s*\(/],
      ['new Function', /\bnew\s+Function\b/],
      ['innerHTML property access', /\.\s*innerHTML\b/],
      ['dangerouslySetInnerHTML prop', /\bdangerouslySetInnerHTML\s*:/],
      ['document.write', /\bdocument\.write\b/],
    ]
    for (const sub of ['src', 'client']) {
      const files = await walk(join(ROOT, sub))
      for (const file of files) {
        if (!/\.(ts|js)$/.test(file)) continue
        const content = await readFile(file, 'utf8')
        for (const [label, regex] of rules) {
          if (regex.test(content)) offenders.push(`${file}: ${label}`)
        }
      }
    }
    expect(offenders).toEqual([])
  })

  it('keeps skills and docs clean and ships valid interactive-explainer SKILL.md frontmatter', async () => {
    for (const sub of ['skills', 'docs']) {
      const files = await walk(join(ROOT, sub))
      for (const file of files) {
        expect(file).not.toContain('__pycache__')
        expect(file).not.toContain('.DS_Store')
      }
    }
    const raw = await readFile(join(ROOT, 'skills', 'interactive-explainer', 'SKILL.md'), 'utf8')
    expect(raw).toMatch(/^---\r?\n[\s\S]*name:\s*interactive-explainer/m)
    expect(raw).toMatch(/description:\s*.+/)
    expect(raw).toMatch(/whenToUse:\s*.+/)
  })
})
