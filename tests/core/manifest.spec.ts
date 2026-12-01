import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { satisfies } from 'semver'
import { describe, expect, it } from 'vitest'

const root = join(fileURLToPath(new URL('.', import.meta.url)), '..', '..')
const manifest = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as {
  name: string
  license: string
  engines: { node: string }
  dependencies?: Record<string, string>
  devDependencies: Record<string, string>
  peerDependencies: Record<string, string>
  dsh?: { bundle?: { patch?: string }; client?: { platform?: string; inject?: string[]; immediately?: boolean } }
}
const patchYml = readFileSync(join(root, 'cordis.patch.yml'), 'utf8')

const dshPeers = [
  '@deepseek-ai/dsh-fs',
  '@deepseek-ai/dsh-llm',
  '@deepseek-ai/dsh-sandbox',
  '@deepseek-ai/dsh-skill',
  '@deepseek-ai/dsh-tools',
] as const

describe('DSH manifest and cordis.patch.yml contract', () => {
  it('pins DSH 0.2.2-rc.3 and cordis 4.1.0 with exact versions and zero runtime dependencies', () => {
    expect(manifest.name).toBe('@louisultra/dsh-genui')
    expect(manifest.license).toBe('MIT')
    expect(manifest.engines.node).toBe('>=24.22.1')
    expect(manifest.dependencies).toBeUndefined()
    expect(manifest.devDependencies['@deepseek-ai/cordis']).toBe('4.1.0')
    expect(manifest.devDependencies['@deepseek-ai/schemastery']).toBe('3.19.0')
    for (const [dep, ver] of Object.entries(manifest.devDependencies)) {
      expect(ver.startsWith('^') || ver.startsWith('~'), `${dep} must be exact-locked`).toBe(false)
    }
    for (const name of dshPeers) {
      expect(manifest.devDependencies[name], `${name} pin`).toBe('0.2.2-rc.3')
    }
  })

  it('admits both 0.2.1-rc.5 and 0.2.2-rc.* while rejecting 0.2.0 and 0.3.0', () => {
    for (const name of dshPeers) {
      const range = manifest.peerDependencies[name]
      expect(range, name).toBeDefined()
      expect(satisfies('0.2.1-rc.5', range!), `${name} @ 0.2.1-rc.5`).toBe(true)
      expect(satisfies('0.2.2-rc.1', range!), `${name} @ 0.2.2-rc.1`).toBe(true)
      expect(satisfies('0.2.2-rc.3', range!), `${name} @ 0.2.2-rc.3`).toBe(true)
      expect(satisfies('0.2.2-rc.5', range!), `${name} @ 0.2.2-rc.5`).toBe(true)
      expect(satisfies('0.2.0', range!), `${name} @ 0.2.0`).toBe(false)
      expect(satisfies('0.3.0', range!), `${name} @ 0.3.0`).toBe(false)
    }
  })

  it('declares genui, tool-genui, and bare-name genui-client entries in cordis.patch.yml', () => {
    expect(patchYml).toContain('id: genui')
    expect(patchYml).toContain(`name: '${manifest.name}/core'`)
    expect(patchYml).toContain('id: tool-genui')
    expect(patchYml).toContain(`name: '${manifest.name}/tool'`)
    expect(patchYml).toContain('id: genui-client')
    expect(patchYml).toContain(`name: '${manifest.name}'`)
    expect(manifest.dsh?.bundle?.patch).toBe('./cordis.patch.yml')
    expect(manifest.dsh?.client?.platform).toBe('web')
    expect(manifest.dsh?.client?.immediately).toBe(true)
  })
})
