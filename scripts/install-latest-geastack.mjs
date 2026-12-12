// Refresh the actual npm installations before loading any Geastack module.
// A lockfile describes a reproducible build. The compatibility corpus must
// instead exercise the current published framework on every invocation.
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { lockNativeOutput } from './native-output-lock.mjs'

// Multiple corpus shards may start together. Serialize npm writes per root.
export const installLatestGeastack = async (root) => {
  const release = await lockNativeOutput(root)
  try {
    install(root)
  } finally {
    release()
  }
}

const install = (root) => {
  const read = (file) => JSON.parse(readFileSync(join(root, file), 'utf8'))
  const manifest = read('package.json')
  const locked = existsSync(join(root, 'package-lock.json')) ? read('package-lock.json').packages : {}
  const names = new Set()
  for (const pkg of [manifest, ...Object.values(locked ?? {})]) {
    for (const [name, spec] of Object.entries({ ...pkg.dependencies, ...pkg.devDependencies, ...pkg.optionalDependencies })) {
      if (/^@geastack\/[a-z0-9._-]+$/.test(name) && !/^(?:file|workspace|link):/.test(spec)) names.add(name)
    }
  }
  // The compiler under test always comes from its own dist/. Applications
  // can still depend on the published CLI and compiler for their tooling.
  names.delete(manifest.name)
  const packages = [...names].sort()
  if (!packages.length) return
  const args = [
    'install',
    '--no-save',
    '--include=dev',
    '--prefer-online',
    '--ignore-scripts',
    '--no-audit',
    '--no-fund',
    ...packages.map((name) => name + '@latest')
  ]
  const options = { cwd: root, stdio: ['ignore', 2, 2] }
  // npm.cmd requires cmd.exe. All arguments are fixed or validated above.
  if (process.platform === 'win32') {
    execFileSync(process.env.ComSpec || 'cmd.exe', ['/d', '/s', '/c', ['npm.cmd', ...args].join(' ')], options)
  } else {
    execFileSync('npm', args, options)
  }
  const versions = packages.map((name) => name + '@' + read(join('node_modules', name, 'package.json')).version)
  console.error(`[corpus] ${root} installed ${versions.join(' ')}`)
}
