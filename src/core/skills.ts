/**
 * Bundled skill provider registering original skills under `skills/` into DSH's
 * `ctx.skills` registry.
 *
 * @module @louisultra/dsh-genui/core
 */
import { readdir, readFile } from 'node:fs/promises'
import type { Dirent } from 'node:fs'
import { join } from 'node:path'
import {
  BUNDLED_SKILL_RANK,
  isSkillName,
  type SkillCandidate,
  type SkillDefinition,
  type SkillLookupOptions,
  type SkillProvider,
} from '@deepseek-ai/dsh-skill'
import { bundledSkillsDir } from './paths.ts'

function parseFrontmatter(raw: string): { data: Record<string, string>; body: string } | undefined {
  const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(raw)
  if (match === null || match[1] === undefined || match[2] === undefined) return undefined
  const data: Record<string, string> = {}
  for (const line of match[1].split(/\r?\n/)) {
    const entry = /^([A-Za-z][\w-]*):\s*(.*)$/.exec(line)
    if (entry === null || entry[1] === undefined || entry[2] === undefined) continue
    data[entry[1]] = entry[2].trim().replace(/^["']|["']$/g, '')
  }
  return { data, body: match[2] }
}

interface BundledLocator {
  readonly path: string
  readonly directory: string
}

export interface BundledSkillSummary {
  readonly name: string
  readonly description: string
  readonly whenToUse?: string
  readonly directory: string
}

export async function listBundledSkills(signal?: AbortSignal): Promise<readonly SkillCandidate[]> {
  const root = bundledSkillsDir()
  let entries: Dirent[]
  try {
    entries = await readdir(root, { withFileTypes: true, encoding: 'utf8' })
  } catch {
    return []
  }
  if (signal?.aborted === true) return []
  const candidates: SkillCandidate[] = []
  for (const entry of [...entries].sort((left, right) => left.name.localeCompare(right.name))) {
    if (!entry.isDirectory()) continue
    const directory = join(root, entry.name)
    const skillPath = join(directory, 'SKILL.md')
    let raw: string
    try {
      raw = await readFile(skillPath, { encoding: 'utf8', ...(signal !== undefined ? { signal } : {}) })
    } catch {
      continue
    }
    const parsed = parseFrontmatter(raw)
    if (parsed === undefined) continue
    const name = parsed.data.name ?? entry.name
    const description = parsed.data.description ?? ''
    if (!isSkillName(name) || description.length === 0) continue
    candidates.push({
      name,
      description,
      ...(parsed.data.whenToUse !== undefined && parsed.data.whenToUse.length > 0 ? { whenToUse: parsed.data.whenToUse } : {}),
      invocation: { modelInvocable: true, userInvocable: true },
      provider: 'genui-bundled',
      source: 'bundled',
      rank: BUNDLED_SKILL_RANK,
      locator: { path: skillPath, directory } satisfies BundledLocator,
      resourceBase: { kind: 'directory', path: directory },
      path: skillPath,
    })
  }
  return candidates
}

export class GenUiSkillProvider implements SkillProvider {
  readonly name = 'genui-bundled'

  async list(options: SkillLookupOptions = {}): Promise<readonly SkillCandidate[]> {
    return listBundledSkills(options.signal)
  }

  async get(candidate: SkillCandidate, options: SkillLookupOptions = {}): Promise<SkillDefinition | undefined> {
    const locator = candidate.locator as BundledLocator | undefined
    if (locator === undefined || typeof locator.path !== 'string') return undefined
    let raw: string
    try {
      raw = await readFile(locator.path, { encoding: 'utf8', ...(options.signal !== undefined ? { signal: options.signal } : {}) })
    } catch {
      return undefined
    }
    const parsed = parseFrontmatter(raw)
    if (parsed === undefined) return undefined
    return { ...candidate, content: parsed.body.trim() }
  }
}
