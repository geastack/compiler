import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { execFileSync } from 'node:child_process'
import { vcpkgInstalled, vcpkgPackages, vcpkgRoot, vcpkgTriplet } from './host-toolchain.mjs'

const step = (cwd, [command, ...args]) =>
  execFileSync(command, args, { cwd, stdio: 'inherit', shell: command === 'npm' && process.platform === 'win32' })
// A clean gate starts without dist. release:check owns its full build and
// contract checks. Standalone setup still needs to provide a usable CLI.
if (process.env.GEA_RELEASE_CHECK_FOLLOWS !== '1' && !existsSync('dist/cli.js')) step(process.cwd(), ['npm', 'run', 'build'])

if (process.platform === 'win32') {
  const vcpkg = vcpkgInstalled()
  const missing = !vcpkg.pkgConfig || ['opus', 'vpx', 'zlib'].some((name) => !existsSync(join(vcpkg.pkgconfig ?? '', `${name}.pc`)))
  if (missing && process.env.VCPKG_ROOT && vcpkgRoot())
    step(vcpkgRoot(), [join(vcpkgRoot(), 'vcpkg.exe'), 'install', ...vcpkgPackages, '--triplet', vcpkgTriplet])
  else if (missing)
    console.log(
      `release setup: the native checks need ${vcpkgPackages.join(', ')} from vcpkg (${vcpkgTriplet}); ` +
        `set VCPKG_ROOT to a vcpkg checkout and rerun this to install them`
    )
}
