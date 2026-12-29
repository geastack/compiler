// The compiler owns its checks. The workspace owns the complete integration
// plan. Resolve it first so a missing checkout fails before a long build.
import { execFileSync, spawnSync } from 'node:child_process'
import { resolve } from 'node:path'

const args = process.argv.slice(2)
if (args.some((arg) => arg !== '--list')) {
  console.error('release:check runs the entire plan. Use npm run test:release -- --only=<lane> for a subset.')
  process.exit(2)
}
const cwd = resolve(import.meta.dirname, '..')
const stages = ['check', 'build', 'gate']
const plan = execFileSync(process.execPath, ['scripts/release-suite.mjs', '--list'], {
  cwd,
  encoding: 'utf8',
  stdio: ['ignore', 'pipe', 'inherit']
})
if (args.includes('--list')) {
  for (const stage of stages) console.log('compiler: npm run ' + stage)
  process.stdout.write(plan)
  process.exit(0)
}

const commands = plan
  .trim()
  .split(/\r?\n/)
  .filter((line) => line && !line.startsWith('NOT RUN:'))
if (!commands.length) throw new Error('Empty workspace release plan')
console.log(`release:check scheduled ${commands.length} workspace commands after ${stages.join(', ')}`)
for (const stage of [...stages, 'test:release']) {
  const result = spawnSync(process.execPath, [process.env.npm_execpath, 'run', stage], { cwd, stdio: 'inherit' })
  if (result.error) throw result.error
  if (result.status !== 0) process.exit(result.status ?? 1)
}
