import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import * as React from 'react'

const ROOT = join(__dirname, '..', '..')
const BUNDLE = join(ROOT, 'client', 'genui.js')
const PKG = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')) as { name: string }

describe('client/genui.js CJS module loader contract', () => {
  it('registers under package.json name with sidebar.panellist + main slots and zero unsafe sinks', () => {
    const code = readFileSync(BUNDLE, 'utf8')
    expect(code).not.toMatch(/\beval\s*\(/)
    expect(code).not.toMatch(/\bnew\s+Function\b/)
    expect(code).not.toMatch(/\binnerHTML\b/)
    expect(code).not.toMatch(/\bdangerouslySetInnerHTML\b/)
    expect(code).not.toMatch(/\bdocument\.write\b/)

    let entry: { id: string; factory: (req: (name: string) => unknown) => Record<string, unknown> } | undefined
    const fakeWindow = { __ModuleLoader__: { load: (loaded: typeof entry) => { entry = loaded } } }
    new Function('window', code)(fakeWindow)
    expect(entry).toBeDefined()
    expect(entry!.id).toBe(PKG.name)

    const mod = entry!.factory((specifier) => {
      if (specifier === 'react') return React
      throw new Error(`unexpected require(${specifier})`)
    })
    expect(typeof mod.apply).toBe('function')
    expect(mod.inject).toEqual(['slots'])

    const registered: Array<{ options: Record<string, unknown>; component: unknown }> = []
    const ctx = {
      slots: {
        inject: (_slot: string, fn: () => unknown) => { fn(); return () => undefined },
        register: (options: Record<string, unknown>, component: unknown) => {
          registered.push({ options, component })
          return () => undefined
        },
      },
      effect: (fn: () => unknown) => { fn(); return () => undefined },
    }
    ;(mod.apply as (ctx: unknown) => void)(ctx)

    const sidebar = registered.find(r => r.options.name === 'sidebar.panellist')
    const main = registered.find(r => r.options.name === 'main')
    expect(sidebar?.options).toMatchObject({ id: 'genui', label: '活页 交互教具' })
    expect(main?.options).toMatchObject({ key: 'genui' })
    expect(typeof sidebar?.component).toBe('function')
    expect(typeof main?.component).toBe('function')
  })
})
