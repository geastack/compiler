import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { posixShell } from './host-shell.mjs'
import { assertLfCheckout } from './checkout-line-ends.mjs'
import './host-toolchain.mjs'

export function runWorkspace(task, args = process.argv.slice(2)) {
  const root = resolve(process.env.GEASTACK_ROOT || join(import.meta.dirname, '../..'))
  assertLfCheckout(resolve(import.meta.dirname, '..'))
  const script = 'workspace:' + task
  const providers = []
  for (const entry of readdirSync(root, { withFileTypes: true })) {
    if (!entry.isDirectory() || entry.name.startsWith('.')) continue
    const path = join(root, entry.name, 'package.json')
    if (existsSync(path) && JSON.parse(readFileSync(path, 'utf8')).scripts?.[script]) providers.push(entry.name)
  }
  if (providers.length !== 1) throw new Error(`Expected one ${script} provider in ${root}, found ${providers.length}`)
  const env = { ...process.env, GEASTACK_ROOT: root }
  if (process.platform === 'win32') env.npm_config_script_shell = posixShell
  const result = spawnSync('npm', ['run', '--silent', script, '--', ...args], {
    cwd: join(root, providers[0]),
    stdio: 'inherit',
    env,
    shell: process.platform === 'win32'
  })
  if (result.error) throw result.error
  process.exitCode = result.status ?? 1
}
