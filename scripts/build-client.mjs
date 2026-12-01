#!/usr/bin/env node
// Copy client/genui.js -> lib/client.js after verifying package-name alignment,
// zero dangerous sink usage (eval/Function/innerHTML), and JS syntax.
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawn } from 'node:child_process'

const here = dirname(fileURLToPath(import.meta.url))
const root = resolve(here, '..')
const source = join(root, 'client', 'genui.js')
const target = join(root, 'lib', 'client.js')

let pkg
let code
try {
  pkg = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'))
  code = await readFile(source, 'utf8')
} catch (error) {
  console.error(`build-client: failed to read inputs: ${error instanceof Error ? error.message : String(error)}`)
  process.exit(1)
}

const declared = /id:\s*'([^']+)'/.exec(code)?.[1]
if (declared !== pkg.name) {
  console.error(`build-client: bundle id (${declared ?? 'missing'}) does not match package.json name (${pkg.name})`)
  process.exit(1)
}

const forbiddenPatterns = [
  { name: 'eval(', regex: /\beval\s*\(/ },
  { name: 'new Function', regex: /\bnew\s+Function\b/ },
  { name: 'innerHTML', regex: /\binnerHTML\b/ },
  { name: 'dangerouslySetInnerHTML', regex: /\bdangerouslySetInnerHTML\b/ },
  { name: 'document.write', regex: /\bdocument\.write\b/ },
]
for (const pattern of forbiddenPatterns) {
  if (pattern.regex.test(code)) {
    console.error(`build-client: forbidden unsafe construct detected in client/genui.js: ${pattern.name}`)
    process.exit(1)
  }
}

const checked = await new Promise((resolvePromise) => {
  const child = spawn(process.execPath, ['--check', source], { stdio: ['ignore', 'pipe', 'pipe'] })
  const stderr = []
  child.stderr.on('data', (chunk) => stderr.push(chunk))
  child.on('close', (exitCode) => resolvePromise({ code: exitCode ?? -1, stderr: Buffer.concat(stderr).toString() }))
})
if (checked.code !== 0) {
  console.error(`build-client: syntax check failed:\n${checked.stderr.slice(0, 400)}`)
  process.exit(1)
}

await mkdir(dirname(target), { recursive: true })
await writeFile(target, code)
console.log(`client bundle -> lib/client.js (${(code.length / 1024).toFixed(1)} KB, id=${declared})`)
