import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'

export const aliases = Object.fromEntries(Object.entries({
  '@louisultra/dsh-genui/core': './src/core/index.ts',
  '@louisultra/dsh-genui/tool': './src/tool/index.ts',
}).map(([name, path]) => [name, fileURLToPath(new URL(path, import.meta.url))]))

export default defineConfig({
  resolve: { alias: aliases },
  test: { include: ['tests/**/*.spec.ts', 'tests/**/*.spec.tsx'] },
})
